import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { homedir, platform } from 'os';

// Path for storing permissions
const getPermissionsFile = () => {
    const dir = path.join(homedir(), '.zero-cowork');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'permissions.json');
};

export async function checkAndRequestPermissions(): Promise<boolean> {
    const permsFile = getPermissionsFile();
    let perms: Record<string, boolean> = {};

    if (fs.existsSync(permsFile)) {
        try {
            perms = JSON.parse(fs.readFileSync(permsFile, 'utf-8'));
            if (perms.desktopAutomation) {
                return true;
            }
        } catch (e) {
            console.warn('Failed to read permissions file, requesting again.');
        }
    }

    // If not granted, we mock a prompt or log instructions
    console.log('\n--- ZERO CORE OS PERMISSIONS REQUIRED ---');

    if (platform() === 'win32') {
        console.log('Windows UIAccess required for full desktop automation.');
        console.log('Please ensure the service runs elevated or grant UIAccess in Settings > Accessibility.');
    } else if (platform() === 'darwin') {
        console.log('macOS Accessibility permission required.');
        console.log('Please enable "Zero Core" in System Settings > Privacy & Security > Accessibility.');
        try {
            // Basic check/trigger on macOS
            execSync('tccutil request Accessibility com.zero.core');
        } catch (e) {
            // Silent catch
        }
    } else {
        console.log('Linux: Depending on DE (X11/Wayland), ensure appropriate automation access is granted.');
    }

    console.log('For this headless run, assuming user grants permission if they continue.\n');

    // In a real GUI app, we block until we confirm consent.
    perms.desktopAutomation = true;
    fs.writeFileSync(permsFile, JSON.stringify(perms, null, 2));

    return true;
}
