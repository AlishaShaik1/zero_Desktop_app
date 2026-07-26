import { createClient, RealtimeChannel } from '@supabase/supabase-js';
import WebSocket from 'ws';
import path from 'path';
import fs from 'fs';
import { runTask } from '../../planner-core/src/planner-loop';
import { toolRegistry } from '../../mcp-tools/registry';
import { ScratchpadState } from '../../planner-core/src/scratchpad';

export interface DeviceBridgeConfig {
    supabaseUrl: string;
    supabaseAnonKey: string;
    email?: string;
    password?: string;
    autoStart?: boolean;
}

class DeviceBridgeManager {
    private supabase: any = null;
    private channel: RealtimeChannel | null = null;
    private configPath = path.join(__dirname, '../.zero-device-bridge.json');
    private isConnected = false;
    private currentUserId = '';

    constructor() {
        // Ensure global WebSocket is polyfilled for Node environments
        if (typeof globalThis.WebSocket === 'undefined') {
            (globalThis as any).WebSocket = WebSocket;
        }
    }

    public getConfig(): DeviceBridgeConfig | null {
        if (fs.existsSync(this.configPath)) {
            try {
                return JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
            } catch (e) {
                console.warn('[DeviceBridge] Could not parse config file:', e);
            }
        }
        return null;
    }

