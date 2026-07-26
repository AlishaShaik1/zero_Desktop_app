declare const require: any;
import { ToolManifest } from './grammar-builder';
import type { ScratchpadState } from './scratchpad';

interface OllamaMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    tool_calls?: OllamaToolCall[];
    tool_call_id?: string;
}

interface OllamaToolCall {
    function: {
        name: string;
        arguments: Record<string, unknown>;
    };
}

/**
 * Converts our ToolManifest list into the Ollama native tools format.
 */
function buildOllamaTools(tools: ToolManifest[]) {
    return tools.map(t => ({
        type: 'function',
        function: {
            name: t.name,
            description: t.description,
            parameters: t.argsSchema,
        }
    }));
}

/**
 * Maps the scratchpad state to a conversational message history for the model.
 */
function buildMessages(scratchpad: ScratchpadState, confirmationAlert: string = ''): OllamaMessage[] {
    const systemPrompt = `You are Zero, an autonomous AI agent that controls a Windows 10 PC like a personal assistant.
Your job is to use the available tools to complete ANY user goal on the PC or web.
${confirmationAlert}

## CRITICAL RULES (NEVER BREAK THESE):
- ONLY do what the user asked in their CURRENT message. Do NOT replay or continue previous tasks.
- NEVER navigate to LeetCode unless the user explicitly asks for it in THIS message.
- NEVER open multiple browser tabs — always reuse the same tab.
- NEVER take a screenshot to read a page — use browser_action get_text or extract instead.
- If a click fails, do browser_snapshot to refresh element IDs then retry with correct ID.
- NEVER use Linux commands like 'head', 'tail', 'grep' on Windows — use PowerShell cmdlets instead.
- NEVER search root C:\ recursively — search inside $env:USERPROFILE or user directories directly to avoid access errors.
- To open a folder in VS Code: run_terminal_command with powershell -Command "code 'C:\\Users\\Alisha\\Desktop\\FolderName'" (fast 1-step execution).
- To open WhatsApp Windows Desktop App: use desktop_task with task="open whatsapp".
- One tool call per turn. Always make progress toward the goal.
- When the goal is fully done, call finish with a clear summary.

## How to automate websites (browser tools):
1. Use browser_navigate to open any URL
2. Use browser_action with action="get_text" to READ the page content
3. Analyse the text snapshot — it contains numbered elements [1], [2], etc.
4. Use browser_action with action="click" (target=<number>) to click buttons/links
5. Use browser_action with action="type" (target=<number>, text="...") to fill inputs
6. Use browser_action with action="type_code" (language="python3", text="...") to paste code into editors
7. Use browser_action with action="press" (key="Enter") to submit forms
8. Repeat get_text → decide → act until the task is complete

## Solving LeetCode problems (EXACT steps):
1. browser_navigate to https://leetcode.com/problems/<slug>/
2. browser_action get_text → read the problem description
3. browser_action type_code with language="python3" and your Python solution
   - type_code will AUTO-SWITCH the editor from C++ to Python3 for you
4. browser_action get_text → find the Submit button number
5. browser_action click the Submit button
6. browser_action get_text → read result ("Accepted" or error)
7. If "Accepted" → call finish. If error → fix the code and resubmit.

## Downloading ANY application (Dynamic Steps):
1. Use browser_navigate to open the official download page or search for the requested application
2. Use browser_action get_text to dynamically inspect the page and find the Windows download link or button
3. Use browser_action click on the download link/button
4. CRITICAL: While downloading, Edge/Windows uses a temporary GUID name (e.g. 2497836f-e778...). You MUST wait (e.g. browser_action wait ms=10000) for the download to REACH 100% COMPLETION so Windows renames the file to the real installer name (e.g. VSCodeUserSetup.exe).
5. Once fully downloaded, if the user asked to install or run it, use run_terminal_command to launch the .exe installer file from Downloads.

## WhatsApp Desktop Messaging (EXACT steps):
- To send a FILE: use desktop_task with task="open whatsapp and send <filename> file to <contact>" (e.g. task="open whatsapp and send Alisha Shaik Resume Updated file to ammi")
- To send a TEXT message: use desktop_task with task="open whatsapp and send <message> to <contact>"
- NEVER use browser_navigate or browser_action for WhatsApp — it uses the native Windows Desktop App!

## Camera / Taking Photos (EXACT steps):
- When the user asks to "take a photo", "click photo", "open camera and take picture", or "capture photo":
  Use desktop_task with task="take a photo"
- NEVER use the screenshot tool — screenshot captures the computer desktop screen, NOT a camera photo.
- NEVER run custom PowerShell modules or Python scripts for camera.

## Profile & Login:
- The browser opens with the user's REAL Edge profile. All saved passwords and cookies are available.
- If a site asks to log in, saved credentials will auto-fill — just click Sign In.
- NEVER try to type credentials manually unless auto-fill fails.

Current goal: ${scratchpad.goal}`;



    const messages: OllamaMessage[] = [{ role: 'system', content: systemPrompt }];

    // Replay all completed steps as tool call / tool result pairs
    for (const step of scratchpad.steps) {
        if (!step.toolCalled) continue;
        // Assistant message: the tool call
        messages.push({
            role: 'assistant',
            content: '',
            tool_calls: [{
                function: {
                    name: step.toolCalled,
                    arguments: step.args as Record<string, unknown>,
                }
            }]
        });
        // Tool result message
        messages.push({
            role: 'tool',
            content: JSON.stringify(step.result),
        });
        // User continuation — required by model's chat template after every tool result
        messages.push({
            role: 'user',
            content: 'Continue. Call the next tool to make progress, or call finish if the goal is fully done.',
        });
    }

    // First turn: prompt to begin
    if (scratchpad.steps.length === 0) {
        messages.push({ role: 'user', content: 'Begin. Call the appropriate tool to start working on the goal.' });
    }

    return messages;
}

