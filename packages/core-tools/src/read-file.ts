import * as fs from 'fs/promises';
import * as path from 'path';

export const readFileTool = {
    name: 'read_file',
    description: 'Read the contents of a file. Use this to read source code and configuration files.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'The absolute path to the file to read'
            }
        },
        required: ['path']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const filePath = args.path as string;

            if (!filePath || typeof filePath !== 'string') {
                return { success: false, error: 'path is required and must be a string' };
            }

            const data = await fs.readFile(filePath, 'utf8');
            return {
                success: true,
                data: {
                    content: data,
                    path: filePath
                }
            };
        } catch (err: any) {
            return { success: false, error: String(err) };
        }
    }
};
