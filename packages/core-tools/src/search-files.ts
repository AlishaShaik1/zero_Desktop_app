import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export const searchFilesTool = {
    name: 'search_files',
    description: 'Search for text patterns across files in a directory using ripgrep or git grep.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            query: {
                type: 'string',
                description: 'The string or regular expression pattern to search for'
            },
            directory: {
                type: 'string',
                description: 'The root directory to search within'
            }
        },
        required: ['query', 'directory']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const query = args.query as string;
            const directory = args.directory as string;

            if (!query || typeof query !== 'string') {
                return { success: false, error: 'query is required' };
            }
            if (!directory || typeof directory !== 'string') {
                return { success: false, error: 'directory is required' };
            }

            // Using git grep as ripgrep fallback, or ripgrep if installed. 
            // First we try ripgrep (rg), if not found, we use git grep.
            let command = `rg -n "${query.replace(/"/g, '\\"')}" "${directory}"`;
            let stdout, stderr;

            try {
                const res = await execAsync(command);
                stdout = res.stdout;
            } catch (err: any) {
                if (err.stdout) {
                    stdout = err.stdout;
                } else {
                    // Try fallback to git grep or standard recursive dir search
                    command = `grep -rn "${query.replace(/"/g, '\\"')}" .`;
                    const res = await execAsync(command, { cwd: directory });
                    stdout = res.stdout;
                }
            }

            return {
                success: true,
                data: {
                    results: stdout,
                    query,
                    directory
                }
            };
        } catch (err: any) {
            // grep returns exit code 1 if no matches found
            if (err.code === 1) {
                return { success: true, data: { results: '', query: args.query, directory: args.directory } };
            }
            return { success: false, error: String(err) };
        }
    }
};
