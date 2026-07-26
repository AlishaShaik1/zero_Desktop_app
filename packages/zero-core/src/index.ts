import { promptConsentAndEnableWake } from './powerHandler';
import { initializeServer } from './server';
import { initializeTray, updateTrayState } from './tray';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { toolRegistry } from '../../mcp-tools/registry';
import { deviceBridge } from './deviceBridge';

// ── Tool imports ──────────────────────────────────────────────
import { searchFilesTool } from '../../mcp-tools/file-tools/src/search_files';
import { readFileTool }    from '../../mcp-tools/file-tools/src/read_file';
import { writeFileTool }   from '../../mcp-tools/file-tools/src/write_file';
import { runTerminalTool } from '../../mcp-tools/terminal-tool/src/run_terminal_command';
import { webSearchTool }   from '../../mcp-tools/web-search-tool/src/web_search';
import { readWebpageTool } from '../../mcp-tools/web-search-tool/src/read_webpage';
import { draftEmailTool }  from '../../mcp-tools/email-tool/src/draft_email';
import { sendEmailTool }   from '../../mcp-tools/email-tool/src/send_email';
import { registerDesktopTool }  from '../../mcp-tools/desktop-tool/src/desktop_mcp_server';
import { registerBrowserTools } from '../../mcp-tools/browser-tool/src/browser_mcp_server';
import { systemControlTool }   from '../../mcp-tools/system-tool/src/system_control';
import { systemInfoTool }      from '../../mcp-tools/system-tool/src/system_info';
import { weatherTool }         from '../../mcp-tools/system-tool/src/weather';
import { setTimerTool }        from '../../mcp-tools/system-tool/src/set_timer';
import { notifyTool }          from '../../mcp-tools/system-tool/src/notify';
import { screenshotTool }      from '../../mcp-tools/system-tool/src/screenshot';

async function registerAllTools() {
    // Always-available tools (no external process needed)
    toolRegistry.register(searchFilesTool);
    toolRegistry.register(readFileTool);
    toolRegistry.register(writeFileTool);
    toolRegistry.register(runTerminalTool);
    toolRegistry.register(webSearchTool);
    toolRegistry.register(readWebpageTool);
    toolRegistry.register(draftEmailTool);
    toolRegistry.register(sendEmailTool);
    toolRegistry.register(systemControlTool);
    toolRegistry.register(systemInfoTool);
    toolRegistry.register(weatherTool);
    toolRegistry.register(setTimerTool);
    toolRegistry.register(notifyTool);
    toolRegistry.register(screenshotTool);
    console.log('[Zero Core] Core tools registered: search_files, read_file, write_file, run_terminal_command, web_search, read_webpage, draft_email, send_email, system_control, system_info, weather, set_timer, notify, screenshot');

    // Optional tools — registered only if their Python worker is reachable
    const desktopOk = await registerDesktopTool(toolRegistry);
    if (desktopOk) {
        console.log('[Zero Core] Desktop automation tool registered ✓');
    } else {
        console.warn('[Zero Core] Desktop worker not running — skipping desktop_task tool. Start it with: python packages/mcp-tools/desktop-tool/python/desktop_worker.py');
    }

    const browserOk = await registerBrowserTools(toolRegistry);
    if (browserOk) {
        console.log('[Zero Core] Browser tools registered ✓');
    } else {
        console.warn('[Zero Core] Browser worker not running — skipping browser tools. Start it with: python packages/mcp-tools/browser-tool/python/browser_worker.py');
    }

    console.log(`[Zero Core] Total tools active: ${toolRegistry.listNames().join(', ')}`);
}

async function main() {
    // Set the working folder to the project root so file tools work out of the box
    const projectRoot = path.resolve(__dirname, '../../..');
    process.env.ZERO_WORKING_FOLDER = projectRoot;
    console.log(`[Zero Core] Working folder: ${projectRoot}`);

    const configPath = path.join(__dirname, '../.zero-core-config.json');
    let token = '';

    if (fs.existsSync(configPath)) {
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        token = config.pairingToken;
        console.log('[Zero Core] Loaded existing pairing token.');
    } else {
        const consented = await promptConsentAndEnableWake();
        token = uuidv4();
        fs.writeFileSync(configPath, JSON.stringify({ pairingToken: token, wakeConsented: consented }));
        console.log(`[Zero Core] First run — new pairing token generated.`);
    }

    console.log(`\n[Zero Core] Pairing token: ${token}\n`);

    // Register all tools BEFORE starting the server so the registry is populated
    await registerAllTools();

    // Start the REST API server
    initializeServer(token);

    // Initialize Device Bridge if configured or env vars present
    const envUrl = process.env.SUPABASE_URL;
    const envKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY;
    const envEmail = process.env.SUPABASE_EMAIL;
    const envPass = process.env.SUPABASE_PASSWORD;

    if (envUrl && envKey) {
        deviceBridge.startBridge({
            supabaseUrl: envUrl,
            supabaseAnonKey: envKey,
            email: envEmail,
            password: envPass
        }).then(res => {
            if (res.success) {
                console.log(`[Zero Core] Device Bridge started via ENV: ${res.message}`);
            } else {
                console.warn(`[Zero Core] Device Bridge ENV start warning: ${res.message}`);
            }
        });
    } else {
        const bridgeConfig = deviceBridge.getConfig();
        if (bridgeConfig && bridgeConfig.supabaseUrl && bridgeConfig.supabaseAnonKey) {
            deviceBridge.startBridge().then(res => {
                if (res.success) {
                    console.log(`[Zero Core] Device Bridge auto-started from config: ${res.message}`);
                } else {
                    console.warn(`[Zero Core] Device Bridge config start warning: ${res.message}`);
                }
            });
        } else {
            console.log('[Zero Core] Device Bridge standby (Configure via /bridge/configure or .zero-device-bridge.json)');
        }
    }

    // Start the system tray icon
    try {
        initializeTray(token);
    } catch (e) {
        console.warn('[Zero Core] Tray could not start (headless mode?) — continuing without tray.');
    }

    // Keep process alive
    setInterval(() => {}, 60_000);
}

main().catch(console.error);
