#!/usr/bin/env node
/**
 * Zero Assistant — Terminal Chat Interface
 *
 * Usage:
 *   npx tsx chat-cli.ts
 *
 * Make sure the Zero Core backend is running first:
 *   powershell -ExecutionPolicy Bypass -File start-zero.ps1
 */

import * as readline from 'readline';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

const ZERO_CORE_PORT = process.env.ZERO_CORE_PORT || '34567';
const BASE_URL = `http://127.0.0.1:${ZERO_CORE_PORT}`;
const CONFIG_PATH = path.join(__dirname, 'packages/zero-core/.zero-core-config.json');

// ── Colours ────────────────────────────────────────────────────────────────────
const C = {
    reset: '\x1b[0m',
    bold: '\x1b[1m',
    dim: '\x1b[2m',
    cyan: '\x1b[36m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    magenta: '\x1b[35m',
    blue: '\x1b[34m',
    white: '\x1b[37m',
};

function c(colour: keyof typeof C, text: string) {
    return `${C[colour]}${text}${C.reset}`;
}

// ── Token loader ───────────────────────────────────────────────────────────────
function loadToken(): string | null {
    try {
        const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        return config.pairingToken ?? null;
    } catch {
        return null;
    }
}

// ── API helpers ────────────────────────────────────────────────────────────────
async function submitTask(goal: string, token: string): Promise<string | null> {
    const res = await fetch(`${BASE_URL}/task`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ goal }),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Server error ${res.status}: ${text}`);
    }
    const data = await res.json() as { taskId: string };
    return data.taskId;
}

async function pollTask(taskId: string, token: string): Promise<any> {
    const res = await fetch(`${BASE_URL}/task/${taskId}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return res.json();
}

// ── Model Downloader & Setup ──────────────────────────────────────────────────
async function ensureModelSetup(rl: readline.Interface): Promise<boolean> {
    const OLLAMA_URL = 'http://127.0.0.1:11434';
    
    // 1. Check if Ollama has model registered
    try {
        const res = await fetch(`${OLLAMA_URL}/api/tags`);
        if (!res.ok) throw new Error();
        const data = await res.json() as { models?: { name: string }[] };
        const hasModel = data.models?.some(m => m.name.startsWith('zero-planner'));
        if (hasModel) {
            return true;
        }
    } catch {
        console.log(c('red', '\n✗  Ollama is not running!'));
        console.log(c('yellow', '   Please install Ollama from https://ollama.com and run it (ollama serve).'));
        console.log(c('dim', '   (Continuing anyway in case core is using a cloud model...)'));
        return true;
    }

    // 2. Ask user if they want to download the model
    console.log(c('yellow', '\n⚠  The local AI model ("zero-planner") is not installed in Ollama.'));
    const answer = await new Promise<string>(resolve => {
        rl.question(c('cyan', '   Would you like to download and install it now? (~5.6 GB) (yes/no): '), resolve);
    });

    if (answer.trim().toLowerCase() !== 'yes' && answer.trim().toLowerCase() !== 'y') {
        console.log(c('yellow', '   Skipped model setup. Note: The agent will not work without the model.'));
        return false;
    }

    const modelDir = path.join(__dirname, 'models/gguf');
    const modelPath = path.join(modelDir, 'ornith-9b-Q4_K_M.gguf');
    
    // 3. Download the model GGUF file if missing
    if (!fs.existsSync(modelPath)) {
        fs.mkdirSync(modelDir, { recursive: true });
        console.log(c('cyan', '\n   Downloading Ornith 9B (~5.6 GB) from HuggingFace...'));
        console.log(c('dim', '   Using Windows BITS for reliable download. This will auto-resume on drops.'));
        
        try {
            const url = 'https://huggingface.co/AtomicChat/ornith-9b-GGUF/resolve/main/ornith-9b-Q4_K_M.gguf';
            // Call the dedicated download script — avoids all inline quoting nightmares
            const scriptPath = path.join(__dirname, 'download-model.ps1');
            execSync(`powershell.exe -ExecutionPolicy Bypass -File "${scriptPath}" -Url "${url}" -Destination "${modelPath}"`, { stdio: 'inherit' });
            console.log(c('green', '   Download complete!'));
        } catch (err: any) {
            console.log(c('red', `\n✗  Download failed: ${err.message}`));
            if (fs.existsSync(modelPath)) fs.unlinkSync(modelPath);
            return false;
        }
    } else {
        console.log(c('green', '   Model file already exists on disk.'));
    }

    // 4. Register model with Ollama (running inside the models directory so relative paths resolve)
    console.log(c('cyan', '   Registering model with Ollama...'));
    try {
        execSync('ollama create zero-planner -f Modelfile', { cwd: path.join(__dirname, 'models'), stdio: 'inherit' });
        console.log(c('green', '✓  Model "zero-planner" successfully registered and ready!'));
        return true;
    } catch (err: any) {
        console.log(c('red', `✗  Ollama registration failed: ${err.message}`));
        return false;
    }
}

// ── Progress renderer ──────────────────────────────────────────────────────────
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let spinIdx = 0;

