# Zero IDE — 6-Phase Build Plan

Base: fork **VSCodium** (not raw MS VS Code — already telemetry-stripped, Open VSX registry, MIT-adjacent).
Model: Antigravity-style — full IDE fork + native agent panel, not an extension.

---

## 0. Theme — CORRECTED, see `zero-ide-theme-spec.md`

**The theme table that was originally here was wrong** — it assumed a dark theme (`#0a0a0f` base) from older brand notes. Actual screenshots of the live site show a light warm-paper neubrutalist design (cream `#F0EFE6` background, black text/borders, cyan `#06B6D4` accent). Violet does not appear in the UI at all. Full corrected palette, component patterns, and a ready-to-use VS Code theme JSON are in `zero-ide-theme-spec.md` — use that file for Phase 1, not this section.

**Build as:** a VS Code theme extension (`contributes.themes` in `package.json` + a `.json` color theme file), not inline CSS hacks — this survives VSCodium updates cleanly. Note also (see the spec file, section 5): VS Code theme JSON gets you accurate colors but cannot reproduce the site's neubrutalist hard-offset-shadow card style — that requires custom Electron chrome work on top of the base theme, same as how Cursor/Antigravity built their custom UI.

---

## Phase 1 — Fork, Brand, Cross-Platform Scaffold

**Goal:** VSCodium fork boots on Windows/Mac/Linux with Zero theme applied. No agent yet — just a working, branded shell.

