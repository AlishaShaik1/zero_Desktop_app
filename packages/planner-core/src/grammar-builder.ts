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

/**
 * Builds a JSON Schema that Ollama's structured-output mode will convert
 * to a GBNF grammar internally. The model CANNOT emit tokens that violate
 * this schema — enforcing valid tool calls.
 */
export function buildToolCallSchema(tools: ToolManifest[]) {
    return {
        type: "object",
        properties: {
            thinking: { type: "string" },
            action: {
                oneOf: [
                    {
                        type: "object",
                        properties: {
                            type: { const: "tool_call" },
                            tool: { enum: tools.map(t => t.name) },
                            // Note: specific tool argument schema is validated after the LLM response
                            // because dynamic union schemas can cause generation instability on some quantizations.
                            args: { type: "object" }
                        },
                        required: ["type", "tool", "args"]
                    },
                    {
                        type: "object",
                        properties: {
                            type: { const: "final_answer" },
                            content: { type: "string" }
                        },
                        required: ["type", "content"]
                    }
                ]
            }
        },
        required: ["action"]
    };
}
