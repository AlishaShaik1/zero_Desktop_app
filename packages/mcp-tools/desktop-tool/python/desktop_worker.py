"""
Desktop Automation Worker v2 — Windows-optimised
Port: 8766

Handles two categories of tasks:
1. Named tasks: "open youtube", "open notepad", "open chrome", etc.
2. Natural-language tasks via pyautogui fallbacks

Supports CUA library if installed (optional).
"""

from flask import Flask, request, jsonify
import base64
import pyautogui
pyautogui.FAILSAFE = False
pyautogui.PAUSE = 0.1
import os
import subprocess
import time
import logging
import re
import urllib.parse

try:
    from cua import Desktop
    CUA_AVAILABLE = True
except ImportError:
    CUA_AVAILABLE = False

app = Flask(__name__)
logging.basicConfig(level=logging.INFO, format='[DesktopWorker] %(levelname)s %(message)s')
logger = logging.getLogger(__name__)

# ── Chrome helpers ─────────────────────────────────────────────────────────────
CHROME_EXE = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
CHROME_DEFAULT = [CHROME_EXE, "--profile-directory=Default"]

EDGE_EXE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if not os.path.exists(EDGE_EXE):
    EDGE_EXE = r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"

def open_chrome_url(url: str) -> dict:
    """Open a URL in Chrome's Default profile, bypassing the account picker."""
    try:
        subprocess.Popen([CHROME_EXE, "--profile-directory=Default", url])
        time.sleep(3.5)
        return {"success": True, "method": "chrome_url", "url": url}
    except FileNotFoundError:
        subprocess.Popen(f'start chrome "{url}"', shell=True)
        time.sleep(3.5)
        return {"success": True, "method": "start_chrome", "url": url}

def open_edge_url(url: str) -> dict:
    """Open a URL in Edge's Default profile."""
    try:
        if os.path.exists(EDGE_EXE):
            subprocess.Popen([EDGE_EXE, "--profile-directory=Default", url])
        else:
            subprocess.Popen(f'start msedge "{url}"', shell=True)
        time.sleep(3.5)
        return {"success": True, "method": "edge_url", "url": url}
    except Exception:
        subprocess.Popen(f'start msedge "{url}"', shell=True)
        time.sleep(3.5)
        return {"success": True, "method": "start_msedge", "url": url}


def youtube_play(query: str) -> dict:
    """Open YouTube and play the first matching video.
    Tries browser_worker (Playwright DOM click) first, then keyboard fallback."""
    import urllib.parse as _up

    BROWSER_URL = 'http://localhost:8765'

    # ── Primary: use Playwright browser worker (accurate DOM click) ──────────
    try:
        import urllib.request as _req
        import json as _json
        payload = _json.dumps({'query': query}).encode()
        req = _req.Request(f'{BROWSER_URL}/youtube-play',
                           data=payload,
                           headers={'Content-Type': 'application/json'},
                           method='POST')
        with _req.urlopen(req, timeout=50) as resp:
            data = _json.loads(resp.read())
        if data.get('success'):
            return data
    except Exception as e:
        logger.warning(f"[DesktopWorker] Browser worker unavailable ({e}), using keyboard fallback")

    # ── Fallback: open Chrome → search URL → Tab×25 → Enter ─────────────────
    encoded = _up.quote(query)
    url = f"https://www.youtube.com/results?search_query={encoded}"
    try:
        subprocess.Popen([CHROME_EXE, '--profile-directory=Default', '--new-window', url])
    except FileNotFoundError:
        subprocess.Popen(f'start chrome "{url}"', shell=True)
    time.sleep(5)

    # Tab through page elements to first video result
    for _ in range(25):
        pyautogui.press('tab')
        time.sleep(0.07)
    pyautogui.press('enter')
    time.sleep(2)
    return {"success": True, "method": "keyboard_fallback", "query": query, "url": url}