**Use:** VSCodium repo (`github.com/VSCodium/vscodium`), its existing GitHub Actions CI (already builds all 3 platforms — reuse, don't rebuild), `product.json` for rebrand.

**Steps:**
1. Fork VSCodium repo.
2. Edit `product.json`: nameShort, nameLong, applicationName, icons, splash screen.
3. Build the Zero color theme (table above) as a proper VS Code theme extension, set as default.
4. Point extension gallery at Open VSX (already default in VSCodium — just confirm).
5. Run VSCodium's existing build scripts unmodified to confirm Win/Mac/Linux builds succeed before touching anything else.
6. Strip unused default extensions you won't ship (keep the build lean).

**Antigravity prompt:**
```
Fork VSCodium (github.com/VSCodium/vscodium) into a new repo called zero-ide.
1. Update product.json: nameShort="Zero", nameLong="Zero IDE", applicationName="zero-ide",
   set icon paths to placeholder assets under /resources/zero/.
2. Create a new VS Code color theme extension at extensions/zero-theme/ with package.json
   contributing a theme called "Zero Light" and a themes/zero-light-color-theme.json.
   Use the exact color object and tokenColors array from zero-ide-theme-spec.md section 5
   (paper #F0EFE6, ink #0D0D0D, cyan accent #06B6D4, terminal-black #0A0A0A reserved only
   for the terminal/agent-output panel). Do not use a dark base — this is a light theme.
3. Set "Zero Light" as the default theme in product.json.
4. Confirm Open VSX is the default extension gallery (check product.json extensionsGallery field).
5. Run the existing VSCodium build pipeline (unmodified) for Windows, macOS, and Linux and
   report build success/failure for each without changing build scripts yet.
Do not touch agent, extension host, or networking code in this phase.
```

---

## Phase 2 — Single Model Setup (multi-tier deferred)

**Goal:** One model, working reliably, before any tier complexity. Multi-tier routing and cloud fallback (originally Phase 4) are both **deferred** — you're building single-model-first per your last message.

**Model decision — default to base, A/B test the distilled variants:**

| Model | Confirmed tool-calling score | Recommendation |
|---|---|---|
| **Qwen3.5-9B-Instruct (base)** | 66.1% BFCL-V4, 79.1% TAU2-Bench | **Default.** Only one of the three with a published tool-calling benchmark. |
| Jackrong/Qwen3.5-9B-Claude-4.6-Opus-Reasoning-Distilled(-v2) | Not published | Optimizes reasoning-chain style for coding-chat contexts, not proven on tool-calling. Test empirically before switching. |
| ykarout/Qwen3.5-9b-Opus-Openclaw-Distilled | Not published | Built specifically for tool invocation/planning (on an agent-optimized base), closer to your use case than Jackrong's — still unproven, still test empirically. |

Quantization: **Q4_K_M**, per the earlier correction — a larger model at Q4 beats a smaller one at Q8 for the same VRAM, and Q4_K_M's quality loss versus Q8 is marginal (~3.5%).

**Use:** Ollama as the local inference runtime, `systeminformation` npm package for basic hardware detection (kept minimal — just enough to confirm the machine can run a 9B Q4_K_M model, not full tier routing yet).

**Steps:**
1. Bundle or auto-install Ollama.
2. On first launch, check available VRAM/RAM is sufficient for Qwen3.5-9B Q4_K_M (~6GB). If not, warn clearly rather than silently failing.
3. Pull `qwen3.5:9b-instruct-q4_k_m` via Ollama.
4. Build a small internal eval harness: 15–20 of your own real tool-calling test cases (file search, email draft, browser task) run against all three model candidates above, logged pass/fail. Use this, not benchmarks you didn't run yourself, to decide if you switch off base.
5. Leave a config flag for the model identifier so swapping to a distilled variant later is a one-line change, not a rebuild.

**Antigravity prompt:**
```
Build single-model provisioning for Zero IDE (multi-tier deferred for now).
1. On first launch, check available system RAM/VRAM is sufficient to run a 9B parameter
   model at Q4_K_M quantization (~6GB required). Warn clearly if insufficient, don't fail silently.
2. Shell out to Ollama and pull qwen3.5:9b-instruct-q4_k_m as the default model.
3. Store the model identifier in a config file as a single string field, not a tier table,
   so it can be swapped later without restructuring code.
4. Build a small local eval harness (a script, not UI) that runs a list of test prompts
   (file search request, email draft request, browser task request) against whatever
   model is configured, and logs whether the tool call it produced was syntactically valid
   and matched the expected tool. This is for comparing model candidates later, not for
   end users.
```

---

## Phase 3 — Agent Core (file view/write/search, tool loop)

**Goal:** Native agent panel (not sidebar extension) that reads/writes/searches files and runs commands, with human approval gating.

**Use:** Cline's extracted Apache-2.0 agent SDK as the engine (don't build the plan→tool-call→observe loop from scratch — it's solved). MCP as the tool-registry protocol, consistent with Zero Air's tool registry pattern.

**Steps:**
1. Vendor in Cline's agent SDK as a dependency.
2. Build a native panel (not a webview sidebar extension) that hosts the agent chat/status UI using the Zero theme.
3. Wire core tools: read_file, write_file, search_files (ripgrep-backed), run_terminal_command.
4. Implement approval gating: every file write / terminal command shows a diff/preview and requires explicit approval before executing (mirror Cline's existing approval UX, don't weaken it).
5. Point the SDK's model client at your local Ollama endpoint from Phase 2 by default.

**Antigravity prompt:**
```
Integrate Cline's open-source agent SDK (github.com/cline/cline, Apache-2.0 extracted SDK)
into Zero IDE as a native panel, not a sidebar extension webview.
1. Add the Cline agent SDK as a workspace dependency.
2. Build a native panel component styled with the Zero Light theme tokens (see zero-theme
   extension from Phase 1): paper/cream chrome for the panel itself, but render tool-call
   and tool-output blocks using the exact dark terminal-card spec from
   zero-ide-theme-spec.md section 4 (#0A0A0A background, macOS traffic-light dots,
   monospace, cyan labels) — this is the one place dark surfaces belong, matching the
   site's own Zero Cowork demo card.
3. Register these tools with the SDK: read_file, write_file, search_files (use ripgrep),
   run_terminal_command. Every write_file and run_terminal_command call must render a
   diff/command preview and block execution until the user clicks Approve — do not
   auto-approve destructive actions.
4. Configure the SDK's default model provider to point at the local Ollama endpoint
   (http://localhost:11434) using the model selected in Phase 2's config file.
5. Add a status indicator using the ✦ glyph in solid cyan (#06B6D4) that pulses in
   opacity while the agent is actively running a tool call, matching how ✦ is used as a
   status/bullet marker across the live site.
```

---

## Phase 4 — Cloud Escalation Routing (DEFERRED)

**Removed for now per your last message** — single local model only. Keeping the original spec below so it's ready when you decide to add cloud back later; don't build any of this yet.

<details>
<summary>Original spec, deferred</summary>

**Goal:** Router decides local-vs-cloud per task; cloud models act as fallback for complex work, not the default.

**Use:** A lightweight router-as-judge model (or heuristic: prompt length, file count touched, retry count) to classify task complexity. BYOK cloud API keys stored locally, never bundled.

**Steps:**
1. Add a settings panel for BYOK cloud provider keys (stored in OS keychain, not plaintext config).
2. Build a simple complexity classifier: start with heuristics (multi-file edit request, explicit "this is complex" language, 2+ failed local-model attempts on the same task) before reaching for a second model just to route.
3. On escalation, show the user which model is about to run and let them cancel/confirm — don't silently swap to a paid API.
4. Log every escalation locally so the user can see local-vs-cloud usage over time.

**Antigravity prompt:**
```
Add cloud-escalation routing to Zero IDE's agent core (from Phase 3).
1. Add a Settings > Cloud Providers panel for BYOK API keys (Anthropic, OpenAI, or
   OpenRouter as a multi-provider option), stored via the OS keychain
   (keytar or platform equivalent), never in plaintext config files.
2. Implement a complexity heuristic in the agent loop: escalate to cloud only if
   (a) the task explicitly touches 3+ files, or (b) the local model's tool-call loop
   fails/retries twice on the same subtask, or (c) the user explicitly types
   "use cloud" or similar. Do not use a second LLM call just to decide this at first —
   heuristics only for v1.
3. Before any cloud call, show a confirmation UI: "This task will use [model name] via
   [provider] — Continue?" with Approve/Cancel. No silent escalation.
4. Log every local vs. cloud call (timestamp, task summary, model used) to a local
   JSON log file, and add a simple usage view in settings.
```
</details>

---

## Phase 5 — Zero Core Background Service (consented only)

**Goal:** Background agent that stays reachable via OS-native low-power states — **fully consented, never hidden from the user.** Reminder: this is Modern Standby (Windows) / Power Nap (macOS), not a fake shutdown. That boundary doesn't move regardless of how this phase gets built.

**Use:** System tray background process, Windows Modern Standby wake-source registration, macOS Power Nap + "Wake for network access," a local REST endpoint for the companion Android app to reach.

**Steps:**
1. Build the background service as a lightweight tray app (separate process from the IDE window, starts on login).
2. On first install, show a real consent dialog: "Zero Core can keep working on your files while your laptop sleeps — enable Modern Standby / Power Nap for this? [Yes] [No, sleep normally]."
3. If yes: register Zero Core as a wake-capable service (Windows: configure via `powercfg` wake-source APIs; macOS: enable Power Nap + Wake for network access programmatically or direct the user to the system toggle).
4. Expose a local REST/gRPC endpoint (`localhost:PORT`) that the Zero Android app can call for file requests, gated behind a pairing token generated at setup — not open to the LAN by default.
5. Add a visible tray icon state (awake/idle/asleep) so the user always knows the real power state — never hide this.

**Antigravity prompt:**
```
Build Zero Core, a background tray service for Zero IDE, with these hard constraints:
the user must always be able to see and control its real power state — no hidden or
deceptive "fake sleep/shutdown" behavior of any kind.
1. Create a separate lightweight background process (not the main IDE window) that
   starts on login and lives in the system tray with a status icon (awake/idle states,
   using the ✦ glyph in cyan #06B6D4 when active, gray when idle).
2. On first run, show a consent dialog: "Zero Core can keep working on your files while
   your laptop sleeps — enable Modern Standby (Windows) / Power Nap (macOS) for this?"
   with clear Yes/No buttons. Do nothing without an explicit Yes.
3. If accepted: on Windows, guide the user through enabling wake sources for this app
   via Device Manager / powercfg, don't silently modify system power policy without
   the OS's own consent UI where one exists. On macOS, enable Power Nap and
   "Wake for network access" via the documented System Settings path, prompting the
   user through System Settings rather than bypassing it.
4. Expose a local REST endpoint on localhost for the Zero Android companion app,
   protected by a pairing token generated and shown during setup. Do not bind to
   0.0.0.0 or expose it to the LAN by default.
5. Every state change (asleep, waking, running a task) must update the visible tray
   icon in real time.
```

---

## Phase 6 — Auto-Update + Packaging + Release

**Goal:** Ship the app so it updates itself and stays current across all three platforms, without manual reinstalls.

**Use:** VSCodium's own build already includes an update mechanism (it's literally upstream VS Code's updater, minus telemetry) — configure it to point at your own release feed instead of building a custom updater from scratch. Code-signing per platform (required for macOS Gatekeeper and Windows SmartScreen to not flag the app).

**Steps:**
1. Set up your own release server or use GitHub Releases as the update feed.
2. Point VSCodium's existing `updateUrl` config (in `product.json`) at your feed instead of Microsoft's.
3. Set update channel behavior: check on launch, download in background, apply on next restart with a visible "Update ready — restart to apply" notification (never force-restart without notice).
4. Code-sign builds: Apple Developer ID for macOS notarization, Authenticode cert for Windows, standard packaging for Linux (AppImage/deb/rpm).
5. Stage rollout: ship to a small % first if your release infra supports it, or manually gate for your first few hundred users given team size.

**Antigravity prompt:**
```
Configure auto-update and release packaging for Zero IDE, reusing VSCodium's existing
update mechanism rather than building a new one.
1. In product.json, set updateUrl to point at our own release feed
   (GitHub Releases API endpoint for this repo) instead of any Microsoft/VSCodium default.
2. Configure update behavior: check for updates on launch and every 6 hours while running,
   download in the background, and show a non-blocking notification
   "Update ready — restart to apply" rather than forcing an immediate restart.
3. Set up GitHub Actions release workflow: build signed artifacts for Windows (.exe,
   Authenticode-signed if a cert is available, otherwise unsigned with a clear warning
   in the README about SmartScreen prompts), macOS (.dmg, notarized if an Apple Developer
   ID is available), and Linux (AppImage + .deb).
4. Tag releases semantically (v0.1.0 etc.) and generate release notes from commit messages.
5. Do not implement any update behavior that disables, hides, or bypasses the OS's own
   update/security prompts (e.g. Gatekeeper, SmartScreen) — surface them normally.
```

---

## Phase 7 — Autonomous Agent Core: Planner/Brain + Zero-Hallucination Tool Execution

**Goal:** Qwen acts purely as planner/brain. It never "does" anything itself — it only emits tool calls, which the system executes. This phase makes that guarantee mechanical, not just prompted, and adds the multi-step planning memory your email example needs.

**This is the actual answer to "zero hallucinating":** grammar-constrained decoding, not model choice. With a GBNF grammar (llama.cpp) or Ollama's structured-output mode built from your tool schemas, the model **cannot** emit anything except a syntactically valid call to one of your registered tools — it's a decoder-level constraint, not an instruction the model might ignore. This is the actual fix for your exact concern; keep it regardless of which model from Phase 2 you settle on.

**Multi-step planning memory (your email example, mapped to steps):**

> "Write an email to top 10 investors about Zero Ring" →
> 1. Planner emits `search_files(query="pitch deck")` → system executes, returns file path
> 2. Planner reads that result, emits `read_file(path=...)` → gets pitch deck content
> 3. Planner emits `read_file(path="investors_list")` or asks for one if it doesn't exist
> 4. Planner emits `draft_email(...)` using the pitch deck content as context
> 5. Planner emits `send_email(...)` — gated behind approval per your Phase 3 pattern

Each step's tool *result* gets appended to a persistent scratchpad (a running JSON log of the task: goal, steps taken, results, remaining steps) that's fed back into the planner's next call. This is what lets it chain "search → read → draft → send" instead of losing the thread after step one — this scratchpad is your "memory space for planning steps."

**Permission model — borrowed directly from how Claude Cowork does this, confirmed from Anthropic's own docs, not guessed:** Cowork gates file access by which specific folders you've connected (not broad disk access), runs code/shell execution in an isolated sandbox, and defaults to per-action approval — but switches to a "only interrupt me on new risk" autonomy mode once it's shown it isn't hitting blocks, rather than asking permission on every single step forever. That's the exact autonomy behavior you're describing ("if I say multistep, it has to be autonomous") — copy this pattern:
- Default: approve every tool call.
- After N consecutive successful calls with no policy violations, offer "Let Zero keep going without asking each time" — user opts in explicitly, can revoke anytime.
- Destructive actions (send_email, delete_file, run_terminal_command with write effects) always re-confirm regardless of autonomy mode — Cowork does the same for sensitive actions.
- Dedicated working folder recommended over broad access, same as Cowork's own safety guidance.

**Tool architecture — "each tool is its own executive system":** build every tool as a self-contained MCP server (consistent with Phase 3's existing MCP choice) — each owns its own execution, error handling, and result formatting, and the planner only ever sees a name + schema + result. This is exactly what lets you compose file tools + browser tool + search tool + email tool arbitrarily, which is what you asked for.

**Antigravity prompt:**
```
Build the autonomous planner core for Zero Core, on top of the Phase 3 agent panel.
1. Add grammar-constrained decoding to the local model call: convert every registered
   tool's JSON schema into a GBNF grammar (llama.cpp) or use Ollama's structured-output
   `format` parameter built the same way, so the model's output is constrained to either
   plain text (when no tool is needed) or a syntactically valid call to one of the
   registered tools — never free-text pretending to be an action.
2. Build a persistent task scratchpad: a JSON object per active task containing
   {goal, steps_taken: [{tool, args, result}], status}. Append every tool call and its
   result to this before the next planner call, and include it in the planner's context
   each turn so multi-step tasks (search file -> read it -> draft email -> send) don't
   lose state between steps.
3. Implement an autonomy-mode toggle: default to per-tool-call approval. After 5
   consecutive successful, non-destructive tool calls in one session, show a one-time
   prompt "Let Zero keep working without asking each step?" — opt-in, revocable from
   settings at any time. Regardless of autonomy mode, always re-confirm before any
   destructive action: send_email, delete_file, or any terminal command that writes/deletes.
4. Refactor every existing tool (read_file, write_file, search_files, run_terminal_command)
   as a standalone MCP server module: each owns its own execution and error handling,
   exposing only {name, schema, execute()} to the planner. New tools register the same way.
5. File edits specifically: write_file must operate as a diff/patch against the existing
   file content, never a full-file regeneration. After applying a patch, re-read the file
   and run it through any available linter/syntax check for that file type, surfacing
   errors back to the planner as a tool result rather than silently leaving a broken file.
```

---

## Phase 8 — Browser Agent + Web Search Tool

**Goal:** Give the planner a browser (for "search YouTube, send me the Mr Beast video" type tasks) and web search (for open-ended lookups), both as MCP tools per Phase 7's architecture.

**Browser tool — use Browser Use, don't build this yourself:** open-source (85k+ GitHub stars), Python, gives any LLM (including local models) a DOM-first perceive-act loop over a real browser — it reads the page structure and reasons about elements ("still recognizes it's the Submit button even if the CSS class changed") rather than relying on brittle fixed selectors like classic Selenium/Playwright scripts. Wrap it as an MCP server exposing actions like `navigate`, `search`, `click`, `extract` to the planner.

**Web search tool — you already built this, use it:** your `ClientIntegrationExample.js` shows a working "Zero Search Gateway" (deployed on Vercel, API-key gated, returns a clean `{answer, answer_confidence, provider_used, results}` JSON). Wrap this exact endpoint as an MCP tool — don't build a second search tool, register your existing gateway.

**One security issue in that file, flagging directly:** the `API_KEY = 'zerotech1234'` is hardcoded in plaintext in a file you said you're planning to hand to a friend. Two problems: (1) `zerotech1234` is a weak, guessable key — treat it as already compromised and rotate it in your `.env.local` before shipping this anywhere, (2) hardcoding any key in a file meant for distribution means everyone who gets the file gets the key. Fix: give each integration partner their own generated key server-side, and have them set it as an environment variable (`process.env.ZERO_SEARCH_KEY`) rather than a literal string in the file — same pattern applies once this gateway becomes the agent's search tool, since the IDE itself is effectively another "friend's app" consuming this API.

**Antigravity prompt:**
```
Add browser and web-search tools to Zero Core's MCP tool registry (from Phase 7).
1. Integrate the Browser Use open-source Python library (github.com/browser-use/browser-use)
   as a new MCP server. Expose these actions to the planner: navigate(url), search(query),
   click(description), extract(what), and a compound youtube_search_and_open(query) action
   for the common case of finding and acting on a specific video.
2. Wrap the existing Zero Search Gateway (see ClientIntegrationExample.js) as an MCP tool
   named web_search(query), calling the deployed endpoint and returning its
   {answer, answer_confidence, provider_used} fields to the planner as the tool result.
   Read the API key from an environment variable (ZERO_SEARCH_KEY), never hardcode it.
3. Update ClientIntegrationExample.js itself: replace the hardcoded API_KEY string with
   process.env.ZERO_SEARCH_KEY (or equivalent for the target runtime), and add a comment
   noting each integration partner should receive their own generated key, not this shared
   example value.
4. Register both new tools with the Phase 7 planner core using the same {name, schema,
   execute()} MCP module pattern as the file tools — no special-casing.
5. Test end-to-end: a task like "search YouTube for [X] and open the first result" should
   produce a scratchpad trace showing web_search or the browser tool's search action,
   followed by navigate/click, with no step where the planner claims an action happened
   that isn't backed by an actual tool result in the scratchpad.
```

---

## Build order note

Don't start Phase 1 UI work before Phase 3's agent loop is proven standalone (headless, no UI) against your local models. A branded shell around a broken agent loop is wasted work — validate Cline SDK + Ollama + your tier-1 model actually completing a real file-edit task before you spend time on theming. Phase 7's grammar-constrained decoding should also be validated headless, before Phase 8's browser/search tools are added — confirm the planner can't hallucinate a call to a tool that doesn't exist yet, using only the Phase 3 file tools, before expanding its tool surface.
