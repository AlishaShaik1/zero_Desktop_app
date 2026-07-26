import { execSync } from 'child_process';
import path from 'path';
import os from 'os';
import { ToolManifest } from '../../types';

export const screenshotTool: ToolManifest = {
    name: 'screenshot',
    description: 'LAST RESORT ONLY: Take a screenshot of the screen. Do NOT use this to read web page content, LeetCode problems, or any text — use browser_navigate/read_webpage instead. Only use screenshot when the user explicitly asks for a screenshot or to capture a visual.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            filename: { type: 'string', description: 'Optional filename (without extension). Defaults to timestamp.' },
            open: { type: 'boolean', description: 'Whether to open the screenshot after saving. Default true.' }
        },
        required: []
    },
    execute: async (args: Record<string, unknown>) => {
        const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const name = String(args.filename || `screenshot-${ts}`).replace(/[<>:"/\\|?*]/g, '');
        const savePath = path.join(os.homedir(), 'Desktop', `${name}.png`);
        const shouldOpen = args.open !== false;

        const script = [
            `Add-Type -AssemblyName System.Windows.Forms`,
            `Add-Type -AssemblyName System.Drawing`,
            `$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds`,
            `$bmp = New-Object System.Drawing.Bitmap($screen.Width, $screen.Height)`,
            `$gfx = [System.Drawing.Graphics]::FromImage($bmp)`,
            `$gfx.CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)`,
            `$bmp.Save('${savePath.replace(/\\/g, '\\\\')}')`,
            `$gfx.Dispose()`,
            `$bmp.Dispose()`,
            shouldOpen ? `Start-Process '${savePath.replace(/\\/g, '\\\\')}'` : ''
        ].filter(Boolean).join('; ');

        try {
            execSync(`powershell -NoProfile -Command "${script}"`, { timeout: 15000, windowsHide: true });
            return {
                success: true,
                data: {
                    saved_to: savePath,
                    opened: shouldOpen,
                    message: `Screenshot saved to Desktop as "${name}.png"`
                }
            };
        } catch (err: any) {
            return { success: false, error: String(err.message) };
        }
    }
};
