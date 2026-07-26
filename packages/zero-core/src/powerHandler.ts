import { exec } from 'child_process';
import notifier from 'node-notifier';
import os from 'os';

export async function promptConsentAndEnableWake(): Promise<boolean> {
    const isWindows = os.platform() === 'win32';
    const isMac = os.platform() === 'darwin';

    if (!isWindows && !isMac) {
        console.log('Wake states not supported on this OS.');
        return false;
    }

    return new Promise((resolve) => {
        notifier.notify(
            {
                title: 'Zero Core Setup',
                message: 'Zero Core can keep working on your files while your laptop sleeps — enable Modern Standby / Power Nap for this?',
                actions: ['Yes', 'No, sleep normally'],
                wait: true
            },
            (err, response, metadata) => {
                if (response === 'Yes') {
                    if (isWindows) {
                        enableWindowsWake();
                    } else if (isMac) {
                        enableMacOSPawake();
                    }
                    resolve(true);
                } else {
                    resolve(false);
                }
            }
        );
    });
}

function enableWindowsWake() {
    console.log('Guiding user to enable wake source in Windows...');
    // Instruct user or programmatically configure via powercfg
    // E.g., spawn process for powercfg requests requiring admin
    exec('start ms-settings:powersleep');
    // For a real prod app, you might run an elevated powercfg /deviceenablewake command
}

function enableMacOSPawake() {
    console.log('Guiding user to enable Power Nap on macOS...');
    // Direct user to system settings
    exec('open "x-apple.systempreferences:com.apple.preference.energysaver"');
}
