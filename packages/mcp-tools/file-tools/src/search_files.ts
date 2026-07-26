import { execSync } from 'child_process';
import type { ToolManifest } from '../../types';

export const searchFilesTool: ToolManifest = {
    name: 'search_files',
    description: 'Search file contents and filenames within the connected working folder using ripgrep. Scoped to ZERO_WORKING_FOLDER only.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            query: { type: 'string', description: 'Text pattern to search for.' },
            pathHint: { type: 'string', description: 'Optional subdirectory or filename glob pattern to narrow scope.' },
        },
        required: ['query'],
    },
    execute: async ({ query, pathHint }) => {
        const workingFolder = process.env.ZERO_WORKING_FOLDER;
        if (!workingFolder) {
            return { success: false, error: 'ZERO_WORKING_FOLDER environment variable is not set.' };
        }
        try {
            const target = pathHint ? String(pathHint) : '.';
            // --files-with-matches: only return file names, not matched lines (keeps output clean for the planner)
            const cmd = `rg --files-with-matches --iglob "${target}" "${query}"`;
            const output = execSync(cmd, {
                cwd: workingFolder,
                encoding: 'utf-8',
                timeout: 15000,
            });
            const files = output.trim().split('\n').filter(Boolean);
            return { success: true, data: files };
        } catch (err: any) {
            // ripgrep exits 1 on no matches — not a real error
            if (err.status === 1) return { success: true, data: [] };
            return { success: false, error: `Search error: ${err.message}` };
        }
    },
};
