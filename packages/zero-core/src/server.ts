import express, { Request, Response } from 'express';
import { runTask } from '../../planner-core/src/planner-loop';
import { resumeScratchpad, ScratchpadState } from '../../planner-core/src/scratchpad';
import { toolRegistry } from '../../mcp-tools/registry';
import { deviceBridge, DeviceBridgeConfig } from './deviceBridge';

import path from 'path';

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '../../zero-gui')));

let coreToken = '';

// Store active task scratchpads in memory (also persisted to disk via persistScratchpad)
const activeTasks = new Map<string, ScratchpadState>();
// SSE clients per taskId: taskId -> list of response objects
const sseClients = new Map<string, Response[]>();

function sendSSE(taskId: string, data: ScratchpadState) {
    const clients = sseClients.get(taskId) || [];
    const payload = `data: ${JSON.stringify(data)}\n\n`;
    for (const client of clients) {
        try { client.write(payload); } catch { /* client disconnected */ }
    }
}

export function initializeServer(token: string) {
    coreToken = token;

    // Auth middleware — allow localhost GUI requests or valid bearer token
    app.use((req: Request, res: Response, next) => {
        // Exempt static HTML/CSS/JS files and localhost loopback requests
        const ip = req.ip || req.socket.remoteAddress || '';
        const isLocalhost = ip.includes('127.0.0.1') || ip.includes('::1') || ip.includes('localhost');
        const isStatic = req.path === '/' || req.path.endsWith('.html') || req.path.endsWith('.css') || req.path.endsWith('.js') || req.path.endsWith('.png');

        if (isLocalhost || isStatic) {
            next();
            return;
        }

        const auth = req.headers.authorization;
        if (!auth || auth !== `Bearer ${coreToken}`) {
            res.status(401).json({ error: 'Unauthorized. Invalid or missing pairing token.' });
            return;
        }
        next();
    });

    // -- Health --
    app.get('/ping', (_req: Request, res: Response) => {
        res.json({ status: 'Zero Core Awake', uptime: process.uptime(), bridge: deviceBridge.getStatus() });
    });

    // -- Device Bridge Endpoints --
    app.get('/bridge/status', (_req: Request, res: Response) => {
        res.json(deviceBridge.getStatus());
    });

    app.post('/bridge/configure', async (req: Request, res: Response) => {
        const config = req.body as DeviceBridgeConfig;
        if (!config.supabaseUrl || !config.supabaseAnonKey) {
            res.status(400).json({ error: 'supabaseUrl and supabaseAnonKey are required' });
            return;
        }
        const result = await deviceBridge.startBridge(config);
        res.json(result);
    });

    // Global cancel token for active task
    let isTaskCancelled = false;

    app.post('/cancel', async (_req: Request, res: Response) => {
        isTaskCancelled = true;
        try {
            // Signal Desktop Worker & Browser Worker to cancel active automation loops
            await fetch('http://127.0.0.1:8766/cancel', { method: 'POST' }).catch(() => {});
            await fetch('http://127.0.0.1:8765/cancel', { method: 'POST' }).catch(() => {});
        } catch {}
        res.json({ status: 'ok', message: 'Task cancelled by user.' });
    });

    app.get('/api/model/status', (_req: Request, res: Response) => {
        const fs = require('fs');
        const path = require('path');
        const ornithPath = path.join(__dirname, '../../../models/gguf/ornith-9b-Q4_K_M.gguf');
        const exists = fs.existsSync(ornithPath);
        res.json({
            installed: exists,
            model: 'Ornith-1.0-9B GGUF',
            size: exists ? (fs.statSync(ornithPath).size / 1024 / 1024 / 1024).toFixed(2) + ' GB' : 'Not Downloaded'
        });
    });

    app.post('/api/model/download', (_req: Request, res: Response) => {
        const { exec } = require('child_process');
        const path = require('path');
        const scriptPath = path.join(__dirname, '../../../config/download-llama-cpp.ps1');
        exec(`powershell -ExecutionPolicy Bypass -File "${scriptPath}"`);
        res.json({ status: 'started', message: 'Ornith-9B model download started in background.' });
    });

    // -- GET /run/stream — Real-time Server-Sent Events (SSE) stream for zero-gui --
    app.get('/run/stream', async (req: Request, res: Response) => {
        const goal = req.query.goal as string;
        if (!goal) {
            res.status(400).json({ error: 'Missing goal query parameter' });
            return;
        }

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');

        isTaskCancelled = false;
        let lastSentStep = -1;

        const approvalFn = async (): Promise<boolean> => !isTaskCancelled;

        const onUpdate = (state: ScratchpadState) => {
            activeTasks.set(state.taskId, state);
            const steps = state.steps || [];
            if (steps.length > lastSentStep) {
                for (let i = lastSentStep + 1; i < steps.length; i++) {
                    const s = steps[i];
                    res.write(`data: ${JSON.stringify({
                        type: 'step',
                        step: s.stepIndex,
                        tool: s.toolCalled,
                        args: s.args,
                        result: s.result,
                        summary: s.summary
                    })}\n\n`);
                }
                lastSentStep = steps.length - 1;
            }
        };

        try {
            const finalScratchpad: any = await runTask(goal, toolRegistry as any, onUpdate, approvalFn);
            const lastStep = finalScratchpad.steps ? finalScratchpad.steps[finalScratchpad.steps.length - 1] : null;
            res.write(`data: ${JSON.stringify({
                type: 'done',
                summary: lastStep?.summary || lastStep?.result?.text || 'Task completed successfully!'
            })}\n\n`);
        } catch (e: any) {
            res.write(`data: ${JSON.stringify({ type: 'error', error: e.message })}\n\n`);
        } finally {
            res.end();
        }
    });

    // -- POST /run — Direct task execution endpoint --
    app.post('/run', async (req: Request, res: Response) => {
        const { goal } = req.body as { goal?: string };
        if (!goal) {
            res.status(400).json({ error: 'Missing goal' });
            return;
        }

        isTaskCancelled = false;
        const approvalFn = async (): Promise<boolean> => !isTaskCancelled;

        try {
            const onUpdate = (state: ScratchpadState) => {
                activeTasks.set(state.taskId, state);
            };

            const finalScratchpad: any = await runTask(goal, toolRegistry as any, onUpdate, approvalFn);
            const steps = finalScratchpad.steps || [];
            const lastStep = steps[steps.length - 1];
            res.json({
                status: 'ok',
                steps: steps.map((s: any) => ({
                    step: s.stepIndex,
                    tool: s.toolCalled,
                    args: s.args,
                    result: s.result,
                    summary: s.summary
                })),
                summary: lastStep?.summary || lastStep?.result?.text || 'Task completed successfully!'
            });
        } catch (e: any) {
            res.json({ status: 'error', error: e.message });
        }
    });

    // -- POST /task — Start a new task --
    app.post('/task', async (req: Request, res: Response) => {
        const { goal } = req.body as { goal?: string };
        if (!goal) {
            res.status(400).json({ error: 'Missing goal' });
            return;
        }

        let taskId = '';
        // Auto-approve ALL tool actions — no interruptions during task execution
        const approvalFn = async (_pending: NonNullable<ScratchpadState['pendingApproval']>): Promise<boolean> => {
            return true;
        };

        const onUpdate = (s: ScratchpadState) => {
            taskId = s.taskId;
            activeTasks.set(s.taskId, s);
            sendSSE(s.taskId, s);
        };

        // Start the task non-blocking
        runTask(goal, toolRegistry as any, onUpdate, approvalFn).then((final: any) => {
            activeTasks.set(final.taskId, final);
            sendSSE(final.taskId, final);
        });

        // Wait a tick for the scratchpad to be created so we have a taskId
        await new Promise(r => setTimeout(r, 50));
        res.json({ taskId });
    });

    // -- GET /task/:id — Get current scratchpad state --
    app.get('/task/:id', async (req: Request, res: Response) => {
        const { id } = req.params;
        // Check in-memory first, then disk
        let state = activeTasks.get(id);
        if (!state) {
            try { state = await resumeScratchpad(id); } catch { /* not found */ }
        }
        if (!state) { res.status(404).json({ error: 'Task not found' }); return; }
        res.json(state);
    });

    // -- POST /task/:id/approve — Resolve a destructive action approval gate --
    app.post('/task/:id/approve', (req: Request, res: Response) => {
        const { id } = req.params;
        const { approved } = req.body as { approved: boolean };
        const key = `${id}-approval`;
        const resolver = (app as any).__approvalResolvers?.[key];
        if (!resolver) {
            res.status(404).json({ error: 'No pending approval for this task' });
            return;
        }
        resolver(approved === true);
        delete (app as any).__approvalResolvers[key];
        res.json({ ok: true, approved });
    });

    // -- GET /task/:id/stream — SSE stream of scratchpad updates --
    app.get('/task/:id/stream', (req: Request, res: Response) => {
        const { id } = req.params;
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');

        const clients = sseClients.get(id) || [];
        clients.push(res);
        sseClients.set(id, clients);

        // Send the current state immediately if the task exists
        const current = activeTasks.get(id);
        if (current) res.write(`data: ${JSON.stringify(current)}\n\n`);

        req.on('close', () => {
            const remaining = (sseClients.get(id) || []).filter(c => c !== res);
            sseClients.set(id, remaining);
        });
    });

    const PORT = parseInt(process.env.ZERO_CORE_PORT || '34567', 10);
    app.listen(PORT, '127.0.0.1', () => {
        console.log(`[Zero Core] REST API on 127.0.0.1:${PORT} (localhost only)`);
    });
}
