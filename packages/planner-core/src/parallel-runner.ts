import { callPlanner } from './ollama-client';
import { ScratchpadState } from './scratchpad';
import { ToolManifest } from './grammar-builder';

interface ParallelTask {
    goal: string;
    // Trivial tasks (like parsing a known date string) go to 0.8B. Most tasks go to 2B.
    isTrivial: boolean;
}

export class ParallelRunner {
    /**
     * Executes multiple subtasks in parallel using small models.
     */
    static async dispatchParallel(
        tasks: ParallelTask[],
        tools: ToolManifest[]
    ): Promise<{ goal: string; result: any }[]> {

        const promises = tasks.map(async (task) => {
            const modelOverride = task.isTrivial ? 'zero-runner-0.8b' : 'zero-runner-2b';

            // Build a temporary one-off scratchpad just for this small model
            const tempScratchpad: ScratchpadState = {
                taskId: 'temp-parallel-' + Date.now().toString(),
                goal: task.goal + " (Execute one single tool call to achieve this, then stop.)",
                status: 'executing',
                steps: [],
                pendingApproval: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };

            try {
                // Call the small model
                const decision = await callPlanner(tempScratchpad, tools, modelOverride);

                if (decision.action.type === 'tool_call') {
                    const tool = tools.find(t => t.name === decision.action.tool);
                    if (tool && !tool.isDestructive) {
                        const res = await tool.execute(decision.action.args);
                        return { goal: task.goal, result: res };
                    }
                    return { goal: task.goal, result: { success: false, error: 'Tool destructive or not found' } };
                }

                return { goal: task.goal, result: { success: true, data: decision.action.content } };
            } catch (err: any) {
                return { goal: task.goal, result: { success: false, error: err.message } };
            }
        });

        return Promise.all(promises);
    }
}
