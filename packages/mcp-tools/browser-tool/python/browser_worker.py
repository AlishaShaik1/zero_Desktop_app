"""
DOM Browser Engine — uses installed Chrome via Playwright.

Architecture:
- Uses a single persistent asyncio event loop in a background thread
- Controls the user's INSTALLED Chrome (channel='chrome') — no extra downloads
- Extracts a TEXT SNAPSHOT of the page: visible text + numbered interactive elements
- Model reads snapshot, picks element IDs, calls /action to interact
- Also exposes /youtube-play for direct YouTube video playback

Port: 8765
"""

import asyncio
import json
import logging
import os
import re
import threading
import urllib.parse
from flask import Flask, request, jsonify
from playwright.async_api import async_playwright, Page, Browser

app = Flask(__name__)
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ── Persistent event loop in a background thread ───────────────────────────────
_loop: asyncio.AbstractEventLoop = None
_browser: Browser = None
_page: Page = None
_playwright_ctx = None
_browser_ready = False

def _start_loop(loop: asyncio.AbstractEventLoop):
    asyncio.set_event_loop(loop)
    loop.run_forever()

def _run(coro, timeout=30):
    """Submit a coroutine to the persistent loop and block until done."""
    if _loop is None:
        raise RuntimeError("Event loop not initialised")
    future = asyncio.run_coroutine_threadsafe(coro, _loop)
    return future.result(timeout=timeout)


EDGE_EXE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if not os.path.exists(EDGE_EXE):
    EDGE_EXE = r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"
CHROME_EXE  = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
CDP_PORT    = 9223

# Real user-data dirs (with all personal logins)
REAL_EDGE_DATA   = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Edge\User Data")
REAL_CHROME_DATA = os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\User Data")

# Extra globals — context is tracked separately so we never open a second window
_context = None   # BrowserContext (persistent or CDP-derived)
_is_cdp  = False  # True if connected via CDP

# ── Task cancellation flag ────────────────────────────────────────────────────
_task_cancelled = False

async def _cdp_connect_with_retry(playwright_ctx, port: int, retries: int = 5, delay: float = 2.0):
    """Try to connect via CDP, retrying if the browser isn't ready yet."""
    last_exc = None
    for attempt in range(retries):
        try:
            browser = await playwright_ctx.chromium.connect_over_cdp(
                f'http://localhost:{port}', timeout=8000
            )
            return browser
        except Exception as e:
            last_exc = e
            if attempt < retries - 1:
                logger.info(f"[BrowserWorker] CDP attempt {attempt+1}/{retries} failed, retrying in {delay}s...")
                await asyncio.sleep(delay)
    raise last_exc

import ctypes
import ctypes.wintypes
import subprocess
import time

def _force_browser_to_front():
    """Use Win32 API to forcibly bring the Edge/Chrome window to the foreground."""
    try:
        user32 = ctypes.windll.user32
        EnumWindows = user32.EnumWindows
        GetWindowText = user32.GetWindowTextW
        IsWindowVisible = user32.IsWindowVisible
        SetForegroundWindow = user32.SetForegroundWindow
        ShowWindow = user32.ShowWindow
        SW_RESTORE = 9

        found_hwnd = []

        def enum_callback(hwnd, lparam):
            if not IsWindowVisible(hwnd):
                return True
            buf = ctypes.create_unicode_buffer(512)
            GetWindowText(hwnd, buf, 512)
            title = buf.value.lower()
            if "edge" in title or "chrome" in title or "leetcode" in title or "youtube" in title:
                found_hwnd.append(hwnd)
            return True

        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)
        EnumWindows(WNDENUMPROC(enum_callback), 0)

        if found_hwnd:
            hwnd = found_hwnd[0]
            ShowWindow(hwnd, SW_RESTORE)
            SetForegroundWindow(hwnd)
            logger.info(f"[BrowserWorker] Win32: Forced window to foreground (hwnd={hwnd})")
    except Exception as e:
        logger.warning(f"[BrowserWorker] Win32 focus failed: {e}")


