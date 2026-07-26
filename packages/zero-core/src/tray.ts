import SysTray from 'systray2';
import path from 'path';

let systray: any;
let currentState = 'idle'; // 'idle' or 'active'

export function initializeTray(token: string) {
    const iconActive = path.join(__dirname, '../assets/icon-active.png');
    const iconIdle = path.join(__dirname, '../assets/icon-idle.png');

    // In a real scenario, you'd convert png or fallback to an ICO base64 string for Windows
    systray = new SysTray({
        menu: {
            icon: '', // omitted base64 for simplicity, realistically would inject based on OS
            title: 'Zero Core',
            tooltip: 'Zero Core Background Service',
            items: [
                {
                    title: `Status: Idle`,
                    tooltip: 'Current Activity',
                    checked: false,
                    enabled: false
                },
                {
                    title: 'Show Pairing Token',
                    tooltip: 'Token for Android App',
                    checked: false,
                    enabled: true
                },
                {
                    title: 'Quit',
                    tooltip: 'Shut down Zero Core',
                    checked: false,
                    enabled: true
                }
            ]
        },
        debug: false,
        copyDir: true
    });

    systray.onClick(async (action: any) => {
        if (action.item.title === 'Quit') {
            systray.kill();
            process.exit(0);
        } else if (action.item.title === 'Show Pairing Token') {
            console.log(`Pairing Token: ${token}`);
            // Realistically display a modal.
            import('node-notifier').then(notifier => {
                notifier.default.notify({
                    title: 'Zero Core Pairing Token',
                    message: token
                });
            });
        }
    });
}

export function updateTrayState(state: 'idle' | 'active') {
    if (!systray) return;
    currentState = state;
    systray.sendAction({
        type: 'update-item',
        item: {
            title: `Status: ${state.charAt(0).toUpperCase() + state.slice(1)}`,
            tooltip: 'Current Activity',
            checked: false,
            enabled: false
        },
        seq_id: 0 // Targeting the first item in the array
    });
}