    public saveConfig(config: DeviceBridgeConfig) {
        fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2), 'utf8');
        console.log('[DeviceBridge] Configuration saved to disk.');
    }

    public async startBridge(customConfig?: DeviceBridgeConfig): Promise<{ success: boolean; message: string; userId?: string }> {
        const config = customConfig || this.getConfig();
        if (!config || !config.supabaseUrl || !config.supabaseAnonKey) {
            return {
                success: false,
                message: 'Supabase URL and Anon Key are missing. Configure bridge via /bridge/configure endpoint or config file.'
            };
        }

        try {
            console.log(`[DeviceBridge] Connecting to Supabase at ${config.supabaseUrl}...`);
            this.supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
                auth: { persistSession: true },
                realtime: { transport: WebSocket as any }
            });

            // Sign in or auto-signup if credentials provided
            if (config.email && config.password) {
                let { data, error } = await this.supabase.auth.signInWithPassword({
                    email: config.email,
                    password: config.password
                });
                if (error && (error.message.includes('Invalid login credentials') || error.message.includes('User not found'))) {
                    console.log(`[DeviceBridge] Creating user account in Supabase Auth for ${config.email}...`);
                    const signUpRes = await this.supabase.auth.signUp({
                        email: config.email,
                        password: config.password
                    });
                    if (signUpRes.error) {
                        return { success: false, message: `Supabase Auth failed: ${signUpRes.error.message}` };
                    }
                    data = signUpRes.data as any;
                } else if (error || !data?.user) {
                    return { success: false, message: `Supabase Auth failed: ${error?.message}` };
                }
                if (data?.user) {
                    this.currentUserId = data.user.id;
                } else {
                    return { success: false, message: 'Could not resolve user ID from Supabase Auth.' };
                }
            } else {
                const { data: { user } } = await this.supabase.auth.getUser();
                if (user) {
                    this.currentUserId = user.id;
                } else {
                    return { success: false, message: 'No active Supabase session or credentials found.' };
                }
            }

            // Unsubscribe existing channel if any
            if (this.channel) {
                await this.channel.unsubscribe();
            }

            const channelTopic = `device-bridge:${this.currentUserId}`;
            console.log(`[DeviceBridge] Subscribing to private channel '${channelTopic}'...`);

            this.channel = this.supabase.channel(channelTopic, {
                config: { private: true }
            });

            // Listen for command broadcast from mobile app
            this.channel!
                .on('broadcast', { event: 'command' }, async ({ payload }: { payload: any }) => {
                    console.log(`\n[DeviceBridge] Received mobile command: "${payload?.content}"`);
                    const commandId = payload?.id || `cmd-${Date.now()}`;
                    await this.handleIncomingCommand(commandId, payload?.content);
                })
                .subscribe(async (status: string) => {
                    if (status === 'SUBSCRIBED') {
                        this.isConnected = true;
                        console.log(`[DeviceBridge] Connected & Subscribed! Tracking desktop presence...`);
                        await this.channel?.track({
                            device: 'desktop',
                            status: 'online',
                            hostname: process.env.COMPUTERNAME || 'Windows-PC',
                            connectedAt: new Date().toISOString()
                        });
                    } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
                        this.isConnected = false;
                        console.warn(`[DeviceBridge] Channel subscription state: ${status}`);
                    }
                });

            this.saveConfig(config);
            return {
                success: true,
                message: `Zero Device Bridge connected successfully for user ${this.currentUserId}`,
                userId: this.currentUserId
            };
        } catch (e: any) {
            console.error('[DeviceBridge] Initialization error:', e);
            return { success: false, message: e.message || String(e) };
        }
    }

    private async handleIncomingCommand(commandId: string, content: string) {
        if (!content) return;

        // 1. Send immediate ACK broadcast to Mobile
        await this.channel?.send({
            type: 'broadcast',
            event: 'ack',
            payload: {
                id: commandId,
                status: 'received',
                receivedAt: new Date().toISOString()
            }
        });

        // 2. Execute task via planner-core runTask
        const approvalFn = async () => true; // Auto-approve for mobile agent execution
        const onUpdate = (s: ScratchpadState) => {
            const lastStep = s.steps.length > 0 ? s.steps[s.steps.length - 1] : null;
            // Stream progress back to Mobile App via broadcast step updates
            this.channel?.send({
                type: 'broadcast',
                event: 'task_step',
                payload: {
                    id: commandId,
                    taskId: s.taskId,
                    status: s.status,
                    stepCount: s.steps.length,
                    toolCalled: lastStep ? lastStep.toolCalled : null,
                    updatedAt: new Date().toISOString()
                }
            }).catch(() => {});
        };

        try {
            const finalState = await runTask(content, toolRegistry as any, onUpdate, approvalFn);
            // 3. Send completed broadcast to Mobile
            await this.channel?.send({
                type: 'broadcast',
                event: 'command_result',
                payload: {
                    id: commandId,
                    taskId: finalState.taskId,
                    status: finalState.status,
                    result: finalState.status === 'complete' ? 'Task executed successfully!' : 'Task finished',
                    completedAt: new Date().toISOString()
                }
            });
            console.log(`[DeviceBridge] Command '${content}' finished with status: ${finalState.status}`);
        } catch (err: any) {
            console.error(`[DeviceBridge] Failed to execute task '${content}':`, err);
            await this.channel?.send({
                type: 'broadcast',
                event: 'command_result',
                payload: {
                    id: commandId,
                    status: 'failed',
                    error: err?.message || String(err),
                    completedAt: new Date().toISOString()
                }
            });
        }
    }

    public getStatus() {
        return {
            connected: this.isConnected,
            userId: this.currentUserId,
            channel: this.currentUserId ? `device-bridge:${this.currentUserId}` : null,
            hasConfig: !!this.getConfig()
        };
    }

    public async stopBridge() {
        if (this.channel) {
            await this.channel.untrack();
            await this.channel.unsubscribe();
            this.channel = null;
        }
        this.isConnected = false;
        console.log('[DeviceBridge] Stopped device bridge.');
    }
}

export const deviceBridge = new DeviceBridgeManager();

export async function startDeviceBridge(email?: string, password?: string) {
    const existing = deviceBridge.getConfig();
    const config: DeviceBridgeConfig = {
        supabaseUrl: process.env.SUPABASE_URL || existing?.supabaseUrl || 'https://zvgstbouzswbobenezij.supabase.co',
        supabaseAnonKey: process.env.SUPABASE_ANON_KEY || existing?.supabaseAnonKey || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp2Z3N0Ym91enN3Ym9iZW5lemlqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUwODM1NzMsImV4cCI6MjEwMDY1OTU3M30.TSqVQZuNAmHOvFJPZzwinVaQW4ObVeJgS2cggPj2FKE',
        email: email || existing?.email || 'alishashiak1606@gmail.com',
        password: password || existing?.password || 'Alisha_Shaik_1606'
    };
    const res = await deviceBridge.startBridge(config);
    if (!res.success) {
        throw new Error(`Device bridge auth failed: ${res.message}`);
    }
    return res;
}

export async function stopDeviceBridge() {
    await deviceBridge.stopBridge();
}