def _kill_and_relaunch_edge():
    """Kill all Edge/Chrome processes, then relaunch Edge with CDP port so we can connect."""
    logger.info("[BrowserWorker] Killing zombie browser processes...")
    subprocess.run(["taskkill", "/F", "/IM", "msedge.exe"], capture_output=True)
    subprocess.run(["taskkill", "/F", "/IM", "chrome.exe"], capture_output=True)
    time.sleep(2)

    edge_exe = EDGE_EXE
    if not os.path.exists(edge_exe):
        edge_exe = r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"

    if os.path.exists(edge_exe):
        logger.info(f"[BrowserWorker] Relaunching Edge with CDP port {CDP_PORT}...")
        args = [
            edge_exe,
            f"--remote-debugging-port={CDP_PORT}",
            f"--user-data-dir={REAL_EDGE_DATA}",
            "--profile-directory=Default",
            "--no-first-run",
            "--no-default-browser-check",
            "--start-maximized",
            "--new-window",
            "about:blank",
        ]
        subprocess.Popen(args)
        time.sleep(3)
        return True
    return False


async def _ensure_browser():
    global _browser, _page, _context, _playwright_ctx, _browser_ready, _is_cdp

    # ── Fast path: page is alive ──────────────────────────────────────────────
    if _page is not None and not _page.is_closed():
        try:
            await _page.bring_to_front()
        except Exception:
            pass
        _force_browser_to_front()
        return _page

    if _playwright_ctx is None:
        _playwright_ctx = await async_playwright().start()

    # ── Reuse context if it exists ────────────────────────────────────────────
    if _context is not None:
        try:
            _page = _context.pages[0] if _context.pages else await _context.new_page()
            await _page.bring_to_front()
            _force_browser_to_front()
            return _page
        except Exception:
            _context = None  # context died — fall through to full relaunch

    # ── Strategy 1: CDP — connect to browser with debug port ─────────────────
    # The browser must already be running with --remote-debugging-port=9223.
    # start-zero.ps1 launches Edge this way. If it's not running, we self-heal below.
    try:
        browser = await _cdp_connect_with_retry(_playwright_ctx, CDP_PORT, retries=3, delay=1.5)
        _browser = browser
        # Get the first real context (the visible window's context)
        contexts = browser.contexts
        if not contexts:
            raise RuntimeError("CDP: no browser contexts found")
        _context = contexts[0]
        _page = _context.pages[0] if _context.pages else await _context.new_page()
        _browser_ready = True
        _is_cdp = True
        logger.info("[BrowserWorker] Connected via CDP — visible window linked")
        await _page.bring_to_front()
        _force_browser_to_front()
        return _page
    except Exception as e:
        logger.warning(f"[BrowserWorker] CDP connect failed: {e}")

    # ── Strategy 2: Self-heal — kill zombie browsers, relaunch Edge with CDP ──
    # This handles the case where the user had Chrome/Edge open without the debug port.
    logger.info("[BrowserWorker] Attempting self-heal: kill browsers and relaunch Edge with CDP...")
    launched = await asyncio.get_event_loop().run_in_executor(None, _kill_and_relaunch_edge)
    if launched:
        try:
            browser = await _cdp_connect_with_retry(_playwright_ctx, CDP_PORT, retries=5, delay=2.0)
            _browser = browser
            contexts = browser.contexts
            if not contexts:
                raise RuntimeError("CDP self-heal: no contexts found after relaunch")
            _context = contexts[0]
            _page = _context.pages[0] if _context.pages else await _context.new_page()
            _browser_ready = True
            _is_cdp = True
            logger.info("[BrowserWorker] Self-heal success — Edge relaunched and CDP connected")
            await _page.bring_to_front()
            _force_browser_to_front()
            return _page
        except Exception as e2:
            logger.warning(f"[BrowserWorker] Self-heal CDP connect failed: {e2}")

    raise RuntimeError(
        "[BrowserWorker] Could not connect to any browser. "
        "Please close all Edge/Chrome windows and run start-zero.ps1 again."
    )


