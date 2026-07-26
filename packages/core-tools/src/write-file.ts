import * as fs from 'fs/promises';
import * as diff from 'diff';
import * as ts from 'typescript';

export const writeFileTool = {
    name: 'write_file',
    description: 'Apply a unified diff patch to modify an existing file, or create a new file with content. For edits, it will reject patches that cause syntax errors in JS/TS.',
    isDestructive: true,
    argsSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Absolute path to the target file'
            },
            patch: {
                type: 'string',
                description: 'The Git Unified Diff format string to apply. If creating a new file, just provide the full content and omit the patch.'
            },
            content: {
                type: 'string',
                description: 'Optional content to use instead of a patch if creating a new file completely from scratch.'
            }
        },
        required: ['path']
    },
    execute: async (args: Record<string, unknown>) => {
        try {
            const filePath = args.path as string;
            const patchContent = args.patch as string;
            const absoluteContent = args.content as string;

            if (!filePath) {
                return { success: false, error: 'path is required' };
            }
            if (!patchContent && !absoluteContent) {
                return { success: false, error: 'Either patch or content must be provided' };
            }

            let newContent = '';

            try {
                // Check if file exists to modify it
                const existing = await fs.readFile(filePath, 'utf8');

                if (patchContent) {
                    const patches = diff.parsePatch(patchContent);
                    if (!patches || patches.length === 0) {
                        return { success: false, error: 'Could not parse patch content as standard Unified Diff format.' };
                    }
                    const patchedResult = diff.applyPatch(existing, patches[0]);

                    if (patchedResult === false) {
                        return { success: false, error: 'Patch application failed. Context lines likely did not match.' };
                    }
                    newContent = patchedResult;
                } else if (absoluteContent) {
                    newContent = absoluteContent;
                }
            } catch (err: any) {
                // File does not exist, expecting a creation step.
                if (err.code === 'ENOENT') {
                    if (absoluteContent) {
                        newContent = absoluteContent;
                    } else if (patchContent) {
                        // Sometimes the models hallucinate patches for new files instead of full text
                        return { success: false, error: 'File does not exist. Please provide "content" rather than "patch" to create a new file.' };
                    }
                } else {
                    return { success: false, error: `Failed to read existing file: ${err.message}` };
                }
            }

            // Syntax validation check
            if (filePath.endsWith('.js') || filePath.endsWith('.ts') || filePath.endsWith('.tsx') || filePath.endsWith('.jsx')) {
                const sourceFile = ts.createSourceFile(filePath, newContent, ts.ScriptTarget.Latest, true);

                // Expose internal parseDiagnostics which typescript adds when parse fails
                const diagnostics = (sourceFile as any).parseDiagnostics;

                if (diagnostics && diagnostics.length > 0) {
                    // Extract errors to reject tool call
                    const errorMessage = diagnostics.map((d: any) => {
                        const { line, character } = sourceFile.getLineAndCharacterOfPosition(d.start);
                        const messageText = typeof d.messageText === 'string' ? d.messageText : d.messageText.messageText;
                        return `Line ${line + 1}:${character + 1} - ${messageText}`;
                    }).join('\n');

                    return {
                        success: false,
                        error: `Patch rejected due to syntax errors introduced:\n${errorMessage}`
                    };
                }
            }

            // Save if passed checks
            await fs.writeFile(filePath, newContent, 'utf8');

            return {
                success: true,
                data: {
                    path: filePath,
                    bytesWritten: newContent.length
                }
            };
        } catch (err: any) {
            return { success: false, error: String(err) };
        }
    }
};
