import { execSync } from 'child_process';
import { ToolManifest } from '../../types';

function ps(cmd: string): string {
    try {
        return execSync(`powershell -NoProfile -Command "${cmd.replace(/"/g, '\\"')}"`,
            { timeout: 8000, encoding: 'utf8', windowsHide: true });
    } catch { return ''; }
}

export const systemInfoTool: ToolManifest = {
    name: 'system_info',
    description: 'Get information about this PC. Use this for: battery level/charging status, CPU usage, RAM usage, available storage, current time/date, IP address, PC name, OS version, uptime, network status.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            query: {
                type: 'string',
                description: 'What to get: "battery", "cpu", "ram", "storage", "time", "date", "ip", "network", "pc_name", "os", "uptime", "all"'
            }
        },
        required: ['query']
    },
    execute: async (args: Record<string, unknown>) => {
        const q = String(args.query || 'all').toLowerCase();
        const info: Record<string, any> = {};

        try {
            if (q === 'battery' || q === 'all') {
                const raw = ps(`Get-WmiObject Win32_Battery | Select-Object EstimatedChargeRemaining, BatteryStatus | ConvertTo-Json`);
                try {
                    const b = JSON.parse(raw.trim());
                    const status = b.BatteryStatus === 2 ? 'Charging' : 'Discharging';
                    info.battery = { level: b.EstimatedChargeRemaining + '%', status };
                } catch {
                    info.battery = { note: 'No battery (desktop PC or driver issue)' };
                }
            }

            if (q === 'cpu' || q === 'all') {
                const raw = ps(`Get-WmiObject Win32_Processor | Select-Object Name, LoadPercentage | ConvertTo-Json`);
                try {
                    const c = JSON.parse(raw.trim());
                    const cpu = Array.isArray(c) ? c[0] : c;
                    info.cpu = { name: cpu.Name?.trim(), usage: cpu.LoadPercentage + '%' };
                } catch {
                    info.cpu = { usage: ps(`(Get-WmiObject Win32_Processor).LoadPercentage`) + '%' };
                }
            }

            if (q === 'ram' || q === 'all') {
                const total = ps(`[math]::Round((Get-WmiObject Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)`).trim();
                const free = ps(`[math]::Round((Get-WmiObject Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)`).trim();
                info.ram = { total: total + ' GB', free: free + ' MB' };
            }

            if (q === 'storage' || q === 'all') {
                const raw = ps(`Get-PSDrive -PSProvider FileSystem | Where-Object {$_.Used -ne $null} | Select-Object Name, @{N='Used_GB';E={[math]::Round($_.Used/1GB,1)}}, @{N='Free_GB';E={[math]::Round($_.Free/1GB,1)}} | ConvertTo-Json`);
                try { info.storage = JSON.parse(raw.trim()); } catch { info.storage = raw.trim(); }
            }

            if (q === 'time' || q === 'all') {
                info.time = ps(`Get-Date -Format 'hh:mm tt, dddd MMMM dd yyyy'`).trim();
            }

            if (q === 'date' || q === 'all') {
                info.date = ps(`Get-Date -Format 'dddd, MMMM dd yyyy'`).trim();
            }

            if (q === 'ip' || q === 'network' || q === 'all') {
                const local = ps(`(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -notlike '169.*' -and $_.IPAddress -ne '127.0.0.1'} | Select-Object -First 1).IPAddress`).trim();
                info.ip = { local };
            }

            if (q === 'pc_name' || q === 'all') {
                info.pc_name = ps(`$env:COMPUTERNAME`).trim();
            }

            if (q === 'os' || q === 'all') {
                info.os = ps(`(Get-WmiObject Win32_OperatingSystem).Caption`).trim();
            }

            if (q === 'uptime' || q === 'all') {
                const secs = parseInt(ps(`[math]::Round((Get-Date) - (gcim Win32_OperatingSystem).LastBootUpTime | Select-Object -ExpandProperty TotalMinutes)`).trim());
                const h = Math.floor(secs / 60), m = secs % 60;
                info.uptime = `${h}h ${m}m`;
            }

            return { success: true, data: info };
        } catch (err: any) {
            return { success: false, error: String(err.message || err) };
        }
    }
};