async def _close_browser():
    """Close browser completely (called only on /close endpoint)."""
    global _browser, _page, _context, _playwright_ctx, _browser_ready, _is_cdp
    try:
        if _page and not _page.is_closed():
            await _page.close()
        if _context and not _is_cdp:   # don't close CDP browser — user opened it
            await _context.close()
        if _browser and not _is_cdp:
            await _browser.close()
        if _playwright_ctx:
            await _playwright_ctx.stop()
    except Exception:
        pass
    _browser = _page = _context = _playwright_ctx = None
    _browser_ready = _is_cdp = False



# ── DOM Snapshot ───────────────────────────────────────────────────────────────


SNAPSHOT_SCRIPT = """
(function() {
    let counter = 0;
    const interactive = [];
    document.querySelectorAll('a, button, input, select, textarea, [role="button"], [role="link"], [role="tab"]').forEach(el => {
        const visible = el.offsetParent !== null || el.getBoundingClientRect().width > 0;
        if (!visible) return;
        const tag = el.tagName.toLowerCase();
        const text = (el.innerText || el.value || el.placeholder || el.getAttribute('aria-label') || '').trim().substring(0, 120);
        const href = el.getAttribute('href') || '';
        if (!text && !href) return;
        counter++;
        el.setAttribute('data-zero-id', counter);
        interactive.push({ id: counter, tag, text, href });
    });
    // Extract main text content from body or main section
    const mainEl = document.querySelector('main, [role="main"], article, #qd-content, .content-container') || document.body;
    const bodyText = (mainEl ? mainEl.innerText : document.body.innerText)
        .split('\\n')
        .map(l => l.trim())
        .filter(l => l.length > 1)
        .slice(0, 250)
        .join('\\n')
        .substring(0, 6000);
    return JSON.stringify({
        url: window.location.href,
        title: document.title,
        body_text: bodyText,
        interactive: interactive.slice(0, 100)
    });
})()
"""

async def _get_snapshot(page: Page) -> dict:
    try:
        result = await page.evaluate(SNAPSHOT_SCRIPT)
        return json.loads(result)
    except Exception as e:
        return {"error": str(e), "url": page.url}

# ── Action executor ────────────────────────────────────────────────────────────

