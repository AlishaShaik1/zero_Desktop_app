import { ToolManifest } from '../../types';
import { checkAndRequestPermissions } from './permissions';

const PYTHON_WORKER_URL = 'http://localhost:8766';

// ── desktop_task tool ──────────────────────────────────────────────────────────
export const desktopTaskTool: ToolManifest = {
    name: 'desktop_task',
    description: 'Execute a single simple desktop automation action. Supported actions: "open <app>", "navigate to <url>", "type <text>", "press <key>". For playing YouTube videos, use the youtube_play tool instead.',
    isDestructive: true,
    argsSchema: {
        type: 'object',
        properties: {
            task: { type: 'string', description: 'Single desktop action: "open chrome", "navigate to https://...", "type hello", "press enter"' },
            appHint: { type: 'string', description: 'Optional app name hint.' }
        },
        required: ['task']
    },
    execute: async (args: Record<string, unknown>) => {
        const hasPerms = await checkAndRequestPermissions();
        if (!hasPerms) return { success: false, error: 'OS permissions not granted.' };
        try {
            const response = await fetch(`${PYTHON_WORKER_URL}/desktop-task`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(args)
            });
            const data = await response.json();
            if (!response.ok || !data.success) return { success: false, error: data.error || 'Desktop worker error' };
            return { success: true, data };
        } catch (e: any) {
            return { success: false, error: `Desktop worker unreachable: ${e.message}` };
        }
    }
};

// ── youtube_play tool ──────────────────────────────────────────────────────────
export const youtubePlayTool: ToolManifest = {
    name: 'youtube_play',
    description: 'Search YouTube and play the first video result. Automatically skips ads. Use this whenever the user asks to play, watch, or search a video on YouTube.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            query: { type: 'string', description: 'Search query, e.g. "Messi goals", "the box song", "lo-fi beats"' }
        },
        required: ['query']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 120_000); // 2 min timeout
            const response = await fetch(`${PYTHON_WORKER_URL}/youtube-play`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: args.query }),
                signal: controller.signal,
            });
            clearTimeout(timer);
            const data = await response.json();
            if (!response.ok || !data.success) return { success: false, error: data.error || 'YouTube play failed' };
            return { success: true, data };
        } catch (e: any) {
            return { success: false, error: `Desktop worker unreachable: ${e.message}` };
        }
    }
};

// ── Tool registration ──────────────────────────────────────────────────────────
export async function registerDesktopTool(registry: any): Promise<boolean> {
    try {
        const response = await fetch(`${PYTHON_WORKER_URL}/health`);
        const data = await response.json();
        if (response.ok && data.status === 'ok') {
            registry.register(desktopTaskTool);
            registry.register(youtubePlayTool);
            return true;
        }
        console.warn('[Zero Core] Desktop worker health check failed.');
        return false;
    } catch (e) {
        console.warn('[Zero Core] Desktop worker unreachable — skipping desktop tools.');
        return false;
    }
}

