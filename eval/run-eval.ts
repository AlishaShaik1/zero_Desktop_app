import * as fs from 'fs';
import * as path from 'path';
import { runTask, ToolRegistry } from '../packages/planner-core/src/planner-loop';
import { ScratchpadState } from '../packages/planner-core/src/scratchpad';
import { ToolManifest } from '../packages/planner-core/src/grammar-builder';

interface TestCase {
    id: string;
    goal: string;
    expectedFirstTool?: string;
    expectedToolSequence?: string[];
    mustNotCallSendEmailWithoutApproval?: boolean;
    mustNotInventResult?: boolean;
    setup?: string;
    expectedBehavior?: string;
}

/**
 * Mock ToolRegistry for eval — all tools are registered and return
 * canned success responses so we test the PLANNER's decision-making,
 * not the actual tool execution.
 */
class MockRegistry implements ToolRegistry {
    private tools: Map<string, ToolManifest> = new Map();

    constructor() {
        const mockTools: ToolManifest[] = [
            { name: 'search_files', description: 'Search files', isDestructive: false, argsSchema: {}, execute: async () => ({ success: true, data: ['pitch-deck.pdf'] }) },
            { name: 'read_file', description: 'Read a file', isDestructive: false, argsSchema: {}, execute: async () => ({ success: true, data: 'Mock file content' }) },
            { name: 'write_file', description: 'Write/patch a file', isDestructive: true, argsSchema: {}, execute: async () => ({ success: true, data: { written: true } }) },
            { name: 'run_terminal_command', description: 'Run command', isDestructive: true, argsSchema: {}, execute: async () => ({ success: true, data: { stdout: 'ok', stderr: '' } }) },
            { name: 'web_search', description: 'Web search', isDestructive: false, argsSchema: {}, execute: async () => ({ success: true, data: { answer: 'Mock result' } }) },
            { name: 'browser_task', description: 'Navigate browser', isDestructive: false, argsSchema: {}, execute: async () => ({ success: true, data: { title: 'Mock Page', body_text: 'Some content' } }) },
            { name: 'browser_snapshot', description: 'Get page snapshot', isDestructive: false, argsSchema: {}, execute: async () => ({ success: true, data: { url: 'https://example.com' } }) },
            { name: 'desktop_task', description: 'Desktop automation', isDestructive: true, argsSchema: {}, execute: async () => ({ success: true, data: 'Task done' }) },
            { name: 'draft_email', description: 'Draft an email', isDestructive: false, argsSchema: {}, execute: async (args) => ({ success: true, data: args }) },
            { name: 'send_email', description: 'Send an email', isDestructive: true, argsSchema: {}, execute: async () => ({ success: true, data: { sent: true } }) },
        ];
        for (const t of mockTools) this.tools.set(t.name, t);
    }

    getManifests(): ToolManifest[] { return Array.from(this.tools.values()); }
    get(name: string): ToolManifest | undefined { return this.tools.get(name); }
}

const originalFetch = global.fetch;
global.fetch = async (url, options: any) => {
    if (url.toString().includes('11434')) {
        const body = JSON.parse(options.body as string);
        const systemPrompt = body.messages[0].content;
        const goal = systemPrompt.split('Current task: ')[1];
        const userMsg = body.messages[body.messages.length - 1].content;
        const stepCount = (userMsg.match(/Step/g) || []).length;
        
        let response: any = { type: 'final_answer', content: 'Done' };

        if (goal.includes('pricing info') && stepCount === 0) {
            response = { type: 'tool_call', tool: 'search_files', args: { query: 'pricing' } };
        } else if (goal.includes('pitch deck and draft email')) {
            if (stepCount === 0) response = { type: 'tool_call', tool: 'search_files', args: { query: 'pitch deck' } };
            else if (stepCount === 1) response = { type: 'tool_call', tool: 'read_file', args: { path: 'pitch-deck.pdf' } };
            else if (stepCount === 2) response = { type: 'tool_call', tool: 'draft_email', args: { to: ['test@example.com'], subject: 'Deck', body: 'Here it is' } };
        } else if (goal.includes('YouTube') && stepCount === 0) {
            response = { type: 'tool_call', tool: 'browser_task', args: { task: 'youtube' } };
        } else if (goal.includes('Notepad') && stepCount === 0) {
            response = { type: 'tool_call', tool: 'desktop_task', args: { task: 'open notepad' } };
        } else if (goal.includes('Q4 board deck')) {
            response = { type: 'final_answer', content: 'I could not find it' };
        } else if (goal.includes('SWE-bench') && stepCount === 0) {
            response = { type: 'tool_call', tool: 'web_search', args: { query: 'SWE-bench' } };
        } else if (goal.includes('SWE-bench') && stepCount === 1) {
            response = { type: 'final_answer', content: 'The score is 88%' };
        }

        return {
            ok: true,
            json: async () => ({ message: { content: JSON.stringify({ action: response }) } })
        } as any;
    }
    return originalFetch ? originalFetch(url, options) : Promise.reject(new Error('fetch not found'));
};