async def _execute_action(page: Page, action: dict) -> dict:
    a = action.get("action", "")
    try:
        if a == "navigate":
            url = action["url"]
            if not url.startswith("http"):
                url = "https://" + url
            try:
                await page.bring_to_front()
            except Exception:
                pass
            await page.goto(url, wait_until="domcontentloaded", timeout=20000)
            await page.wait_for_timeout(2000)
            return {"success": True, "result": f"Navigated to {page.url}"}

        elif a == "click":
            target_id = action.get("target")
            element = await page.query_selector(f'[data-zero-id="{target_id}"]')
            if not element:
                return {"success": False, "error": f"Element {target_id} not found. Refresh snapshot."}
            await element.scroll_into_view_if_needed()
            await element.click()
            await page.wait_for_timeout(1500)
            return {"success": True, "result": f"Clicked element {target_id}"}

        elif a == "type":
            target_id = action.get("target")
            text = action.get("text", "")
            element = await page.query_selector(f'[data-zero-id="{target_id}"]')
            if not element:
                return {"success": False, "error": f"Element {target_id} not found."}
            await element.click()
            await element.fill(text)
            return {"success": True, "result": f"Typed '{text}'"}

        elif a == "type_code":
            # Generic code editor fill — works with Monaco, CodeMirror, Ace on ANY site
            code = action.get("text", "")
            language = action.get("language", "")  # optional hint: python3, cpp, java, javascript, etc.

            # ── Auto-detect language from code if not specified ───────────────
            if not language:
                code_lower = code.strip().lower()
                if code_lower.startswith("def ") or code_lower.startswith("class solution:") or "self," in code_lower:
                    language = "python3"
                elif "public class" in code_lower or "public static void main" in code_lower:
                    language = "java"
                elif "#include" in code_lower or "int main()" in code_lower or "->" in code and "::" in code:
                    language = "cpp"
                elif "function " in code_lower or "const " in code_lower or "let " in code_lower:
                    language = "javascript"

            # ── Switch LeetCode language if needed ────────────────────────────
            if language and "leetcode.com" in page.url:
                try:
                    KNOWN_LANGS = ["C++", "Java", "Python", "Python3", "C", "C#", "JavaScript",
                                   "TypeScript", "PHP", "Swift", "Kotlin", "Dart", "Go", "Ruby",
                                   "Scala", "Rust", "Racket", "Erlang", "Elixir", "Pandas", "MySQL",
                                   "MS SQL Server", "Oracle"]
                    lang_map = {
                        "python3": "Python3", "python": "Python3", "py": "Python3",
                        "cpp": "C++", "c++": "C++", "c_plus_plus": "C++",
                        "java": "Java",
                        "javascript": "JavaScript", "js": "JavaScript",
                        "typescript": "TypeScript", "ts": "TypeScript",
                        "go": "Go", "golang": "Go",
                        "rust": "Rust", "c": "C", "c#": "C#", "csharp": "C#",
                    }
                    desired = lang_map.get(language.lower(), language)

                    # Read current language via visible button text
                    current_lang = await page.evaluate("""(knownLangs) => {
                        const allBtns = [...document.querySelectorAll('button, [role="button"], [role="combobox"]')];
                        const found = allBtns.find(b => knownLangs.includes(b.textContent.trim()));
                        return found ? found.textContent.trim() : '';
                    }""", KNOWN_LANGS)

                    if desired and current_lang.lower() != desired.lower():
                        logger.info(f"[BrowserWorker] Switching LeetCode language: '{current_lang}' → '{desired}'")

                        # Click the language selector button
                        clicked = await page.evaluate("""(knownLangs) => {
                            const allBtns = [...document.querySelectorAll('button, [role="button"], [role="combobox"]')];
                            const btn = allBtns.find(b => knownLangs.includes(b.textContent.trim()));
                            if (btn) { btn.click(); return true; }
                            return false;
                        }""", KNOWN_LANGS)

                        if clicked:
                            await page.wait_for_timeout(800)
                            # Now find and click the target language in the dropdown
                            chosen = await page.evaluate("""(desired) => {
                                const opts = [...document.querySelectorAll('[role="option"], [role="menuitem"], li, .ant-select-item')];
                                const opt = opts.find(o => o.textContent.trim() === desired || o.textContent.trim().toLowerCase() === desired.toLowerCase());
                                if (opt) { opt.click(); return true; }
                                // Fallback: find any visible element with exact language text
                                const all = [...document.querySelectorAll('*')];
                                const match = all.find(el =>
                                    el.children.length === 0 &&
                                    el.textContent.trim() === desired &&
                                    el.offsetParent !== null
                                );
                                if (match) { match.click(); return true; }
                                return false;
                            }""", desired)

                            if chosen:
                                await page.wait_for_timeout(1000)
                                logger.info(f"[BrowserWorker] Language switched to '{desired}' ✓")
                            else:
                                logger.warning(f"[BrowserWorker] Could not find '{desired}' in dropdown")
                        else:
                            logger.warning(f"[BrowserWorker] Language button not found on page")
                    else:
                        logger.info(f"[BrowserWorker] LeetCode already on correct language: '{current_lang}'")
                except Exception as e:
                    logger.warning(f"[BrowserWorker] Language switch failed (continuing): {e}")


            # ── Insert code into editor ───────────────────────────────────────
            # Try Monaco Model API first
            set_ok = await page.evaluate("""(code) => {
                try {
                    if (window.monaco && window.monaco.editor) {
                        const models = window.monaco.editor.getModels();
                        if (models && models.length > 0) {
                            models[0].setValue(code);
                            return true;
                        }
                    }
                } catch(e) {}
                return false;
            }""", code)
            if not set_ok:
                # Try CodeMirror
                set_ok = await page.evaluate("""(code) => {
                    try {
                        const el = document.querySelector('.CodeMirror');
                        if (el && el.CodeMirror) { el.CodeMirror.setValue(code); return true; }
                    } catch(e) {}
                    return false;
                }""", code)
            if not set_ok:
                # Fallback: click editor area, select all, type
                editor = await page.query_selector('.monaco-editor, .CodeMirror, .ace_editor, textarea.inputarea, [contenteditable="true"]')
                if editor:
                    await editor.click()
                else:
                    await page.mouse.click(650, 350)
                await page.keyboard.press('Control+A')
                await page.keyboard.press('Backspace')

                await page.wait_for_timeout(200)
                await page.keyboard.insert_text(code)
            await page.wait_for_timeout(500)
            return {"success": True, "result": f"Inserted code ({len(code)} chars)"}

        elif a == "press":
            await page.keyboard.press(action.get("key", "Enter"))
            await page.wait_for_timeout(500)
            return {"success": True, "result": f"Pressed {action.get('key')}"}

        elif a == "scroll":
            direction = action.get("direction", "down")
            await page.evaluate(f"window.scrollBy(0, {'500' if direction == 'down' else '-500'})")
            return {"success": True, "result": f"Scrolled {direction}"}

        elif a == "extract":
            return {"success": True, "result": await _get_snapshot(page)}

        elif a == "search":
            query = action.get("query", "")
            url = f"https://www.google.com/search?q={urllib.parse.quote(query)}"
            await page.goto(url, wait_until="domcontentloaded", timeout=15000)
            await page.wait_for_timeout(2000)
            return {"success": True, "result": f"Searched for: {query}"}

        elif a == "go_back":
            await page.go_back(wait_until="domcontentloaded", timeout=10000)
            await page.wait_for_timeout(1500)
            return {"success": True, "result": "Went back"}

        elif a == "go_forward":
            await page.go_forward(wait_until="domcontentloaded", timeout=10000)
            await page.wait_for_timeout(1500)
            return {"success": True, "result": "Went forward"}

        elif a == "wait":
            ms = int(action.get("ms", 3000))
            ms = min(ms, 10000)  # cap at 10s
            await page.wait_for_timeout(ms)
            return {"success": True, "result": f"Waited {ms}ms"}

        elif a == "get_text":
            # Get full readable text of the current page (up to 8000 chars)
            text = await page.evaluate("""() => {
                const mainEl = document.querySelector('main, [role="main"], article, #content, .content') || document.body;
                return mainEl.innerText.substring(0, 8000);
            }""")
            return {"success": True, "result": text}

        elif a == "select_option":
            target_id = action.get("target")
            value = action.get("text", "")
            element = await page.query_selector(f'[data-zero-id="{target_id}"]')
            if not element:
                return {"success": False, "error": f"Element {target_id} not found."}
            await element.select_option(label=value)
            return {"success": True, "result": f"Selected '{value}'"}

        else:
            return {"success": False, "error": f"Unknown action: {a}"}

    except Exception as e:
        return {"success": False, "error": str(e)}

