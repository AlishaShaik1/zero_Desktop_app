import { exec } from 'child_process';
import { promisify } from 'util';
import { ToolManifest } from '../../types';

const execAsync = promisify(exec);

export const runTerminalTool: ToolManifest = {
    name: 'run_terminal_command',
    description: 'Execute a command in the terminal. Use this for building, testing, or running scripts. Always runs with a 30-second timeout to prevent hangs.',
    isDestructive: true,
    argsSchema: {
        type: 'object',
        properties: {
            command: {
                type: 'string',
                description: 'The shell command to execute'
            }
        },
        required: ['command']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const command = args.command as string;

            if (!command || typeof command !== 'string') {
                return { success: false, error: 'command is required and must be a string' };
            }

            // Enforce CWD to ZERO_WORKING_FOLDER if available
            const cwd = process.env.ZERO_WORKING_FOLDER || process.cwd();

            // Execute with 30-second hard limit
            const { stdout, stderr } = await execAsync(command, { cwd, timeout: 30000 });

            return {
                success: true,
                data: {
                    stdout,
                    stderr
                }
            };
        } catch (err: any) {
            return {
                success: false,
                error: `Command failed or timed out: ${err.message}`,
                data: {
                    stdout: err.stdout,
                    stderr: err.stderr,
                    code: err.code
                }
            };
        }
    }
};
