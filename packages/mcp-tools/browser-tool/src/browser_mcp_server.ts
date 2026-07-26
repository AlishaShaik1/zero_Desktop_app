import { ToolManifest } from '../../types';

const BROWSER_WORKER_URL = 'http://localhost:8765';

/**
 * browser_navigate — Navigate to any URL and get a text snapshot.
 * The snapshot contains the page text + numbered interactive elements
 * that the model can reference in browser_action calls.
 */
export const browserNavigateTool: ToolManifest = {
    name: 'browser_navigate',
    description: `Navigate the browser to any URL and return a text snapshot of the page.
Use this to open ANY website: LeetCode, GitHub, Stack Overflow, documentation, download pages, social media, etc.
The snapshot shows the page title, visible text, and numbered interactive elements (links, buttons, inputs) you can interact with using browser_action.
After navigating, read the snapshot to understand the page, then use browser_action to interact.`,
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            url: { type: 'string', description: 'Full URL to navigate to (e.g. https://leetcode.com/problems/two-sum/)' }
        },
        required: ['url']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const res = await fetch(`${BROWSER_WORKER_URL}/navigate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(args)
            });
            const data = await res.json();
            if (!data.success) return { success: false, error: data.error };
            return { success: true, data: data.snapshot };
        } catch (e: any) {
            return { success: false, error: `Cannot reach browser worker: ${e.message}` };
        }
    }
};

/**
 * browser_action — General-purpose browser interaction.
 * This is the main tool for automating ANY website.
 */
export const browserActionTool: ToolManifest = {
    name: 'browser_action',
    description: `Interact with the currently loaded browser page. This is a general-purpose automation tool that works on ANY website.

Available actions:
  click       - Click an element: {"action":"click","target":<element ID from snapshot>}
  type        - Type into an input/textarea: {"action":"type","target":<element ID>,"text":"..."}
  type_code   - Paste code into a code editor (LeetCode, CodePen, etc.): {"action":"type_code","text":"def solution():..."}
  press       - Press a keyboard key: {"action":"press","key":"Enter"} (also: Tab, Escape, Control+A, etc.)
  scroll      - Scroll the page: {"action":"scroll","direction":"down"|"up"}
  extract     - Get the current page snapshot (text + interactive elements)
  get_text    - Get full readable text content of the page (up to 8000 chars)
  search      - Open Google search: {"action":"search","query":"..."}
  go_back     - Go back to previous page
  go_forward  - Go forward
  wait        - Wait for page to load: {"action":"wait","ms":3000}
  select_option - Select a dropdown option: {"action":"select_option","target":<ID>,"text":"Python3"}

Workflow for ANY web task:
1. Use browser_navigate to go to the website
2. Use extract or get_text to read the page content
3. Use click/type/type_code/press to interact
4. Use extract again to see updated state
5. Repeat until task is done

Always returns the updated page state after the action.`,
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            action: { type: 'string', enum: ['click', 'type', 'type_code', 'press', 'scroll', 'search', 'extract', 'get_text', 'go_back', 'go_forward', 'wait', 'select_option'] },
            target: { type: 'number', description: 'Element ID from snapshot (for click/type/select_option)' },
            text: { type: 'string', description: 'Text to type or code to paste (for type/type_code/select_option)' },
            language: { type: 'string', description: 'Programming language for type_code on LeetCode (python3, cpp, java, javascript, typescript, go, rust). Auto-detected from code if not specified.' },
            key: { type: 'string', description: 'Key to press (for press action, e.g. Enter, Tab, Escape, Control+A)' },
            direction: { type: 'string', description: 'Scroll direction: up or down' },
            query: { type: 'string', description: 'Search query (for search action)' },
            ms: { type: 'number', description: 'Milliseconds to wait (for wait action, max 10000)' }
        },
        required: ['action']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const res = await fetch(`${BROWSER_WORKER_URL}/action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(args)
            });
            const data = await res.json();
            if (!data.success) return { success: false, error: data.error };
            return { success: true, data: data.snapshot ?? data.result };
        } catch (e: any) {
            return { success: false, error: `Cannot reach browser worker: ${e.message}` };
        }
    }
};

/**
 * browser_snapshot — Get the current page state without performing any action.
 */
export const browserSnapshotTool: ToolManifest = {
    name: 'browser_snapshot',
    description: 'Get a text snapshot of the currently loaded browser page. Returns page title, visible text content, and numbered interactive elements. Use this to read and understand any web page.',
    isDestructive: false,
    argsSchema: { type: 'object', properties: {}, required: [] },
    execute: async () => {
        try {
            const res = await fetch(`${BROWSER_WORKER_URL}/snapshot`, { method: 'POST' });
            const data = await res.json();
            return { success: data.success, data: data.snapshot };
        } catch (e: any) {
            return { success: false, error: `Cannot reach browser worker: ${e.message}` };
        }
    }
};

export async function registerBrowserTools(registry: any): Promise<boolean> {
    try {
        const res = await fetch(`${BROWSER_WORKER_URL}/health`);
        const data = await res.json();
        if (res.ok && data.status === 'ok') {
            registry.register(browserNavigateTool);
            registry.register(browserActionTool);
            registry.register(browserSnapshotTool);
            console.log('[Registry] Browser tools registered: browser_navigate, browser_action, browser_snapshot');
            return true;
        }
        return false;
    } catch {
        console.warn('[Registry] Browser worker unreachable — browser tools not registered');
        return false;
    }
}
