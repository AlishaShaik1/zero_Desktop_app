import { readFile, writeFile } from 'fs/promises';
import { execSync } from 'child_process';
import { extname } from 'path';
import type { ToolManifest } from '../../types';

// npm install diff
const { applyPatch } = require('diff');

function reverifyFile(filePath: string): { clean: boolean; output: string } {
    const ext = extname(filePath).replace('.', '').toLowerCase();
    const linters: Record<string, string> = {
        ts: `npx --yes tsc --noEmit "${filePath}"`,
        js: `npx --yes eslint "${filePath}"`,
        py: `python -m py_compile "${filePath}"`,
        json: `node -e "JSON.parse(require('fs').readFileSync('${filePath}','utf8'))"`,
    };
    const cmd = linters[ext];
    if (!cmd) return { clean: true, output: 'No linter for this file type — skipped.' };

    try {
        const output = execSync(cmd, { encoding: 'utf-8', timeout: 20000 });
        return { clean: true, output: output || 'No lint errors.' };
    } catch (err: any) {
        return { clean: false, output: err.stdout?.toString() ?? String(err) };
    }
}

export const writeFileTool: ToolManifest = {
    name: 'write_file',
    description:
        'Apply a unified diff patch to an existing file. Does NOT accept full file content — ' +
        'generate a minimal unified diff describing only the changed lines.',
    isDestructive: true,
    argsSchema: {
        type: 'object',
        properties: {
            path: { type: 'string', description: 'Absolute path to the file to patch.' },
            unifiedDiff: { type: 'string', description: 'Unified diff string (diff -u format) to apply.' },
        },
        required: ['path', 'unifiedDiff'],
    },
    execute: async ({ path, unifiedDiff }) => {
        try {
            const original = await readFile(path as string, 'utf-8');
            const patched = applyPatch(original, unifiedDiff as string);

            if (patched === false) {
                return {
                    success: false,
                    error: 'Patch did not apply cleanly — file may have changed since it was read. Re-read the file and regenerate the patch.',
                };
            }

            await writeFile(path as string, patched, 'utf-8');
            const verification = reverifyFile(path as string);

            return {
                success: true,
                data: { written: true, verification },
            };
        } catch (err: any) {
            return { success: false, error: `write_file failed: ${err.message}` };
        }
    },
};