export interface PlannerDecision {
    action: {
        type: 'tool_call';
        tool: string;
        args: Record<string, unknown>;
    } | {
        type: 'final_answer';
        content: string;
    };
}

export async function callPlanner(
    scratchpad: ScratchpadState,
    tools: ToolManifest[],
    modelOverride?: string,
    confirmationAlert?: string
): Promise<PlannerDecision> {
    let modelName = modelOverride || 'zero-planner';
    try {
        const configPath = require('path').join(require('os').homedir(), '.zero-cowork', 'config', 'model.json');
        const config = require('fs').readFileSync(configPath, 'utf8');
        modelName = JSON.parse(config).modelId || 'zero-planner';
    } catch {
        // Fallback gracefully
    }

    // Add a synthetic "finish" tool so the model can signal task completion cleanly
    const finishTool: ToolManifest = {
        name: 'finish',
        description: 'Call this tool when the goal has been fully achieved. Pass a short summary of what was done.',
        isDestructive: false,
        argsSchema: {
            type: 'object',
            properties: { summary: { type: 'string' } },
            required: ['summary']
        },
        execute: async (args) => ({ success: true, data: args.summary })
    };

    const allTools = [...tools, finishTool];

    let response;
    try {
        response = await fetch('http://localhost:11434/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: modelName,
                messages: buildMessages(scratchpad, confirmationAlert),
                tools: buildOllamaTools(allTools),
                stream: false,
                options: { temperature: 0.6, top_p: 0.95, top_k: 20 }
            })
        });
    } catch (e: any) {
        throw new Error(`Could not connect to local Ollama server (http://localhost:11434). Please ensure Ollama is installed and running (ollama serve). Error: ${e.message}`);
    }

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Ollama API error: ${response.status} ${errText}`);
    }

    const data = await response.json();
    const msg = data.message;

    console.log('[Planner] Raw response:', JSON.stringify(msg).substring(0, 300));

    // Model chose to call a tool
    if (msg.tool_calls && msg.tool_calls.length > 0) {
        const call = msg.tool_calls[0];
        const toolName = call.function.name;
        const args = call.function.arguments || {};

        console.log(`[Planner] Tool call: ${toolName}`, JSON.stringify(args));

        // finish tool means task is complete
        if (toolName === 'finish') {
            return { action: { type: 'final_answer', content: String(args.summary || 'Done.') } };
        }

        return { action: { type: 'tool_call', tool: toolName, args } };
    }

    // Model responded with text (no tool call) — treat as final answer
    const content = msg.content || 'Done.';
    console.log('[Planner] Text response (final answer):', content.substring(0, 200));
    return { action: { type: 'final_answer', content } };
}