# ── YouTube play (fully autonomous) ───────────────────────────────────────────

async def _youtube_play_async(query: str) -> dict:
    """Navigate to YouTube search results, click the first real video, then skip any ads."""
    page = await _ensure_browser()
    encoded = urllib.parse.quote(query)
    url = f"https://www.youtube.com/results?search_query={encoded}"

    await page.goto(url, wait_until="domcontentloaded", timeout=20000)
    try:
        await page.bring_to_front()
    except Exception:
        pass
    await page.wait_for_timeout(3000)  # Let YouTube JS render results

    # Find first video result link (a#video-title has the real video links)
    video_links = await page.query_selector_all('a#video-title')
    if not video_links:
        # Fallback: any link containing /watch?v=
        video_links = await page.query_selector_all('a[href*="/watch?v="]')

    if not video_links:
        return {"success": False, "error": "No video links found on YouTube results page"}

    first = video_links[0]
    title = await first.get_attribute('title') or await first.inner_text() or query
    await first.scroll_into_view_if_needed()
    await first.click()
    logger.info(f"[BrowserWorker] Playing: {title.strip()}")
    await page.wait_for_timeout(3000)  # Let the video page load

    # ── Ad-skip loop ────────────────────────────────────────────────────────
    # YouTube skip button selectors (they change sometimes, try all)
    SKIP_SELECTORS = [
        '.ytp-skip-ad-button',
        'button.ytp-skip-ad-button',
        '.ytp-skip-ad-button__text',
        '[class*="skip-ad"]',
        'button[class*="skip"]',
    ]
    skipped = 0
    logger.info("[BrowserWorker] Watching for ads to skip (up to 90s)...")
    for _ in range(90):  # check every second for up to 90 seconds
        await page.wait_for_timeout(1000)
        for sel in SKIP_SELECTORS:
            try:
                btn = await page.query_selector(sel)
                if btn:
                    visible = await btn.is_visible()
                    if visible:
                        await btn.click()
                        skipped += 1
                        logger.info(f"[BrowserWorker] Ad skipped! (#{skipped})")
                        await page.wait_for_timeout(500)
                        break
            except Exception:
                pass

    return {
        "success": True,
        "method": "dom_click",
        "video_title": title.strip(),
        "query": query,
        "ads_skipped": skipped
    }