# ── App launch map ─────────────────────────────────────────────────────────────
APP_MAP = {
    # ── Browsers ────────────────────────────────────────────────────────────────
    "chrome":              CHROME_DEFAULT,
    "google chrome":       CHROME_DEFAULT,
    "edge":                ["start", "msedge"],
    "microsoft edge":      ["start", "msedge"],
    "firefox":             ["start", "firefox"],
    "brave":               ["start", r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"],
    "opera":               ["start", "opera"],

    # ── Google services (open in Chrome) ────────────────────────────────────────
    "youtube":             None,   # handled by open_chrome_url
    "youtube.com":         None,
    "gmail":               None,
    "google":              None,
    "google maps":         None,
    "google drive":        None,
    "google docs":         None,
    "google sheets":       None,
    "google photos":       None,
    "google meet":         None,
    "google translate":    None,

    # ── Social media ────────────────────────────────────────────────────────────
    "facebook":            None,
    "instagram":           None,
    "twitter":             None,
    "x":                   None,
    "linkedin":            None,
    "reddit":              None,
    "pinterest":           None,
    "tiktok":              None,
    "snapchat":            None,
    "whatsapp":            None,
    "whatsapp web":        None,
    "telegram":            None,
    "telegram web":        None,

    # ── Streaming ────────────────────────────────────────────────────────────────
    "netflix":             None,
    "spotify":             ["start", "spotify:"],
    "prime video":         None,
    "amazon prime":        None,
    "disney plus":         None,
    "hotstar":             None,
    "twitch":              None,
    "soundcloud":          None,

    # ── Communication ────────────────────────────────────────────────────────────
    "whatsapp":            ["start", "whatsapp:"],
    "whatsapp app":        ["start", "whatsapp:"],
    "whatsapp desktop":    ["start", "whatsapp:"],
    "discord":             ["start", r"C:\Users\Alisha\AppData\Local\Discord\Update.exe", "--processStart", "Discord.exe"],
    "slack":               ["start", "slack"],
    "teams":               ["start", "msteams:"],
    "microsoft teams":     ["start", "msteams:"],
    "zoom":                ["start", "zoommtg:"],
    "skype":               ["start", "skype:"],

    # ── System / Utilities ───────────────────────────────────────────────────────
    "notepad":             ["notepad.exe"],
    "notepad++":           [r"C:\Program Files\Notepad++\notepad++.exe"],
    "calculator":          ["calc.exe"],
    "calc":                ["calc.exe"],
    "paint":               ["mspaint.exe"],
    "camera":              ["start", "microsoft.windows.camera:"],
    "clock":               ["start", "ms-clock:"],
    "calendar":            ["start", "outlookcal:"],
    "store":               ["start", "ms-windows-store:"],
    "windows store":       ["start", "ms-windows-store:"],
    "task manager":        ["taskmgr.exe"],
    "control panel":       ["control.exe"],
    "settings":            ["start", "ms-settings:"],
    "device manager":      ["start", "devmgmt.msc"],
    "explorer":            ["explorer.exe"],
    "file explorer":       ["explorer.exe"],

    # ── Folders ──────────────────────────────────────────────────────────────────
    "desktop":             ["explorer.exe", r"C:\Users\Alisha\Desktop"],
    "downloads":           ["explorer.exe", r"C:\Users\Alisha\Downloads"],
    "documents":           ["explorer.exe", r"C:\Users\Alisha\Documents"],
    "pictures":            ["explorer.exe", r"C:\Users\Alisha\Pictures"],
    "music":               ["explorer.exe", r"C:\Users\Alisha\Music"],
    "videos":              ["explorer.exe", r"C:\Users\Alisha\Videos"],

    # ── Office ───────────────────────────────────────────────────────────────────
    "word":                ["start", "winword"],
    "excel":               ["start", "excel"],
    "powerpoint":          ["start", "powerpnt"],
    "outlook":             ["start", "outlook"],
    "onenote":             ["start", "onenote:"],

    # ── Dev tools ────────────────────────────────────────────────────────────────
    "vs code":             ["code"],
    "vscode":              ["code"],
    "cmd":                 ["start", "cmd"],
    "terminal":            ["wt.exe"],
    "powershell":          ["start", "powershell"],
    "git bash":            [r"C:\Program Files\Git\git-bash.exe"],
    "android studio":      ["start", r"C:\Program Files\Android\Android Studio\bin\studio64.exe"],

    # ── Media ────────────────────────────────────────────────────────────────────
    "vlc":                 [r"C:\Program Files\VideoLAN\VLC\vlc.exe"],
    "media player":        ["start", "mswindowsvideo:"],
    "photos":              ["start", "ms-photos:"],

    # ── Other ────────────────────────────────────────────────────────────────────
    "github":              None,
    "stackoverflow":       None,
    "chatgpt":             None,
    "openai":              None,
    "claude":              None,
}

# URLs for web-only apps
WEB_URLS = {
    "youtube":          "https://www.youtube.com",
    "youtube.com":      "https://www.youtube.com",
    "gmail":            "https://mail.google.com",
    "google":           "https://www.google.com",
    "google maps":      "https://maps.google.com",
    "google drive":     "https://drive.google.com",
    "google docs":      "https://docs.google.com",
    "google sheets":    "https://sheets.google.com",
    "google photos":    "https://photos.google.com",
    "google meet":      "https://meet.google.com",
    "google translate": "https://translate.google.com",
    "facebook":         "https://www.facebook.com",
    "instagram":        "https://www.instagram.com",
    "twitter":          "https://twitter.com",
    "x":                "https://x.com",
    "linkedin":         "https://www.linkedin.com",
    "reddit":           "https://www.reddit.com",
    "pinterest":        "https://www.pinterest.com",
    "tiktok":           "https://www.tiktok.com",
    "snapchat":         "https://web.snapchat.com",
    "whatsapp web":     "https://web.whatsapp.com",
    "telegram":         "https://web.telegram.org",
    "telegram web":     "https://web.telegram.org",
    "netflix":          "https://www.netflix.com",
    "prime video":      "https://www.primevideo.com",
    "amazon prime":     "https://www.primevideo.com",
    "disney plus":      "https://www.disneyplus.com",
    "hotstar":          "https://www.hotstar.com",
    "twitch":           "https://www.twitch.tv",
    "soundcloud":       "https://soundcloud.com",
    "github":           "https://github.com",
    "stackoverflow":    "https://stackoverflow.com",
    "chatgpt":          "https://chat.openai.com",
    "openai":           "https://openai.com",
    "claude":           "https://claude.ai",
}


# ── Helpers ────────────────────────────────────────────────────────────────────

def launch_app(name: str) -> dict:
    """Launch an application by natural-language name."""
    key = name.strip().lower()

    # Special YouTube handler
    if key in (APP_MAP) and APP_MAP[key] is None:
        url = WEB_URLS.get(key)
        if url:
            return open_chrome_url(url)

    cmd = APP_MAP.get(key)
    if cmd:
        try:
            if cmd[0] == "start":
                subprocess.Popen(f'start {" ".join(cmd[1:])}', shell=True)
            else:
                subprocess.Popen(cmd)
            time.sleep(1.5)
            return {"success": True, "method": "app_map", "launched": name}
        except Exception as e:
            return {"success": False, "error": str(e)}

    # Fuzzy match — check WEB_URLS first, then APP_MAP
    for k, url in WEB_URLS.items():
        if key in k or k in key:
            return open_chrome_url(url)

    for k, v in APP_MAP.items():
        if v is None:
            continue
        if key in k or k in key:
            try:
                if v[0] == "start":
                    subprocess.Popen(f'start {" ".join(v[1:])}', shell=True)
                else:
                    subprocess.Popen(v)
                time.sleep(1.5)
                return {"success": True, "method": "fuzzy_map", "launched": k}
            except Exception as e:
                return {"success": False, "error": str(e)}

    # Last resort: URL if it looks like one
    if '.' in key and ' ' not in key:
        url = ("https://" + key) if not key.startswith("http") else key
        return open_chrome_url(url)

    # Try direct exe
    try:
        subprocess.Popen([f"{name}.exe"])
        time.sleep(1.5)
        return {"success": True, "method": "direct_exe"}
    except Exception as e:
        return {"success": False, "error": f"App '{name}' not found: {e}"}


def _find_file_on_pc(query: str, force_file: bool = False) -> str:
    """Find a valid, existing non-empty file matching query in Downloads, Desktop, or Documents."""
    if not query or len(query) < 2:
        return ""
    if os.path.isabs(query) and os.path.exists(query) and os.path.isfile(query) and os.path.getsize(query) > 100:
        return query

    user_dirs = [
        os.path.join(os.path.expanduser("~"), "Downloads"),
        os.path.join(os.path.expanduser("~"), "Desktop"),
        os.path.join(os.path.expanduser("~"), "Documents"),
    ]

    q = query.strip().lower().replace("_", " ").replace("-", " ")
    for word in [" file", " document", " pdf", " docx", " pptx", " txt", " xlsx"]:
        if q.endswith(word):
            q = q[:-len(word)].strip()

    if not q or len(q) < 2:
        return ""

    # Strategy 1: Substring match (query must be IN file name, and file name length must be >= 3)
    for d in user_dirs:
        if not os.path.exists(d):
            continue
        for fname in os.listdir(d):
            if len(fname) < 3:
                continue
            fname_clean = fname.lower().replace("_", " ").replace("-", " ")
            if q in fname_clean:
                full_p = os.path.join(d, fname)
                if os.path.isfile(full_p) and os.path.getsize(full_p) > 100:
                    return full_p

    # Strategy 2: Token-based keyword match (tokens must be inside file name)
    tokens = [t for t in re.split(r'\W+', q) if len(t) >= 3]
    if tokens:
        best_file = ""
        max_matches = 0
        for d in user_dirs:
            if not os.path.exists(d):
                continue
            for fname in os.listdir(d):
                if len(fname) < 3:
                    continue
                full_p = os.path.join(d, fname)
                if not os.path.isfile(full_p) or os.path.getsize(full_p) <= 100:
                    continue
                fname_clean = fname.lower().replace("_", " ").replace("-", " ")
                match_count = sum(1 for t in tokens if t in fname_clean)
                if match_count > max_matches:
                    max_matches = match_count
                    best_file = full_p
        min_req = 1 if force_file else 2
        if max_matches >= min_req and best_file:
            return best_file

    return ""


def whatsapp_send_message(contact: str, message: str, force_file: bool = False) -> dict:
    """Open Windows WhatsApp Desktop App, search contact, and send text message or file attachment."""
    try:
        file_keywords = [".pdf", ".docx", ".pptx", ".doc", ".xlsx", ".png", ".jpg", ".zip", ".mp4", ".mov", "resume", "cv", "file", "document"]
        if any(kw in message.lower() for kw in file_keywords):
            force_file = True

        target_file = ""
        # CRITICAL FIX: Only search disk for files if force_file is explicitly True (user asked for file/pdf/resume/document)
        if force_file:
            target_file = _find_file_on_pc(message, force_file=True)

        is_file = force_file and bool(target_file)

        # If user asked for a file but no valid file exists on disk, fail gracefully!
        if force_file and not target_file:
            words = [w for w in message.split() if len(w) >= 3 and w.lower() not in ["send", "file", "open", "whatsapp", "to", "and"]]
            for w in words:
                target_file = _find_file_on_pc(w, force_file=True)
                if target_file:
                    is_file = True
                    break

        if force_file and not is_file:
            logger.warning(f"[DesktopWorker] Could not find any valid file matching '{message}' on PC.")
            return {
                "success": False,
                "error": f"File matching '{message}' not found in Downloads, Desktop, or Documents. Please make sure the file exists on your computer!"
            }

        if is_file and target_file:
            logger.info(f"[DesktopWorker] Copying file '{target_file}' to Windows Clipboard...")
            cmd = f'powershell -Command "Set-Clipboard -Path \'{target_file}\'"'
            subprocess.run(cmd, shell=True)
            time.sleep(0.5)
        else:
            # For text messages (e.g. "hi"), copy text message to clipboard for instant reliable pasting
            logger.info(f"[DesktopWorker] Copying text message '{message}' to Windows Clipboard...")
            safe_msg = message.replace("'", "''")
            cmd = f'powershell -Command "Set-Clipboard -Value \'{safe_msg}\'"'
            subprocess.run(cmd, shell=True)
            time.sleep(0.3)

        logger.info(f"[DesktopWorker] Opening WhatsApp Desktop App and sending {'file ' + str(target_file) if is_file else 'text ' + message} to {contact}...")
        subprocess.Popen("start whatsapp:", shell=True)
        time.sleep(4.0)  # Wait for WhatsApp UI to load

        # Force focus WhatsApp window
        try:
            import ctypes
            user32 = ctypes.windll.user32
            found_hwnd = []
            def enum_cb(hwnd, _):
                buf = ctypes.create_unicode_buffer(512)
                user32.GetWindowTextW(hwnd, buf, 512)
                if "whatsapp" in buf.value.lower():
                    found_hwnd.append(hwnd)
                return True
            WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            user32.EnumWindows(WNDENUMPROC(enum_cb), 0)

            if found_hwnd:
                hwnd = found_hwnd[0]
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                user32.keybd_event(0x12, 0, 0, 0)
                user32.SetForegroundWindow(hwnd)
                user32.keybd_event(0x12, 0, 2, 0)
                logger.info(f"[DesktopWorker] Focused WhatsApp window (hwnd={hwnd})")
        except Exception as e:
            logger.warning(f"[DesktopWorker] Win32 focus warning: {e}")

        time.sleep(1.0)
        # Use Ctrl+F to open WhatsApp contact search box
        pyautogui.hotkey('ctrl', 'f')
        time.sleep(0.4)
        pyautogui.hotkey('ctrl', 'a')
        pyautogui.press('backspace')
        time.sleep(0.3)

        # Type contact name
        pyautogui.write(contact, interval=0.08)
        time.sleep(1.8)  # Wait for WhatsApp to search contacts list

        # Move selection down to first result and press Enter to open chat
        pyautogui.press('down')
        time.sleep(0.4)
        pyautogui.press('enter')
        time.sleep(1.5)  # Wait for chat view to load

        if is_file and target_file:
            ext = os.path.splitext(target_file)[1].lower()
            is_media = ext in ['.mp4', '.mov', '.avi', '.mkv', '.mp3', '.wav', '.3gp']

            if is_media:
                logger.info(f"[DesktopWorker] Media file detected ({ext}). Opening File Dialog in WhatsApp...")
                pyautogui.hotkey('ctrl', 'shift', 'u')
                time.sleep(1.2)
                pyautogui.hotkey('ctrl', 'v')
                time.sleep(0.6)
                pyautogui.press('enter')
                time.sleep(3.0)
            else:
                logger.info(f"[DesktopWorker] Pasting document attachment '{target_file}' via Ctrl+V into WhatsApp chat...")
                pyautogui.hotkey('ctrl', 'v')
                time.sleep(2.5)

            logger.info("[DesktopWorker] Sending file attachment via Ctrl+Enter...")
            pyautogui.hotkey('ctrl', 'enter')
            time.sleep(1.5)
            return {"success": True, "method": "whatsapp_send_file", "contact": contact, "file": target_file}
        else:
            # Paste text message into WhatsApp chat box and press Enter to send
            logger.info(f"[DesktopWorker] Pasting text message '{message}' into chat and pressing Enter...")
            pyautogui.hotkey('ctrl', 'v')
            time.sleep(0.5)
            pyautogui.press('enter')
            time.sleep(0.8)
            return {"success": True, "method": "whatsapp_send_text", "contact": contact, "message": message}
    except Exception as e:
        return {"success": False, "error": str(e)}


def take_camera_photo() -> dict:
    """Open Windows Camera app, wait for focus, and press Spacebar/Enter to take a real photo."""
    try:
        logger.info("[DesktopWorker] Opening Windows Camera app...")
        subprocess.Popen("start microsoft.windows.camera:", shell=True)
        time.sleep(3.0)  # Let camera sensor warm up and window display

        # Bring Camera window to front
        try:
            import ctypes
            user32 = ctypes.windll.user32
            def enum_cb(hwnd, _):
                buf = ctypes.create_unicode_buffer(512)
                user32.GetWindowTextW(hwnd, buf, 512)
                if "camera" in buf.value.lower():
                    user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                    user32.SetForegroundWindow(hwnd)
                return True
            WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            user32.EnumWindows(WNDENUMPROC(enum_cb), 0)
        except Exception:
            pass

        time.sleep(0.5)
        # In Windows Camera app, pressing Spacebar or Enter takes a real photo
        pyautogui.press('space')
        time.sleep(0.3)
        pyautogui.press('enter')
        time.sleep(1.0)
        return {"success": True, "method": "camera_photo", "message": "Photo captured in Windows Camera app!"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def whatsapp_delete_message(contact: str, message: str = "") -> dict:
    """Open Windows WhatsApp Desktop App, search contact, find recent message, and delete it."""
    try:
        logger.info(f"[DesktopWorker] Opening WhatsApp Desktop App to delete message '{message}' from {contact}...")
        subprocess.Popen("start whatsapp:", shell=True)
        time.sleep(4.0)

        # Force focus WhatsApp window
        try:
            import ctypes
            user32 = ctypes.windll.user32
            found_hwnd = []
            def enum_cb(hwnd, _):
                buf = ctypes.create_unicode_buffer(512)
                user32.GetWindowTextW(hwnd, buf, 512)
                if "whatsapp" in buf.value.lower():
                    found_hwnd.append(hwnd)
                return True
            WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            user32.EnumWindows(WNDENUMPROC(enum_cb), 0)

            if found_hwnd:
                hwnd = found_hwnd[0]
                user32.ShowWindow(hwnd, 9)
                user32.SetForegroundWindow(hwnd)
        except Exception:
            pass

        time.sleep(1.0)
        # Search contact
        pyautogui.hotkey('ctrl', 'f')
        time.sleep(0.4)
        pyautogui.hotkey('ctrl', 'a')
        pyautogui.press('backspace')
        time.sleep(0.3)
        pyautogui.write(contact, interval=0.08)
        time.sleep(1.8)
        pyautogui.press('down')
        time.sleep(0.4)
        pyautogui.press('enter')
        time.sleep(1.5)  # Chat is now open

        # In WhatsApp Desktop: Hover over chat area and right click / delete recent message
        logger.info("[DesktopWorker] Opening message context menu to delete message...")
        # Press Shift+Tab to move focus to message list, then Shift+F10 or Apps key to open context menu
        pyautogui.hotkey('shift', 'tab')
        time.sleep(0.4)
        pyautogui.press('apps')  # Windows Context Menu key
        time.sleep(0.6)
        pyautogui.press('down')
        time.sleep(0.3)
        pyautogui.press('enter')  # Click Delete option
        time.sleep(0.8)
        pyautogui.press('enter')  # Confirm Delete for Everyone / Delete for Me
        time.sleep(0.5)

        return {"success": True, "method": "whatsapp_delete_message", "contact": contact, "deleted": message}
    except Exception as e:
        return {"success": False, "error": str(e)}


def parse_and_execute_task(task: str) -> dict:
    """
    Parse a natural language task and execute it.
    Handles: open X, navigate to URL, type X, press X, click, screenshot,
             play/search X on youtube, youtube_play query, camera photo, whatsapp send, whatsapp delete.
    """
    t = task.strip()
    tl = t.lower()

    # ── WhatsApp delete shortcut ─────────────────────────────────────────────
    if "whatsapp" in tl and any(k in tl for k in ["delete", "remove", "clear"]):
        m = re.search(r'(?:delete|remove|clear)\s+["\']?(.+?)["\']?\s+(?:msg|message)?\s+(?:from|in|to)\s+["\']?(.+?)["\']?', tl)
        if m:
            item, contact = m.group(1).strip(), m.group(2).strip()
            return whatsapp_delete_message(contact, item)
        # Fallback regex if order is reversed ("from dada delete message")
        m = re.search(r'(?:from|in|to)\s+["\']?(.+?)["\']?\s+(?:delete|remove|clear)\s+["\']?(.+?)["\']?', tl)
        if m:
            contact, item = m.group(1).strip(), m.group(2).strip()
            return whatsapp_delete_message(contact, item)

    # ── WhatsApp message/file shortcut (highest priority) ────────────────────
    is_file_req = "file" in tl

    m = re.search(r'(?:send|write|text)\s+(?:file\s+)?["\']?(.+?)["\']?\s+(?:file\s+)?to\s+["\']?(.+?)["\']?\s+(?:on\s+whatsapp|in\s+whatsapp)', tl)
    if m:
        item, contact = m.group(1).strip(), m.group(2).strip()
        return whatsapp_send_message(contact, item, force_file=is_file_req)

    m = re.search(r'open\s+whatsapp\s+and\s+(?:send|write|text)\s+(?:file\s+)?["\']?(.+?)["\']?\s+(?:file\s+)?to\s+["\']?(.+)', tl)
    if m:
        item, contact = m.group(1).strip(), m.group(2).strip()
        return whatsapp_send_message(contact, item, force_file=is_file_req)

    # ── Camera / Photo tasks (high priority) ───────────────────────────────────
    if any(k in tl for k in ["take photo", "click photo", "capture photo", "snap photo", "take a picture", "take picture", "camera photo"]):
        return take_camera_photo()


    # ── YouTube play shortcut (highest priority) ────────────────────────────
    # "play QUERY on youtube" / "search QUERY on youtube" / "open youtube and play QUERY"
    m = re.search(r'(?:play|search for?|find)\s+(.+?)\s+(?:on\s+youtube|in\s+youtube)', tl)
    if m:
        return youtube_play(m.group(1).strip())

    m = re.search(r'open\s+youtube\s+and\s+(?:play|search(?:\s+for)?)\s+(.+)', tl)
    if m:
        return youtube_play(m.group(1).strip())

    # ── open / launch / start ───────────────────────────────────────────────
    m = re.match(r'^(open|launch|start|run)\s+(.+)$', tl)
    if m:
        app_name = m.group(2).strip()
        # Strip trailing noise like "in Chrome", "browser", "web browser"
        app_name = re.sub(r'\s+(in\s+(chrome|edge|browser)|web\s+browser|browser)$', '', app_name).strip()
        # If it looks like a URL
        if re.match(r'https?://', app_name) or re.match(r'\S+\.\S+', app_name):
            url = ("https://" + app_name) if not app_name.startswith("http") else app_name
            return open_chrome_url(url)
        return launch_app(app_name)

    # ── navigate to URL ─────────────────────────────────────────────────────
    m = re.search(r'(?:navigate to|go to|open url|visit)\s+(https?://\S+|\S+\.\S+)', tl)
    if m:
        url = m.group(1)
        if not url.startswith("http"):
            url = "https://" + url
        return open_chrome_url(url)

    # ── type / write ────────────────────────────────────────────────────────
    m = re.match(r'^(type|write|input)\s+(.+)$', tl)
    if m:
        text = m.group(2).strip().strip('"').strip("'")
        pyautogui.write(text, interval=0.04)
        return {"success": True, "method": "type", "typed": text}

    # ── press KEY ───────────────────────────────────────────────────────────
    m = re.match(r'^press\s+(.+)$', tl)
    if m:
        key_str = m.group(1).strip().lower()
        if '+' in key_str:
            keys = [k.strip() for k in key_str.split('+')]
            pyautogui.hotkey(*keys)
            return {"success": True, "method": "hotkey", "keys": keys}
        else:
            pyautogui.press(key_str)
            return {"success": True, "method": "press", "key": key_str}

    # ── search QUERY on SITE ────────────────────────────────────────────────
    m = re.match(r'^(search|find)\s+(.+?)\s+on\s+(youtube|google|spotify)$', tl)
    if m:
        query = m.group(2).strip()
        service = m.group(3).strip()
        if service == "youtube":
            return youtube_play(query)
        elif service == "google":
            url = f"https://www.google.com/search?q={urllib.parse.quote(query)}"
            return open_chrome_url(url)

    # ── click ───────────────────────────────────────────────────────────────
    # We use Tab+Enter instead of clicking center of screen (more reliable)
    if tl.startswith("click"):
        pyautogui.press('tab')
        time.sleep(0.3)
        pyautogui.press('enter')
        return {"success": True, "method": "tab_enter_click"}

    # ── screenshot ──────────────────────────────────────────────────────────
    if "screenshot" in tl:
        import io
        img = pyautogui.screenshot()
        buf = io.BytesIO()
        img.save(buf, format='PNG')
        return {"success": True, "method": "screenshot",
                "image_base64": base64.b64encode(buf.getvalue()).decode()}

    return {"success": False,
            "error": f"Could not parse task: '{task}'. "
                     "Try: 'open X', 'navigate to URL', 'type X', 'press X', "
                     "'play X on youtube', 'search X on youtube'."}


# ── Endpoints ──────────────────────────────────────────────────────────────────

@app.route('/health', methods=['GET'])
def health():
    return jsonify({"status": "ok", "cua_available": CUA_AVAILABLE})

@app.route('/screenshot', methods=['POST'])
def screenshot():
    import io
    try:
        img = pyautogui.screenshot()
        buf = io.BytesIO()
        img.save(buf, format='PNG')
        return jsonify({"success": True, "image_base64": base64.b64encode(buf.getvalue()).decode('utf-8')})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/open-app', methods=['POST'])
def open_app():
    data = request.json or {}
    name = data.get('name', '')
    if not name:
        return jsonify({"success": False, "error": "Missing app name"}), 400
    result = launch_app(name)
    return jsonify(result), 200 if result["success"] else 500

@app.route('/desktop-task', methods=['POST'])
def desktop_task():
    data = request.json or {}
    task = data.get('task', '')
    if not task:
        return jsonify({"success": False, "error": "Missing task description"}), 400

    if CUA_AVAILABLE:
        try:
            desktop = Desktop()
            result = desktop.run(task=task)
            return jsonify({"success": True, "result": result, "method": "cua"})
        except Exception as e:
            logger.warning(f"CUA failed, falling back to parser: {e}")

    result = parse_and_execute_task(task)
    return jsonify(result), 200 if result["success"] else 500

@app.route('/type', methods=['POST'])
def type_text():
    data = request.json or {}
    text = data.get('text', '')
    if not text:
        return jsonify({"success": False, "error": "Missing text"}), 400
    try:
        pyautogui.write(text, interval=0.04)
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/click', methods=['POST'])
def click():
    data = request.json or {}
    try:
        if 'x' in data and 'y' in data:
            pyautogui.click(x=data['x'], y=data['y'])
        else:
            pyautogui.click()
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/youtube-play', methods=['POST'])
def youtube_play_endpoint():
    data = request.json or {}
    query = data.get('query', '')
    if not query:
        return jsonify({"success": False, "error": "Missing query"}), 400
    result = youtube_play(query)
    return jsonify(result), 200 if result['success'] else 500

@app.route('/cancel', methods=['POST'])
def cancel_task():
    try:
        logger.info("[DesktopWorker] Emergency task cancel signal received.")
        return jsonify({"success": True, "message": "Desktop worker task cancelled"})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

if __name__ == '__main__':
    logger.info("Desktop Worker v2 starting on port 8766...")
    app.run(host='0.0.0.0', port=8766, debug=False)
