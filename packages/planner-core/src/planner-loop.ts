import { callPlanner } from './ollama-client';
import { appendStep, createScratchpad, persistScratchpad, ScratchpadState } from './scratchpad';
import { getAutonomyState, recordSuccess, requiresApproval } from './autonomy-state';
import { ToolManifest } from './grammar-builder';
import { StepVerifier } from './step-verifier';

const verifier = new StepVerifier();

// We abstract out the tool registry dependency here to allow for mock registries during tests
export interface ToolRegistry {
    getManifests(): ToolManifest[];
    get(name: string): ToolManifest | undefined;
}

const MAX_STEPS_PER_TASK = 40;

export async function runTask(
    goal: string,
    toolRegistry: ToolRegistry,
    onUpdate: (s: ScratchpadState) => void,
    waitForUserApproval: (pending: NonNullable<ScratchpadState['pendingApproval']>) => Promise<boolean>
): Promise<ScratchpadState> {
    let scratchpad = createScratchpad(goal);
    onUpdate(scratchpad);

    for (let i = 0; i < MAX_STEPS_PER_TASK; i++) {
        const lastStep = scratchpad.steps[scratchpad.steps.length - 1];
        const verification = verifier.verifyLastStep(lastStep);

        if (verification === 'retry') {
            // System will naturally retry because scratchpad append keeps loop going
        } else if (verification === 'block') {
            scratchpad = { ...scratchpad, status: 'failed' };
            onUpdate(scratchpad);
            return scratchpad;
        }

        const confirmationPrompt = verifier.getConfirmationPrompt(lastStep);

        const decision = await callPlanner(scratchpad, toolRegistry.getManifests(), undefined, confirmationPrompt);

        if (decision.action.type === 'final_answer') {
            scratchpad = { ...scratchpad, status: 'complete' };
            onUpdate(scratchpad);
            return scratchpad;
        }

        const { tool, args } = decision.action;
        const toolDef = toolRegistry.get(tool);

        if (!toolDef) {
            // Grammar guarantees the NAME is one we registered, but guard anyway
            scratchpad = appendStep(scratchpad, {
                stepNumber: i + 1,
                timestamp: new Date().toISOString(),
                toolCalled: tool,
                args,
                result: { success: false, error: `Unknown tool: ${tool}` },
            });
            continue;
        }

        const needsApproval = requiresApproval(toolDef.isDestructive, getAutonomyState());

        if (needsApproval) {
            scratchpad = {
                ...scratchpad,
                status: 'awaiting_approval',
                pendingApproval: { tool, args, isDestructive: toolDef.isDestructive },
            };
            onUpdate(scratchpad);

            const approved = await waitForUserApproval(scratchpad.pendingApproval!);
            if (!approved) {
                scratchpad = appendStep(scratchpad, {
                    stepNumber: i + 1,
                    timestamp: new Date().toISOString(),
                    toolCalled: tool,
                    args,
                    result: { success: false, error: 'User declined this action.' },
                });
                scratchpad = { ...scratchpad, pendingApproval: null, status: 'executing' };
                onUpdate(scratchpad);
                continue;
            }
        }

        scratchpad = { ...scratchpad, status: 'executing', pendingApproval: null };
        onUpdate(scratchpad);

        let result;
        try {
            result = await toolDef.execute(args);
            if (result.success && !toolDef.isDestructive) {
                recordSuccess(); // Increments autonomy counter
            }
        } catch (err: any) {
            result = { success: false, error: String(err) };
        }

        scratchpad = appendStep(scratchpad, {
            stepNumber: i + 1,
            timestamp: new Date().toISOString(),
            toolCalled: tool,
            args,
            result,
        });
        onUpdate(scratchpad);
        await persistScratchpad(scratchpad);
    }

    scratchpad = { ...scratchpad, status: 'failed' };
    onUpdate(scratchpad);
    return scratchpad; // max steps exceeded
}
