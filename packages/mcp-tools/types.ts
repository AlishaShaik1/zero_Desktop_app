export interface ToolManifest {
    name: string;
    description: string;
    isDestructive: boolean;
    argsSchema: object;
    execute: (args: Record<string, unknown>) => Promise<{
        success: boolean;
        data?: unknown;
        error?: string;
    }>;
}
