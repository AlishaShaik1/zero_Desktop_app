const fs = require('fs');
const path = require('path');

const mainJsPath = path.join(__dirname, 'vscode', 'out', 'main.js');
const orchestratorPath = path.join(__dirname, '..', 'packages', 'zero-core', 'src', 'orchestrator.ts');

if (!fs.existsSync(mainJsPath)) {
    console.error('Error: vscode/out/main.js not found. Run this after VSCodium compiles but before packaging.');
    process.exit(1);
}

// 1. Compile orchestrator.ts using esbuild or tsc if needed, but since Electron supports require,
// we will just transpile it to JS quickly and inject.
const { execSync } = require('child_process');
console.log('Compiling ZeroOrchestrator...');
execSync(`npx tsc ${orchestratorPath} --outDir ${path.join(__dirname, 'vscode', 'out')}`, { stdio: 'inherit' });

// 2. Append the bootloader to main.js
const bootloader = `
// --- ZERO IDE BOOTLOADER ---
try {
    const { ZeroOrchestrator } = require('./orchestrator.js');
    const orchestrator = new ZeroOrchestrator(__dirname);
    orchestrator.startWorkers().catch(console.error);
    
    const { app } = require('electron');
    app.on('before-quit', () => {
        orchestrator.stopWorkers();
    });
} catch (err) {
    console.error('Failed to boot Zero Orchestrator:', err);
}
// ---------------------------
`;

console.log('Injecting ZeroOrchestrator into main.js...');
fs.appendFileSync(mainJsPath, bootloader);
console.log('Injection successful!');