# ── LeetCode Submit Async ──────────────────────────────────────────────────────

async def _leetcode_submit_async(url: str, code: str) -> dict:
    page = await _ensure_browser()
    if not url.startswith("http"):
        url = "https://" + url

    logger.info(f"[BrowserWorker] Navigating to LeetCode problem: {url}")
    await page.goto(url, wait_until="domcontentloaded", timeout=30000)
    await page.wait_for_timeout(3500)

    # Click Monaco Editor area
    editor = await page.query_selector('.monaco-editor, textarea.inputarea, [data-track-load="code_editor"]')
    if editor:
        await editor.click()
    else:
        await page.mouse.click(650, 350)

    await page.wait_for_timeout(500)

    # Try setting code via Monaco Model API if available
    set_via_monaco = await page.evaluate("""(solutionCode) => {
        try {
            if (window.monaco && window.monaco.editor) {
                const models = window.monaco.editor.getModels();
                if (models && models.length > 0) {
                    models[0].setValue(solutionCode);
                    return true;
                }
            }
        } catch(e) {}
        return false;
    }""", code)

    if not set_via_monaco:
        # Select all and replace via keyboard
        await page.keyboard.press('Control+A')
        await page.keyboard.press('Backspace')
        await page.wait_for_timeout(300)
        await page.keyboard.insert_text(code)

    await page.wait_for_timeout(1000)

    # Find and Click Submit
    submit_btn = await page.query_selector('button[data-e2e-locator="console-submit-button"], button:has-text("Submit"), [data-cypress="SubmitCode"]')
    if submit_btn:
        await submit_btn.click()
        logger.info("[BrowserWorker] Clicked Submit button")
    else:
        await page.keyboard.press('Control+Enter')
        logger.info("[BrowserWorker] Pressed Ctrl+Enter to submit")

    # Wait up to 15s for result
    result_status = "Submitted code to LeetCode."
    for _ in range(15):
        await page.wait_for_timeout(1000)
        res_el = await page.query_selector('[data-e2e-locator="submission-result"], .success__3535, div:has-text("Accepted"), div:has-text("Wrong Answer"), div:has-text("Runtime Error")')
        if res_el:
            txt = await res_el.inner_text()
            if txt and any(k in txt for k in ["Accepted", "Wrong Answer", "Runtime Error", "Compile Error", "Time Limit"]):
                result_status = txt.strip()
                break

    return {
        "success": True,
        "status": result_status,
        "url": page.url
    }

