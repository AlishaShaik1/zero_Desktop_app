import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import * as http from 'http';

export class ZeroOrchestrator {
    private desktopWorker: ChildProcess | null = null;
    private browserWorker: ChildProcess | null = null;

    constructor(private appBasePath: string) {}

    public async checkOllama(): Promise<boolean> {
        return new Promise((resolve) => {
            const req = http.request('http://localhost:11434/', { method: 'GET', timeout: 2000 }, (res) => {
                resolve(res.statusCode === 200);
            });
            req.on('error', () => resolve(false));
            req.on('timeout', () => { req.destroy(); resolve(false); });
            req.end();
        });
    }

    public async startWorkers(): Promise<void> {
        const binDir = path.join(this.appBasePath, 'bin');
        
        const desktopExe = path.join(binDir, 'desktop_worker.exe');
        if (fs.existsSync(desktopExe)) {
            console.log('Starting Desktop Worker...');
            this.desktopWorker = spawn(desktopExe, [], { detached: true, stdio: 'ignore' });
            this.desktopWorker.unref();
        } else {
            console.warn(`Could not find ${desktopExe}`);
        }

        const browserExe = path.join(binDir, 'browser_worker.exe');
        if (fs.existsSync(browserExe)) {
            console.log('Starting Browser Worker...');
            this.browserWorker = spawn(browserExe, [], { detached: true, stdio: 'ignore' });
            this.browserWorker.unref();
        } else {
            console.warn(`Could not find ${browserExe}`);
        }
    }

    public stopWorkers(): void {
        if (this.desktopWorker) {
            this.desktopWorker.kill();
        }
        if (this.browserWorker) {
            this.browserWorker.kill();
        }
    }
}
