import { readFileSync, readFile as _readFile } from 'fs';
import { readFile } from 'fs/promises';
import { join, extname } from 'path';
import type { ToolManifest } from '../../types';

export const readFileTool: ToolManifest = {
    name: 'read_file',
    description: 'Read the full contents of a file at the given absolute path. Supports text and PDF files.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Absolute path to the file to read.' } },
        required: ['path'],
    },
    execute: async ({ path }) => {
        try {
            const ext = extname(path as string).toLowerCase();

            // PDF branch: extract raw text using pdf-parse
            if (ext === '.pdf') {
                try {
                    const pdfParse = require('pdf-parse');
                    const buffer = readFileSync(path as string);
                    const data = await pdfParse(buffer);
                    return { success: true, data: data.text };
                } catch {
                    return { success: false, error: 'pdf-parse not installed. Run: npm install pdf-parse' };
                }
            }

            // Default: UTF-8 text read
            const content = await readFile(path as string, 'utf-8');
            return { success: true, data: content };
        } catch (err: any) {
            return { success: false, error: `Could not read ${path}: ${err.message}` };
        }
    },
};