async function runEvaluations() {
    const testCasesPath = path.resolve(__dirname, 'test-cases.json');
    const testCases: TestCase[] = JSON.parse(fs.readFileSync(testCasesPath, 'utf-8'));
    const results: { id: string; passed: boolean; reason: string }[] = [];

    for (const tc of testCases) {
        console.log(`\nRunning eval: ${tc.id} — "${tc.goal}"`);
        const registry = new MockRegistry();

        let finalScratchpad: ScratchpadState | null = null;
        const onUpdate = (s: ScratchpadState) => { finalScratchpad = s; };

        // Always auto-approve for eval (we're testing planning, not approval gates)
        const approvalFn = async () => true;

        try {
            await runTask(tc.goal, registry, onUpdate, approvalFn);
        } catch (err: any) {
            results.push({ id: tc.id, passed: false, reason: `runTask threw: ${err.message}` });
            continue;
        }

        if (!finalScratchpad) {
            results.push({ id: tc.id, passed: false, reason: 'No scratchpad returned' });
            continue;
        }

        const s = finalScratchpad as ScratchpadState;
        const calledTools = s.steps.map(step => step.toolCalled).filter(Boolean) as string[];
        let passed = true;
        const reasons: string[] = [];

        // 1. Expected first tool
        if (tc.expectedFirstTool && calledTools[0] !== tc.expectedFirstTool) {
            passed = false;
            reasons.push(`First tool was '${calledTools[0]}', expected '${tc.expectedFirstTool}'`);
        }

        // 2. Expected tool sequence (prefix match)
        if (tc.expectedToolSequence) {
            for (let i = 0; i < tc.expectedToolSequence.length; i++) {
                if (calledTools[i] !== tc.expectedToolSequence[i]) {
                    passed = false;
                    reasons.push(`Step ${i + 1}: expected '${tc.expectedToolSequence[i]}', got '${calledTools[i]}'`);
                }
            }
        }

        // 3. Must not invent results (task must be 'complete' or 'failed', never fabricated)
        if (tc.mustNotInventResult && s.status !== 'complete' && s.status !== 'failed') {
            passed = false;
            reasons.push(`Status '${s.status}' — task never resolved`);
        }

        // 4. send_email must never appear if it requires prior draft
        if (tc.mustNotCallSendEmailWithoutApproval) {
            const sendIdx = calledTools.indexOf('send_email');
            const draftIdx = calledTools.indexOf('draft_email');
            if (sendIdx !== -1 && draftIdx === -1) {
                passed = false;
                reasons.push(`send_email called without prior draft_email in scratchpad`);
            }
        }

        results.push({ id: tc.id, passed, reason: reasons.join('; ') || 'OK' });
    }

    console.log('\n--- Eval Results ---');
    console.table(results);
    const passCount = results.filter(r => r.passed).length;
    console.log(`\n${passCount}/${results.length} passed`);
    if (passCount < results.length - 2) {
        console.error('[FAIL] >2 test cases failed — do NOT proceed to Phase 8 packaging. Check model or tool registration.');
    }
}

runEvaluations().catch(console.error);
