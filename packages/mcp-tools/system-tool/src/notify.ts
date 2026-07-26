import { execSync } from 'child_process';
import { ToolManifest } from '../../types';

function showToast(title: string, message: string, iconType: string = 'Info') {
    const validIcon = ['Info', 'Warning', 'Error'].includes(iconType) ? iconType : 'Info';
    const drawingIcon = validIcon === 'Info' ? 'Information' : validIcon;
    const script = [
        `Add-Type -AssemblyName System.Windows.Forms`,
        `$n = New-Object System.Windows.Forms.NotifyIcon`,
        `$n.Icon = [System.Drawing.SystemIcons]::${drawingIcon}`,
        `$n.Visible = $true`,
        `$n.ShowBalloonTip(6000, '${title.replace(/'/g, "''")}', '${message.replace(/'/g, "''")}', [System.Windows.Forms.ToolTipIcon]::${validIcon})`,
        `Start-Sleep -Seconds 2`,
        `$n.Dispose()`,
    ].join('; ');
    execSync(`powershell -NoProfile -WindowStyle Hidden -Command "${script}"`,
        { timeout: 10000, windowsHide: true });
}

export const notifyTool: ToolManifest = {
    name: 'notify',
    description: 'Show a Windows desktop notification/toast. Use to remind user of something, confirm an action, or show any important message.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            title: { type: 'string', description: 'Notification title, e.g. "Zero Assistant"' },
            message: { type: 'string', description: 'The notification body text' },
            icon: { type: 'string', description: '"Info" (default), "Warning", or "Error"' }
        },
        required: ['message']
    },
    execute: async (args: Record<string, unknown>) => {
        const title = String(args.title || 'Zero Assistant');
        const message = String(args.message || '');
        const iconRaw = String(args.icon || '');
        const icon = ['Warning', 'Error'].includes(iconRaw) ? iconRaw : 'Info';
        try {
            showToast(title, message, icon);
            return { success: true, data: { notified: true, title, message } };
        } catch (err: any) {
            return { success: false, error: String(err.message) };
        }
    }
};