function renderState(state: any, prevStepCount: number): number {
    const steps = state.steps ?? [];
    for (let i = prevStepCount; i < steps.length; i++) {
        const step = steps[i];
        if (step.toolCalled) {
            console.log(`\n  ${c('cyan', `[Step ${step.stepNumber}]`)} ${c('bold', step.toolCalled)}`);
            if (step.args && Object.keys(step.args).length > 0) {
                const argsStr = JSON.stringify(step.args, null, 2)
                    .split('\n')
                    .map((l: string) => `    ${c('dim', l)}`)
                    .join('\n');
                console.log(argsStr);
            }
            if (step.result) {
                if (step.result.success === false) {
                    console.log(`    ${c('red', '✗ Failed:')} ${c('dim', step.result.error ?? JSON.stringify(step.result))}`);
                } else {
                    const dataPreview = step.result.data
                        ? JSON.stringify(step.result.data).substring(0, 200)
                        : 'ok';
                    console.log(`    ${c('green', '✓')} ${c('dim', dataPreview)}`);
                }
            }
        }
    }
    return steps.length;
}

// ── Main chat loop ─────────────────────────────────────────────────────────────
async function chat() {
    console.clear();
    console.log(c('cyan', '╔══════════════════════════════════════════════════════════╗'));
    console.log(c('cyan', '║') + c('bold', '          Zero Assistant — Your PC AI Agent          ') + c('cyan', '║'));
    console.log(c('cyan', '╚══════════════════════════════════════════════════════════╝'));
    console.log('');
    console.log(c('dim', '  Type any instruction to control your PC with AI.'));
    console.log(c('dim', '  Examples:'));
    console.log(c('dim', '    "open youtube and search for the box song"'));
    console.log(c('dim', '    "create a python file called hello.py that prints hello world"'));
    console.log(c('dim', '    "search the web for AI news today"'));
    console.log('');
    console.log(c('dim', '  Type "exit" or press Ctrl+C to quit.'));
    console.log('');

    // Check server is up
    let token = loadToken();
    if (!token) {
        console.log(c('yellow', '⚠  No pairing token found.'));
        console.log(c('dim', '   Make sure Zero Core has been started at least once:'));
        console.log(c('dim', '   powershell -ExecutionPolicy Bypass -File start-zero.ps1'));
        console.log('');
        console.log(c('dim', '   Trying to connect with empty token...'));
        token = '';
    }

    try {
        const ping = await fetch(`${BASE_URL}/ping`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (ping.ok) {
            const data = await ping.json() as { status: string; uptime: number };
            console.log(c('green', `✓  Zero Core connected`) + c('dim', ` (uptime: ${Math.floor(data.uptime)}s)`));
        } else {
            throw new Error('Ping failed');
        }
    } catch {
        console.log(c('red', '✗  Zero Core is not running!'));
        console.log(c('yellow', '   Please open a new PowerShell window and run:'));
        console.log(c('white', '   powershell -ExecutionPolicy Bypass -File start-zero.ps1'));
        console.log('');
        console.log(c('dim', '   Then re-run this chat once it has started.'));
        process.exit(1);
    }

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    // 5. Ensure model is set up locally (downloads and registers inside the app on demand!)
    const modelOk = await ensureModelSetup(rl);
    if (!modelOk) {
        rl.close();
        process.exit(1);
    }

    console.log('');
    console.log('─'.repeat(60));
    console.log('');

    const prompt = () => {
        rl.question(c('bold', c('blue', 'You: ')), async (input) => {
            const goal = input.trim();
            if (!goal) { prompt(); return; }
            if (goal.toLowerCase() === 'exit' || goal.toLowerCase() === 'quit') {
                console.log(c('dim', '\nGoodbye!'));
                rl.close();
                process.exit(0);
            }

            console.log('');
            process.stdout.write(c('magenta', 'Zero: ') + c('dim', 'Thinking') + ' ');

            let taskId: string | null = null;
            try {
                taskId = await submitTask(goal, token!);
            } catch (err: any) {
                console.log(c('red', `\n  Error: ${err.message}`));
                console.log('');
                prompt();
                return;
            }

            if (!taskId) {
                console.log(c('red', '\n  Server did not return a task ID.'));
                prompt();
                return;
            }

            let prevStepCount = 0;
            let spinnerInterval = setInterval(() => {
                process.stdout.write(`\r${c('magenta', 'Zero: ')} ${SPINNER[spinIdx % SPINNER.length]} `);
                spinIdx++;
            }, 100);

            let done = false;
            try {
                while (!done) {
                    await new Promise(r => setTimeout(r, 800));
                    let state: any;
                    try {
                        state = await pollTask(taskId, token!);
                    } catch {
                        // transient network error — keep waiting
                        continue;
                    }
                    if (!state) continue;

                    prevStepCount = renderState(state, prevStepCount);

                    if (state.status === 'complete') {
                        clearInterval(spinnerInterval);
                        process.stdout.write('\r');
                        console.log(`\n${c('green', '✓')} ${c('bold', 'Done!')} The task completed successfully.\n`);
                        done = true;
                    } else if (state.status === 'failed') {
                        clearInterval(spinnerInterval);
                        process.stdout.write('\r');
                        console.log(`\n${c('red', '✗')} Task failed after ${state.steps?.length ?? 0} steps.\n`);
                        done = true;
                    }
                }
            } catch (err: any) {
                clearInterval(spinnerInterval);
                process.stdout.write('\r');
                console.log(`\n${c('red', '✗')} Error: ${err.message}\n`);
            }

            console.log('─'.repeat(60));
            console.log('');
            prompt();
        });
    };

    prompt();
}

chat().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
