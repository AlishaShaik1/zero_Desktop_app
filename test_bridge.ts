import { deviceBridge } from './packages/zero-core/src/deviceBridge';

async function test() {
    console.log('Testing Supabase Device Bridge connection...');
    const result = await deviceBridge.startBridge();
    console.log('Result:', result);
}

test().catch(console.error);
