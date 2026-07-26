export interface AutonomyState {
    mode: 'per_step_approval' | 'autonomous';
    consecutiveSuccessfulNonDestructiveCalls: number;
}

const AUTONOMY_THRESHOLD = 5;

let state: AutonomyState = {
    mode: 'per_step_approval',
    consecutiveSuccessfulNonDestructiveCalls: 0,
};

export function getAutonomyState(): AutonomyState {
    return { ...state };
}

export function setAutonomyMode(mode: AutonomyState['mode']) {
    state = { ...state, mode };
}

export function recordSuccess(onUpgradeOffer?: () => void) {
    state.consecutiveSuccessfulNonDestructiveCalls++;
    if (
        state.mode === 'per_step_approval' &&
        state.consecutiveSuccessfulNonDestructiveCalls >= AUTONOMY_THRESHOLD
    ) {
        if (onUpgradeOffer) {
            onUpgradeOffer(); // Triggers the consent dialog in the UI
        }
    }
}

export function requiresApproval(isDestructive: boolean, autonomy: AutonomyState): boolean {
    if (isDestructive) return true; // NEVER skip, no matter the mode
    return autonomy.mode === 'per_step_approval';
}
