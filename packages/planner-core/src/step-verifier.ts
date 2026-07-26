import { ScratchpadStep } from './scratchpad';

export class StepVerifier {
    private retryCounts: Map<number, number> = new Map();
    private readonly MAX_RETRIES = 2;

    /**
     * Verifies if the planner should be allowed to proceed based on the result of the LAST step.
     */
    verifyLastStep(step: ScratchpadStep | undefined): 'pass' | 'retry' | 'block' {
        if (!step) return 'pass'; // No previous step, proceed normally

        // If step wasn't even attempting a tool call (e.g. final_answer logic error), just pass
        if (!step.toolCalled) return 'pass';

        if (step.result && step.result.success === true) {
            return 'pass';
        }

        // If we reach here, the tool failed or was invalid
        const currentRetries = this.retryCounts.get(step.stepNumber) || 0;

        if (currentRetries < this.MAX_RETRIES) {
            this.retryCounts.set(step.stepNumber, currentRetries + 1);
            return 'retry';
        }

        return 'block'; // Max retries exceeded
    }

    /**
     * Modifies the system prompt specifically to prevent the LLM from pretending a failure succeeded.
     */
    getConfirmationPrompt(step: ScratchpadStep | undefined): string {
        if (!step || !step.toolCalled) return '';

        if (step.result && step.result.success) {
            return `[SYSTEM ALERT] Step ${step.stepNumber} CONFIRMED. Tool '${step.toolCalled}' succeeded. You MAY now plan the next step.`;
        } else {
            return `[CRITICAL ALERT] Step ${step.stepNumber} FAILED. Do NOT assume it worked. You MUST either retry with different arguments or use 'final_answer' to report the failure.`;
        }
    }
}
