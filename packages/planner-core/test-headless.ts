import { runTask } from './src/planner-loop';
import { ToolManifest } from './src/grammar-builder';

const mockTools: ToolManifest[] = [
    {
        name: 'search_files',
        description: 'Search for a file',
        isDestructive: false,
        argsSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        execute: async (args) => { return { success: true, data: ['fake_file.txt'] }; }
    }
];

const mockRegistry = {
    getManifests: () => mockTools,
    get: (name: string) => mockTools.find(t => t.name === name)
};

async function testHeadless() {
    console.log("Starting headless test...");
    try {
        const finalState = await runTask(
            "Find a file",
            mockRegistry,
            (state) => console.log(`[Update] Status: ${state.status}, Steps: ${state.steps.length}`),
            async (pending) => true
        );
        console.log("Final State:", finalState.status);
        console.log("Steps taken:", finalState.steps.map(s => s.toolCalled));
    } catch (err) {
        console.error("Headless test failed:", err);
    }
}

testHeadless();
