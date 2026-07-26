import { execSync, spawn } from 'child_process';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { ToolManifest } from '../../types';

// Active timers map: id → { label, timeoutRef }
const activeTimers = new Map<string, { label: string; handle: NodeJS.Timeout }>();

function showNotification(title: string, message: string) {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = [System.Drawing.SystemIcons]::Information
$notify.Visible = $true
$notify.ShowBalloonTip(8000, '${title.replace(/'/g, "''")}', '${message.replace(/'/g, "''")}', [System.Windows.Forms.ToolTipIcon]::Info)
Start-Sleep -Seconds 3
$notify.Dispose()`.trim();
    try {
        execSync(`powershell -NoProfile -WindowStyle Hidden -Command "${script.replace(/"/g, '\\"').replace(/\n/g, '; ')}"`,
            { timeout: 12000, windowsHide: true });
    } catch { /* silent */ }
}

function parseDuration(text: string): number | null {
    // Returns milliseconds
    const t = text.toLowerCase().trim();
    const patterns: [RegExp, number][] = [
        [/(\d+)\s*hour[s]?/, 3600000],
        [/(\d+)\s*hr[s]?/, 3600000],
        [/(\d+)\s*minute[s]?/, 60000],
        [/(\d+)\s*min[s]?/, 60000],
        [/(\d+)\s*second[s]?/, 1000],
        [/(\d+)\s*sec[s]?/, 1000],
    ];
    let total = 0;
    let matched = false;
    for (const [re, multiplier] of patterns) {
        const m = t.match(re);
        if (m) { total += parseInt(m[1]) * multiplier; matched = true; }
    }
    return matched ? total : null;
}

function parseAlarmTime(text: string): number | null {
    // Returns ms until that time today/tomorrow
    const t = text.toLowerCase().trim();
    const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (!m) return null;
    let h = parseInt(m[1]), min = parseInt(m[2] || '0');
    const ampm = m[3];
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    const now = new Date();
    const alarm = new Date();
    alarm.setHours(h, min, 0, 0);
    if (alarm <= now) alarm.setDate(alarm.getDate() + 1); // next day
    return alarm.getTime() - now.getTime();
}

export const setTimerTool: ToolManifest = {
    name: 'set_timer',
    description: 'Set a timer or alarm. Use this for: "set a timer for 10 minutes", "remind me in 30 minutes", "wake me up at 7am", "alarm at 9:30pm", "cancel timer". Shows a Windows notification when time is up.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            action: { type: 'string', description: '"set" to create a timer/alarm, "list" to see active timers, "cancel" to cancel one' },
            duration: { type: 'string', description: 'Duration for timer, e.g. "10 minutes", "1 hour 30 minutes", "45 seconds"' },
            alarm_time: { type: 'string', description: 'Specific time for alarm, e.g. "7am", "9:30pm", "14:00"' },
            label: { type: 'string', description: 'Optional label like "take medicine", "meeting starts"' },
            timer_id: { type: 'string', description: 'Timer ID to cancel (from list action)' }
        },
        required: ['action']
    },
    execute: async (args: Record<string, unknown>) => {
        const action = String(args.action || 'set').toLowerCase();
        const label = String(args.label || 'Timer');

        if (action === 'list') {
            const timers = Array.from(activeTimers.entries()).map(([id, t]) => ({ id, label: t.label }));
            return { success: true, data: { active_timers: timers, count: timers.length } };
        }

        if (action === 'cancel') {
            const id = String(args.timer_id || '');
            const t = activeTimers.get(id);
            if (t) {
                clearTimeout(t.handle);
                activeTimers.delete(id);
                return { success: true, data: { cancelled: id, label: t.label } };
            }
            return { success: false, error: `No timer with ID "${id}". Use action: "list" to see active timers.` };
        }

        // action === 'set'
        let ms: number | null = null;
        let type = 'timer';

        if (args.duration) {
            ms = parseDuration(String(args.duration));
            type = 'timer';
        } else if (args.alarm_time) {
            ms = parseAlarmTime(String(args.alarm_time));
            type = 'alarm';
        }

        if (ms === null || ms <= 0) {
            return { success: false, error: 'Could not understand time. Try "10 minutes", "1 hour", "7am", "9:30pm"' };
        }

        const id = `${Date.now()}`;
        const handle = setTimeout(() => {
            activeTimers.delete(id);
            const msg = type === 'alarm'
                ? `⏰ Alarm! ${label}`
                : `⏱ Time's up! ${label}`;
            showNotification('Zero Assistant', msg);
        }, ms);

        activeTimers.set(id, { label, handle });

        const mins = Math.round(ms / 60000);
        const secs = Math.round(ms / 1000);
        const humanTime = ms >= 3600000
            ? `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`
            : ms >= 60000 ? `${mins} min` : `${secs} sec`;

        return {
            success: true,
            data: {
                timer_id: id,
                label,
                type,
                fires_in: humanTime,
                message: `✅ ${type === 'alarm' ? 'Alarm' : 'Timer'} set! You'll get a notification in ${humanTime}.`
            }
        };
    }
};
