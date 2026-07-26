import { ToolManifest } from './grammar-builder';
import type { ScratchpadState } from './scratchpad';

interface LLMMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    tool_calls?: any[];
}

function buildTools(tools: ToolManifest[]) {
    return tools.map(t => ({
        type: 'function',
        function: {
            name: t.name,
            description: t.description,
            parameters: t.argsSchema,
        }
    }));
}

function buildMessages(scratchpad: ScratchpadState, confirmationAlert: string = ''): LLMMessage[] {
    const systemPrompt = `You are Zero, an autonomous AI agent that controls a Windows 10 PC like a personal assistant.
Your job is to use the available tools to complete ANY user goal on the PC or web.
${confirmationAlert}

RULES:
1. Always choose the most direct tool for the user request.
2. For opening apps on PC, use 'desktop_task' with {"task": "open <app_name>"}.
3. For WhatsApp messaging, use 'desktop_task' with {"task": "open whatsapp and send <message> to <contact>"}.
4. For file attachment on WhatsApp, use 'desktop_task' with {"task": "open whatsapp and send <filename> file to <contact>"}.
5. For web searches, use 'web_search'.
6. For opening YouTube videos, use 'youtube_play'.
7. To take a camera photo, use 'desktop_task' with {"task": "take photo"}.
8. Never guess file paths — use 'search_files' first if path is unknown.
`;

    const messages: LLMMessage[] = [{ role: 'system', content: systemPrompt }];

    // Goal
    messages.push({ role: 'user', content: scratchpad.goal });

    // History from scratchpad steps
    for (const step of scratchpad.steps) {
        if (step.toolCalled) {
            messages.push({
                role: 'assistant',
                content: '',
                tool_calls: [{
                    function: {
                        name: step.toolCalled,
                        arguments: step.args || {}
                    }
                }]
            });
            messages.push({
                role: 'tool',
                content: JSON.stringify(step.result || {})
            });
        }
    }

    return messages;
}

export async function callLlamaCppPlanner(
    scratchpad: ScratchpadState,
    tools: ToolManifest[],
    port: number = 8080,
    confirmationAlert: string = ''
): Promise<{ action: { type: string; tool: string; args: any } }> {
    const messages = buildMessages(scratchpad, confirmationAlert);
    const toolDefs = buildTools(tools);

    // Endpoint: llama-server OpenAI compatible endpoint or Ollama endpoint
    const url = `http://127.0.0.1:${port}/v1/chat/completions`;

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            messages,
            tools: toolDefs,
            temperature: 0.1,
            max_tokens: 1024
        })
    });

    if (!response.ok) {
        const text = await response.text();
        throw new Error(`llama.cpp server error (${response.status}): ${text}`);
    }

    const data = await response.json() as any;
    const choice = data.choices?.[0]?.message;

    if (choice?.tool_calls && choice.tool_calls.length > 0) {
        const tc = choice.tool_calls[0].function;
        let parsedArgs = tc.arguments;
        if (typeof parsedArgs === 'string') {
            try { parsedArgs = JSON.parse(parsedArgs); } catch {}
        }
        return {
            action: {
                type: 'tool_call',
                tool: tc.name,
                args: parsedArgs
            }
        };
    }

    // Fallback if model answered in text
    return {
        action: {
            type: 'final_answer',
            tool: 'finish',
            args: { text: choice?.content || 'Task complete.' }
        }
    };
}