# ── Flask Routes ───────────────────────────────────────────────────────────────

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "browser_ready": _browser_ready, "engine": "playwright-chrome"})

@app.route("/navigate", methods=["POST"])
def navigate():
    data = request.json or {}
    url = data.get("url")
    if not url:
        return jsonify({"success": False, "error": "Missing url"}), 400
    try:
        page = _run(_ensure_browser())

        # ── Handle direct file downloads (.exe, .msi, .zip, etc.) ──────────────
        DOWNLOAD_EXTS = ('.exe', '.msi', '.zip', '.dmg', '.pkg', '.deb', '.apk', '.rar', '.7z', '.tar', '.gz')
        if any(url.lower().split('?')[0].endswith(ext) for ext in DOWNLOAD_EXTS):
            try:
                import urllib.request
                downloads_dir = os.path.join(os.path.expanduser("~"), "Downloads")
                fname = url.split('/')[-1].split('?')[0] or "download"
                save_path = os.path.join(downloads_dir, fname)
                logger.info(f"[BrowserWorker] Downloading {url} → {save_path}")

                req = urllib.request.Request(url, headers={
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
                })
                with urllib.request.urlopen(req, timeout=120) as resp, open(save_path, 'wb') as f:
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        f.write(chunk)

                size_mb = round(os.path.getsize(save_path) / (1024*1024), 1)
                return jsonify({"success": True, "result": f"Downloaded {fname} ({size_mb} MB) → {save_path}"})
            except Exception as e:
                return jsonify({"success": False, "error": f"Download failed: {e}"}), 500

        # ── Normal navigation ───────────────────────────────────────────────────
        result = _run(_execute_action(page, {"action": "navigate", "url": url}))
        if result["success"]:
            result["snapshot"] = _run(_get_snapshot(page))
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/action", methods=["POST"])
def action():
    data = request.json or {}
    if not data.get("action"):
        return jsonify({"success": False, "error": "Missing action"}), 400
    try:
        page = _run(_ensure_browser())
        result = _run(_execute_action(page, data))
        if result["success"] and data.get("action") not in ["extract"]:
            try:
                result["snapshot"] = _run(_get_snapshot(page))
            except Exception:
                pass
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/snapshot", methods=["POST"])
def snapshot():
    try:
        page = _run(_ensure_browser())
        result = _run(_get_snapshot(page))
        return jsonify({"success": True, "snapshot": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/youtube-play", methods=["POST"])
def youtube_play():
    data = request.json or {}
    query = data.get("query", "")
    if not query:
        return jsonify({"success": False, "error": "Missing query"}), 400
    try:
        result = _run(_youtube_play_async(query), timeout=45)
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/leetcode-submit", methods=["POST"])
def leetcode_submit():
    data = request.json or {}
    url = data.get("url", "https://leetcode.com/problems/two-sum/")
    code = data.get("code", "")
    if not code:
        return jsonify({"success": False, "error": "Missing code"}), 400
    try:
        result = _run(_leetcode_submit_async(url, code), timeout=60)
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/close", methods=["POST"])
def close():
    try:
        _run(_close_browser())
    except Exception:
        pass
    return jsonify({"success": True})

# ── Startup ────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    # Start persistent event loop in background thread
    _loop = asyncio.new_event_loop()
    t = threading.Thread(target=_start_loop, args=(_loop,), daemon=True)
    t.start()
    logger.info("[BrowserWorker] Async event loop started")

    # Launch Chrome in background so Flask /health is immediately available
    def _init_browser():
        try:
            _run(_ensure_browser())
            logger.info("[BrowserWorker] Chrome ready ✓")
        except Exception as e:
            logger.error(f"[BrowserWorker] Chrome launch failed: {e}")

    threading.Thread(target=_init_browser, daemon=True).start()

    logger.info("[BrowserWorker] Starting Flask on port 8765...")
    app.run(port=8765, host="0.0.0.0", threaded=True)
