import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export const runTerminalTool = {
    name: 'run_terminal_command',
    description: 'Execute a command in the terminal. Use this for building, testing, or running scripts.',
    isDestructive: true,
    argsSchema: {
        type: 'object',
        properties: {
            command: {
                type: 'string',
                description: 'The shell command to execute'
            },
            cwd: {
                type: 'string',
                description: 'The current working directory'
            }
        },
        required: ['command', 'cwd']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const command = args.command as string;
            const cwd = (args.cwd || process.cwd()) as string;

            if (!command || typeof command !== 'string') {
                return { success: false, error: 'command is required' };
            }

            const { stdout, stderr } = await execAsync(command, { cwd });

            return {
                success: true,
                data: {
                    stdout,
                    stderr,
                    command
                }
            };
        } catch (err: any) {
            return {
                success: false,
                error: `Command failed: ${err.message}`,
                data: {
                    stdout: err.stdout,
                    stderr: err.stderr,
                    code: err.code
                }
            };
        }
    }
};
