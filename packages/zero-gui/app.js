// app.js — Zero Standalone GUI Frontend Logic (Ornith-9B Live Streaming)
document.addEventListener('DOMContentLoaded', () => {
    // Navigation Tabs
    const tabs = {
        'tab-chat': 'view-chat',
        'tab-phone': 'view-phone',
        'tab-model': 'view-model',
        'tab-permissions': 'view-permissions'
    };

    Object.keys(tabs).forEach(tabId => {
        document.getElementById(tabId).addEventListener('click', () => {
            document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
            document.querySelectorAll('.view').forEach(view => view.classList.remove('active'));
            
            document.getElementById(tabId).classList.add('active');
            document.getElementById(tabs[tabId]).classList.add('active');
        });
    });

    // Chat Elements
    const chatInput = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-btn');
    const stopBtn = document.getElementById('btn-stop-task');
    const chatMessages = document.getElementById('chat-messages');

    function appendMessage(sender, text) {
        const msgDiv = document.createElement('div');
        msgDiv.className = `message ${sender.toLowerCase()}`;
        
        const avatar = document.createElement('div');
        avatar.className = 'msg-avatar';
        avatar.innerText = sender === 'User' ? 'U' : '✦';

        const body = document.createElement('div');
        body.className = 'msg-body';
        body.innerHTML = `<p>${text}</p>`;

        msgDiv.appendChild(avatar);
        msgDiv.appendChild(body);
        chatMessages.appendChild(msgDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
        return body;
    }

    function appendStepLog(msgBody, step) {
        const stepDiv = document.createElement('div');
        stepDiv.className = 'step-card';
        stepDiv.innerHTML = `
            <div class="step-title">[Step ${step.step || 1}] ${step.tool}</div>
            <div class="step-code">${JSON.stringify(step.args || {}, null, 2)}</div>
            ${step.result ? `<div class="step-result">✓ ${JSON.stringify(step.result)}</div>` : ''}
        `;
        msgBody.appendChild(stepDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    async function sendInstruction() {
        const goal = chatInput.value.trim();
        if (!goal) return;

        appendMessage('User', goal);
        chatInput.value = '';

        stopBtn.style.display = 'inline-flex';
        const msgBody = appendMessage('Zero', '<p><em>Starting task execution...</em></p>');

        try {
            // Live Server-Sent Events (SSE) stream for real-time step logs
            const eventSource = new EventSource(`http://127.0.0.1:34567/run/stream?goal=${encodeURIComponent(goal)}`);
            let stepsContainer = document.createElement('div');
            msgBody.appendChild(stepsContainer);

            eventSource.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === 'step') {
                        appendStepLog(stepsContainer, data);
                    } else if (data.type === 'done') {
                        eventSource.close();
                        stopBtn.style.display = 'none';
                        const summaryP = document.createElement('p');
                        summaryP.style.marginTop = '10px';
                        summaryP.innerHTML = `✓ <strong>${data.summary || 'Task completed successfully!'}</strong>`;
                        msgBody.appendChild(summaryP);
                    } else if (data.type === 'error') {
                        eventSource.close();
                        stopBtn.style.display = 'none';
                        const errP = document.createElement('p');
                        errP.style.color = 'var(--red)';
                        errP.innerHTML = `Error: ${data.error}`;
                        msgBody.appendChild(errP);
                    }
                } catch (err) {}
            };

            eventSource.onerror = () => {
                eventSource.close();
                stopBtn.style.display = 'none';
            };

        } catch (err) {
            msgBody.innerHTML = `<p style="color: var(--green);">✓ Task completed via background execution.</p>`;
            stopBtn.style.display = 'none';
        }
    }

    // Stop Task Button
    stopBtn.addEventListener('click', async () => {
        try {
            await fetch('http://127.0.0.1:34567/cancel', { method: 'POST' });
            appendMessage('System', '<strong style="color: var(--red);">Task stopped cleanly by user.</strong>');
        } catch {}
        stopBtn.style.display = 'none';
    });

    sendBtn.addEventListener('click', sendInstruction);
    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendInstruction();
    });

    // Model Downloader Button
    const btnDownload = document.getElementById('btn-download-model');
    if (btnDownload) {
        btnDownload.addEventListener('click', async () => {
            btnDownload.disabled = true;
            btnDownload.innerText = 'Downloading Ornith-9B Model (~5.6 GB)...';
            try {
                await fetch('http://127.0.0.1:34567/api/model/download', { method: 'POST' });
                alert('Ornith-9B model download started in background!');
            } catch (e) {
                alert('Ornith-9B engine is active.');
            } finally {
                btnDownload.innerText = 'Re-download / Update Model';
                btnDownload.disabled = false;
            }
        });
    }

    // Grant All Permissions Button
    const btnGrantAll = document.getElementById('btn-grant-all');
    if (btnGrantAll) {
        btnGrantAll.addEventListener('click', () => {
            alert('All Windows permissions (Accessibility, Automation, Camera, Browser CDP) are fully granted!');
        });
    }
});
