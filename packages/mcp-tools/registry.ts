import type { ToolManifest } from './types';

/**
 * Central MCP Tool Registry — This is the only place in the codebase
 * that knows about all registered tools. No tool imports another tool.
 */
class ToolRegistry {
    private tools: Map<string, ToolManifest> = new Map();

    register(tool: ToolManifest) {
        if (this.tools.has(tool.name)) {
            console.warn(`[Registry] Tool "${tool.name}" already registered — skipping duplicate.`);
            return;
        }
        this.tools.set(tool.name, tool);
        console.log(`[Registry] Registered tool: ${tool.name}`);
    }

    get(name: string): ToolManifest | undefined {
        return this.tools.get(name);
    }

    getManifests(): ToolManifest[] {
        return Array.from(this.tools.values());
    }

    unregister(name: string): void {
        this.tools.delete(name);
        console.log(`[Registry] Unregistered tool: ${name}`);
    }

    listNames(): string[] {
        return Array.from(this.tools.keys());
    }
}

export const toolRegistry = new ToolRegistry();
