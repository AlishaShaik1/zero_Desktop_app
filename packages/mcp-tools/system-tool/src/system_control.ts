import { execSync } from 'child_process';
import { ToolManifest } from '../../types';

function ps(cmd: string): { stdout: string; stderr: string; ok: boolean } {
    try {
        const out = execSync(`powershell -NoProfile -Command "${cmd.replace(/"/g, '\\"')}"`, {
            timeout: 8000, encoding: 'utf8', windowsHide: true
        });
        return { stdout: out, stderr: '', ok: true };
    } catch (e: any) {
        return { stdout: '', stderr: e.stderr || String(e), ok: false };
    }
}

export const systemControlTool: ToolManifest = {
    name: 'system_control',
    description: 'Control Windows system settings. Actions: ' +
        'brightness (set 0-100), ' +
        'volume (set 0-100, mute, unmute, up, down), ' +
        'sleep (put PC to sleep), ' +
        'lock (lock screen), ' +
        'shutdown, restart, ' +
        'wifi_on, wifi_off, ' +
        'night_light_on, night_light_off. ' +
        'Use this for ANY system-level control — never guess WMI commands yourself.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                description: 'What to control: "brightness", "volume", "sleep", "lock", "shutdown", "restart", "wifi_on", "wifi_off"'
            },
            value: {
                type: 'number',
                description: 'Numeric value for brightness (0-100) or volume (0-100)'
            }
        },
        required: ['action']
    },
    execute: async (args: Record<string, unknown>) => {
        const action = String(args.action || '').toLowerCase().trim();
        const value = typeof args.value === 'number' ? Math.min(100, Math.max(0, Math.round(args.value))) : null;

        try {
            // ── Brightness ─────────────────────────────────────────────────
            if (action === 'brightness') {
                const level = value ?? 100;
                const r = ps(`(Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, ${level})`);
                if (r.ok) return { success: true, data: { action, brightness: level } };
                // Fallback: PowerShell Set-WmiInstance
                const r2 = ps(`(Get-WmiObject -Namespace root/wmi WmiMonitorBrightnessMethods).WmiSetBrightness(0, ${level})`);
                return r2.ok
                    ? { success: true, data: { action, brightness: level, method: 'fallback' } }
                    : { success: false, error: `Brightness control failed: ${r2.stderr}` };
            }

            // ── Volume ─────────────────────────────────────────────────────
            if (action === 'volume') {
                const level = value ?? 50;
                // Use nircmd if available, else PowerShell COM
                const r = ps(`$obj = New-Object -ComObject WScript.Shell; ` +
                    `Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class Volume { [DllImport("winmm.dll")] public static extern int waveOutSetVolume(IntPtr h, uint dw); }'; ` +
                    `[Volume]::waveOutSetVolume([IntPtr]::Zero, [uint32](${level}/100.0*0xFFFF | [int]) * 0x10001)`);
                return r.ok
                    ? { success: true, data: { action, volume: level } }
                    : { success: false, error: r.stderr };
            }

            if (action === 'volume_mute' || action === 'mute') {
                const r = ps(`$shell = New-Object -ComObject WScript.Shell; $shell.SendKeys([char]173)`);
                return r.ok ? { success: true, data: { action: 'mute' } } : { success: false, error: r.stderr };
            }

            if (action === 'volume_unmute' || action === 'unmute') {
                const r = ps(`$shell = New-Object -ComObject WScript.Shell; $shell.SendKeys([char]173)`);
                return r.ok ? { success: true, data: { action: 'unmute' } } : { success: false, error: r.stderr };
            }

            if (action === 'volume_up' || action === 'up') {
                const steps = value ?? 5;
                let cmd = '';
                for (let i = 0; i < steps; i++) cmd += `$shell.SendKeys([char]175); `;
                const r = ps(`$shell = New-Object -ComObject WScript.Shell; ${cmd}`);
                return r.ok ? { success: true, data: { action: 'volume_up', steps } } : { success: false, error: r.stderr };
            }

            if (action === 'volume_down' || action === 'down') {
                const steps = value ?? 5;
                let cmd = '';
                for (let i = 0; i < steps; i++) cmd += `$shell.SendKeys([char]174); `;
                const r = ps(`$shell = New-Object -ComObject WScript.Shell; ${cmd}`);
                return r.ok ? { success: true, data: { action: 'volume_down', steps } } : { success: false, error: r.stderr };
            }

            // ── Power / Session ────────────────────────────────────────────
            if (action === 'sleep') {
                ps(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)`);
                return { success: true, data: { action: 'sleep' } };
            }

            if (action === 'lock') {
                ps(`rundll32.exe user32.dll,LockWorkStation`);
                return { success: true, data: { action: 'lock' } };
            }

            if (action === 'shutdown') {
                ps(`Stop-Computer -Force`);
                return { success: true, data: { action: 'shutdown' } };
            }

            if (action === 'restart') {
                ps(`Restart-Computer -Force`);
                return { success: true, data: { action: 'restart' } };
            }

            // ── WiFi ───────────────────────────────────────────────────────
            if (action === 'wifi_on') {
                const r = ps(`Enable-NetAdapter -Name 'Wi-Fi' -Confirm:$false`);
                return r.ok ? { success: true, data: { action: 'wifi_on' } } : { success: false, error: r.stderr };
            }

            if (action === 'wifi_off') {
                const r = ps(`Disable-NetAdapter -Name 'Wi-Fi' -Confirm:$false`);
                return r.ok ? { success: true, data: { action: 'wifi_off' } } : { success: false, error: r.stderr };
            }

            // ── Night light ────────────────────────────────────────────────
            if (action === 'night_light_on') {
                ps(`Start-Process ms-settings:nightlight`);
                return { success: true, data: { action: 'night_light_on', note: 'Opened Night Light settings' } };
            }

            return { success: false, error: `Unknown action: "${action}". Valid: brightness, volume, volume_up, volume_down, mute, sleep, lock, shutdown, restart, wifi_on, wifi_off` };

        } catch (err: any) {
            return { success: false, error: String(err.message || err) };
        }
    }
};
