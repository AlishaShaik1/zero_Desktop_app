import { runTask } from '../../planner-core/src/planner-loop';

/**
 * Native Agent Panel UI Logic
 * This module connects the VSCodium panel to the planner-core SDK.
 */
export class AgentPanel {
    private element: HTMLElement;
    private inputElement: HTMLInputElement;
    private outputElement: HTMLDivElement;
    private statusIndicator: HTMLSpanElement;

    constructor(container: HTMLElement) {
        this.element = document.createElement('div');
        this.element.className = 'zero-agent-panel';
        
        // Output Scratchpad
        this.outputElement = document.createElement('div');
        this.outputElement.className = 'zero-agent-output';
        
        // Status Indicator
        this.statusIndicator = document.createElement('span');
        this.statusIndicator.className = 'zero-status-indicator idle';
        this.statusIndicator.innerText = '✦';

        // Input
        this.inputElement = document.createElement('input');
        this.inputElement.className = 'zero-agent-input';
        this.inputElement.placeholder = 'Ask Zero...';
        this.inputElement.addEventListener('keypress', this.handleInput.bind(this));

        this.element.appendChild(this.outputElement);
        this.element.appendChild(this.statusIndicator);
        this.element.appendChild(this.inputElement);
        container.appendChild(this.element);
    }

    private async handleInput(e: KeyboardEvent) {
        if (e.key === 'Enter' && this.inputElement.value.trim() !== '') {
            const goal = this.inputElement.value;
            this.inputElement.value = '';
            await this.startTask(goal);
        }
    }

    private async startTask(goal: string) {
        this.appendMessage('User', goal);
        this.statusIndicator.className = 'zero-status-indicator active';
        
        // Pseudo connection to planner-core loop (assuming it exists in planner-loop.ts)
        // In real integration, we'd inject this via the IDE command bus.
        try {
            // Callback to update UI during planning loop
            const onUpdate = (state: any) => {
                this.appendMessage('Zero', JSON.stringify(state));
            };
            
            // await PlannerLoop.runTask(goal, onUpdate);
            this.appendMessage('System', 'Task execution triggered.');
        } catch (err: any) {
            this.appendMessage('Error', err.message);
        } finally {
            this.statusIndicator.className = 'zero-status-indicator idle';
        }
    }

    private appendMessage(sender: string, text: string) {
        const msg = document.createElement('div');
        msg.className = `zero-message ${sender.toLowerCase()}`;
        msg.innerText = `[${sender}] ${text}`;
        this.outputElement.appendChild(msg);
        this.outputElement.scrollTop = this.outputElement.scrollHeight;
    }

    public showOnboarding() {
        this.inputElement.style.display = 'none';
        
        const onboardingDiv = document.createElement('div');
        onboardingDiv.className = 'zero-onboarding';
        
        const text = document.createElement('p');
        text.innerText = 'The Zero AI Model is missing or Ollama is not running.';
        
        const downloadBtn = document.createElement('button');
        downloadBtn.className = 'zero-download-btn';
        downloadBtn.innerText = 'Download & Install Ornith-9B Model';
        
        downloadBtn.onclick = () => {
            downloadBtn.innerText = 'Downloading... (See Output)';
            downloadBtn.disabled = true;
            this.triggerNativeDownload();
        };

        onboardingDiv.appendChild(text);
        onboardingDiv.appendChild(downloadBtn);
        this.element.appendChild(onboardingDiv);
    }

    private async triggerNativeDownload() {
        // Send IPC message to Electron main process to spawn download-model.js
        this.appendMessage('System', 'Starting native model download (5.6 GB)...');
        // window.electronAPI.downloadModel(); 
    }
}
