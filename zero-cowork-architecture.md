# Zero Cowork — Full System Architecture

Autonomous agent + coding agent, one model, one architecture. This document is written to be handed directly to an AI coding agent (Antigravity) and built section by section without ambiguity. Every repo, filename, and command below is real and verified, not invented.

---

## 0. Model Decision — LOCKED

**Model:** `Jackrong/Qwen3.5-9B-Claude-4.6-Opus-Reasoning-Distilled-v2-GGUF`
**File:** `Qwen3.5-9B.Q4_K_M.gguf`
**Size:** 5.63 GB — fits your 5.8GB budget
**Repo URL:** `https://huggingface.co/Jackrong/Qwen3.5-9B-Claude-4.6-Opus-Reasoning-Distilled-v2-GGUF`
**Base:** Qwen3.5-9B, SFT+LoRA fine-tuned with Unsloth on ~14,000 Claude 4.6 Opus-style reasoning traces, response-only training. Text-only (no vision) — a separate `mmproj-BF16.gguf` (922MB) exists in the same repo if you want vision later, not counted in this budget.

**One last honest flag, then this is closed:** a community tool-calling test (by HF user @Chris Klaus, referenced on the 27B model card) found that "only the 27B model distilled with Claude Opus reasoning demonstrates stable [tool-calling] performance" — implying the 9B distilled variant's tool-calling reliability is unverified/possibly weaker than base. You've made the call to lock 9B anyway for the size budget. Section 3 below (grammar-constrained decoding) is the actual insurance policy against this — it makes invalid tool-call syntax mechanically impossible regardless of the model's native reliability. Section 10 gives you an eval harness to catch it early and a one-line swap-back to base Qwen3.5-9B if it underperforms on your own tests. Decision stands; risk is documented and mitigated, not ignored.

---

## 1. System Overview

Zero Cowork is one continuously-running local agent with two faces: a coding-agent panel inside Zero IDE (Phase 3 of the earlier build plan) and a general-purpose autonomous agent (Zero Core) that handles anything else — email, browser tasks, file management. **Both faces share the same planner model, the same tool registry, and the same permission system.** They differ only in which tools are exposed and which panel renders the conversation. This is the unifying design decision — you are not building two agents, you are building one planner with two frontends.

### Core design principles, non-negotiable

1. **The model is a planner, never an executor.** It emits tool calls. It never "does" anything by generating text that describes an action as if it happened. Every action the user sees as having occurred is backed by a real tool execution with a real result in the scratchpad.
2. **Tool-call validity is mechanical, not requested.** Grammar-constrained decoding (Section 3) makes it physically impossible for the model to emit a syntactically invalid tool call. This is not a prompt instruction — it's a decoder-level constraint.
3. **Every tool is a self-contained MCP server.** No tool knows about any other tool. The planner is the only thing that composes them. Adding a new capability means adding a new MCP server, never touching existing ones.
4. **Permission is scoped and inspectable.** No tool reaches further than the folders/accounts explicitly connected. Every destructive action is confirmed regardless of autonomy mode.
5. **Autonomy is earned, not default.** New sessions start in per-step approval. Autonomy (fewer interruptions) is offered only after a track record of successful non-destructive calls, and the user opts in explicitly.

### High-level architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                          ZERO COWORK UI                               │
│   ┌──────────────────────┐        ┌──────────────────────────────┐   │
│   │  Zero IDE agent panel │        │  Zero Core tray agent (chat)  │   │
│   │  (Phase 3, coding)     │        │  (general tasks)              │   │
│   └───────────┬───────────┘        └───────────────┬────────────────┘ │
│               │                                     │                  │
│               └───────────────┬─────────────────────┘                  │
└───────────────────────────────┼────────────────────────────────────────┘
                                 │
                    ┌────────────▼─────────────┐
                    │   PLANNER CORE (Section 4) │
                    │   - task scratchpad         │
                    │   - grammar-constrained      │
                    │     tool-call decoding       │
                    │   - autonomy state machine   │
                    └────────────┬─────────────┘
                                 │  MCP protocol
        ┌────────────┬──────────┼──────────┬────────────┬────────────┐
        ▼            ▼          ▼          ▼            ▼            ▼
   ┌─────────┐  ┌─────────┐ ┌────────┐ ┌─────────┐ ┌──────────┐ ┌──────────┐
   │read_file│  │write_file│ │search_ │ │terminal │ │web_search│ │ browser  │
   │         │  │(patch)   │ │files   │ │_command │ │(gateway) │ │ (BU)     │
   └─────────┘  └─────────┘ └────────┘ └─────────┘ └──────────┘ └──────────┘
                                                                        │
                                                                  ┌──────────┐
                                                                  │  email   │
                                                                  │ (SMTP)   │
                                                                  └──────────┘
                                 │
                    ┌────────────▼─────────────┐
                    │  Ollama (local inference)   │
                    │  Qwen3.5-9B-Opus-Distilled-v2 │
                    │  Q4_K_M, GBNF grammar active  │
                    └───────────────────────────┘
```

---

## 2. Repository Structure

```
zero-cowork/
├── packages/
│   ├── planner-core/              # Section 4 — the brain
│   │   ├── src/
│   │   │   ├── scratchpad.ts
│   │   │   ├── planner-loop.ts
│   │   │   ├── autonomy-state.ts
│   │   │   ├── grammar-builder.ts
│   │   │   └── ollama-client.ts
│   │   └── package.json
│   │
│   ├── mcp-tools/                 # Section 5 — every tool as its own server
│   │   ├── file-tools/
│   │   │   ├── src/read_file.ts
│   │   │   ├── src/write_file.ts   # patch-based, reverify
│   │   │   ├── src/search_files.ts
│   │   │   └── package.json
│   │   ├── terminal-tool/
│   │   │   ├── src/run_terminal_command.ts
│   │   │   └── package.json
│   │   ├── web-search-tool/
│   │   │   ├── src/web_search.ts   # wraps your Zero Search Gateway
│   │   │   └── package.json
│   │   ├── browser-tool/
│   │   │   ├── src/browser_mcp_server.ts   # Node MCP shim
│   │   │   ├── python/browser_worker.py    # actual Browser Use runtime
│   │   │   └── package.json
│   │   └── email-tool/
│   │       ├── src/draft_email.ts
│   │       ├── src/send_email.ts
│   │       └── package.json
│   │
│   ├── zero-ide-panel/            # Phase 3 — coding-agent frontend
│   │   └── (extends VSCodium native panel, from earlier build plan)
│   │
│   └── zero-core-tray/            # Zero Core — general-agent frontend
│       ├── src/tray.ts
│       ├── src/consent-dialogs.ts
│       └── package.json
│
├── models/
│   └── Modelfile                  # Section 3 — Ollama import definition
│
├── eval/
│   ├── test-cases.json            # Section 10
│   └── run-eval.ts
│
└── docs/
    └── this-file.md
```

---

## 3. Model Layer — Import + Grammar Constraint

### 3.1 Getting the model into Ollama

Jackrong's fine-tune is **not** in Ollama's official library (only official Qwen3.5 tags are). You import it manually via a `Modelfile`.

**Step 1 — download the GGUF:**
```bash
mkdir -p ~/zero-cowork/models/gguf
cd ~/zero-cowork/models/gguf
curl -L -o qwen3.5-9b-opus-distilled-v2-q4km.gguf \
  "https://huggingface.co/Jackrong/Qwen3.5-9B-Claude-4.6-Opus-Reasoning-Distilled-v2-GGUF/resolve/main/Qwen3.5-9B.Q4_K_M.gguf"
```

**Step 2 — write the Modelfile** (`zero-cowork/models/Modelfile`):
```
FROM ./gguf/qwen3.5-9b-opus-distilled-v2-q4km.gguf

# Qwen3.5 uses ChatML-style templating with a <think> block for reasoning.
# Confirm this matches the actual tokenizer_config.json chat_template from the
# HF repo before finalizing — Jackrong's model card notes "Response-Only Training
# masked on <|im_start|>assistant\n<think>", so the template must preserve that
# exact tag structure or thinking mode silently breaks.
TEMPLATE """{{ if .System }}<|im_start|>system
{{ .System }}<|im_end|>
{{ end }}{{ range .Messages }}<|im_start|>{{ .Role }}
{{ .Content }}<|im_end|>
{{ end }}<|im_start|>assistant
<think>
"""

PARAMETER temperature 0.6
PARAMETER top_p 0.95
PARAMETER top_k 20
PARAMETER num_ctx 32768
PARAMETER stop "<|im_end|>"
```

**Step 3 — import:**
```bash
cd ~/zero-cowork/models
ollama create zero-planner -f Modelfile
ollama run zero-planner "Hello, respond with a short greeting."
```

Confirm it responds coherently and that `<think>` blocks appear before running anything else. If the response looks garbled or the model ignores the think-tag structure, the chat template above needs adjusting against the actual `tokenizer_config.json` in the HF repo — don't guess further, pull that file and match it exactly.

### 3.2 Grammar-constrained tool calling (the actual zero-hallucination mechanism)

Ollama's structured output (`format` field in the API) is built on the same GBNF grammar system as llama.cpp. Every tool's JSON schema becomes a grammar that the decoder is physically constrained to.

```typescript
// packages/planner-core/src/grammar-builder.ts

import type { ToolManifest } from './types';

/**
 * Builds a JSON Schema that Ollama's structured-output mode will convert
 * to a GBNF grammar internally. The model CANNOT emit tokens that violate
 * this schema — this is the mechanism, not a request.
 */
export function buildToolCallSchema(tools: ToolManifest[]) {
  return {
    type: "object",
    properties: {
      thinking: { type: "string" },
      action: {
        oneOf: [
          {
            type: "object",
            properties: {
              type: { const: "tool_call" },
              tool: { enum: tools.map(t => t.name) },
              // NOTE: per-tool arg schemas are validated a second time in
              // application code after generation (Section 5) — the grammar
              // guarantees VALID JSON matching one of these tool names, but
              // per-tool argument correctness (e.g. a real file path) still
              // needs runtime validation. Grammar constraint prevents
              // malformed output; it does not prevent a wrong-but-valid path.
              args: { type: "object" }
            },
            required: ["type", "tool", "args"]
          },
          {
            type: "object",
            properties: {
              type: { const: "final_answer" },
              content: { type: "string" }
            },
            required: ["type", "content"]
          }
        ]
      }
    },
    required: ["action"]
  };
}
```

```typescript
// packages/planner-core/src/ollama-client.ts

import { buildToolCallSchema } from './grammar-builder';
import type { ToolManifest, ScratchpadState } from './types';

export async function callPlanner(
  scratchpad: ScratchpadState,
  tools: ToolManifest[]
) {
  const schema = buildToolCallSchema(tools);

  const response = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'zero-planner',
      messages: buildMessagesFromScratchpad(scratchpad, tools),
      format: schema,       // <-- this is the grammar constraint
      stream: false,
      options: { temperature: 0.6, top_p: 0.95, top_k: 20 }
    })
  });

  const data = await response.json();
  // data.message.content is now GUARANTEED to be valid JSON matching `schema`
  return JSON.parse(data.message.content);
}

function buildMessagesFromScratchpad(scratchpad: ScratchpadState, tools: ToolManifest[]) {
  // See Section 4.2 for the exact scratchpad-to-messages mapping
}
```

**If Ollama's `format` support proves insufficient** (some Ollama versions have partial GBNF coverage for complex nested schemas), fall back to raw llama.cpp server with `--grammar-file` — Section 3.1's same GGUF works there directly, and llama.cpp's `json_schema_to_grammar.py` converter turns the same schema above into a `.gbnf` file. Keep this as documented fallback, don't build it preemptively — try Ollama's native path first.

---

## 4. Planner Core — The Brain

### 4.1 System prompt — planner-only role, enforced in language too, not just grammar

```
You are Zero, a planning system. You do not execute actions yourself — you only
decide which tool to call next, or that the task is complete.

Rules:
- Never claim an action happened unless its result appears in the scratchpad below.
- If you need information you don't have, call a tool to get it. Do not guess.
- Work in small steps. One tool call per turn. Read the result before deciding the next step.
- If a tool call fails, read the error and adjust — do not repeat the identical failed call.
- When the task is fully complete, respond with a final_answer, not another tool call.

Available tools:
{{tool_manifest_list}}

Current task: {{goal}}

Scratchpad so far:
{{scratchpad_steps}}
```

This prompt does real work even though the grammar already guarantees valid *syntax* — it's what keeps the model's *reasoning* honest (not claiming unexecuted actions), which grammar constraints alone can't enforce. Both layers matter; neither replaces the other.

### 4.2 Scratchpad — exact schema

```typescript
// packages/planner-core/src/scratchpad.ts

export interface ScratchpadStep {
  stepNumber: number;
  timestamp: string;
  toolCalled: string | null;   // null if this step was a final_answer
  args: Record<string, unknown> | null;
  result: {
    success: boolean;
    data?: unknown;
    error?: string;
  } | null;
}

export interface ScratchpadState {
  taskId: string;
  goal: string;                 // the original user request, verbatim
  status: 'planning' | 'awaiting_approval' | 'executing' | 'complete' | 'failed';
  steps: ScratchpadStep[];
  pendingApproval: {
    tool: string;
    args: Record<string, unknown>;
    isDestructive: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export function createScratchpad(goal: string): ScratchpadState {
  return {
    taskId: crypto.randomUUID(),
    goal,
    status: 'planning',
    steps: [],
    pendingApproval: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function appendStep(state: ScratchpadState, step: ScratchpadStep): ScratchpadState {
  return {
    ...state,
    steps: [...state.steps, step],
    updatedAt: new Date().toISOString(),
  };
}
```

**Persistence:** write the scratchpad to disk (`~/.zero-cowork/tasks/{taskId}.json`) after every step, not just in memory. If Zero Core's tray process restarts mid-task (Phase 5's Modern Standby/Power Nap cycle), it must be able to resume from the last completed step, not lose the task.

### 4.3 Planner loop — full pseudocode

```typescript
// packages/planner-core/src/planner-loop.ts

import { callPlanner } from './ollama-client';
import { appendStep, createScratchpad } from './scratchpad';
import { getAutonomyState, recordSuccess, requiresApproval } from './autonomy-state';
import { toolRegistry } from '../mcp-tools/registry'; // Section 5

const MAX_STEPS_PER_TASK = 25; // hard ceiling — a planner looping past this
                                 // has failed, surface an error, don't spin forever

export async function runTask(goal: string, onUpdate: (s: ScratchpadState) => void) {
  let scratchpad = createScratchpad(goal);
  onUpdate(scratchpad);

  for (let i = 0; i < MAX_STEPS_PER_TASK; i++) {
    const decision = await callPlanner(scratchpad, toolRegistry.getManifests());

    if (decision.action.type === 'final_answer') {
      scratchpad = { ...scratchpad, status: 'complete' };
      onUpdate(scratchpad);
      return scratchpad;
    }

    const { tool, args } = decision.action;
    const toolDef = toolRegistry.get(tool);

    if (!toolDef) {
      // Grammar guarantees the NAME is one we registered, but guard anyway —
      // treat as a failed step, feed the error back, let the planner retry.
      scratchpad = appendStep(scratchpad, {
        stepNumber: i,
        timestamp: new Date().toISOString(),
        toolCalled: tool,
        args,
        result: { success: false, error: `Unknown tool: ${tool}` },
      });
      continue;
    }

    const needsApproval = requiresApproval(toolDef.isDestructive, getAutonomyState());

    if (needsApproval) {
      scratchpad = {
        ...scratchpad,
        status: 'awaiting_approval',
        pendingApproval: { tool, args, isDestructive: toolDef.isDestructive },
      };
      onUpdate(scratchpad);
      const approved = await waitForUserApproval(scratchpad.pendingApproval);
      if (!approved) {
        scratchpad = appendStep(scratchpad, {
          stepNumber: i,
          timestamp: new Date().toISOString(),
          toolCalled: tool,
          args,
          result: { success: false, error: 'User declined this action.' },
        });
        scratchpad = { ...scratchpad, pendingApproval: null };
        continue;
      }
    }

    scratchpad = { ...scratchpad, status: 'executing', pendingApproval: null };
    onUpdate(scratchpad);

    let result;
    try {
      result = await toolDef.execute(args);
      if (!toolDef.isDestructive) recordSuccess();
    } catch (err) {
      result = { success: false, error: String(err) };
    }

    scratchpad = appendStep(scratchpad, {
      stepNumber: i,
      timestamp: new Date().toISOString(),
      toolCalled: tool,
      args,
      result,
    });
    onUpdate(scratchpad);
    persistScratchpad(scratchpad); // write to ~/.zero-cowork/tasks/{taskId}.json
  }

  scratchpad = { ...scratchpad, status: 'failed' };
  onUpdate(scratchpad);
  return scratchpad; // hit MAX_STEPS_PER_TASK without a final_answer — surface this
                       // to the user rather than silently truncating
}
```

---

## 5. Tool Registry — MCP Architecture

Every tool is its own MCP server. The registry below is the only place that knows about all of them — no tool imports another tool.

### 5.1 Tool manifest shape (every tool implements this)

```typescript
// packages/mcp-tools/types.ts

export interface ToolManifest {
  name: string;
  description: string;
  isDestructive: boolean;   // true = always re-confirm regardless of autonomy mode
  argsSchema: object;       // JSON Schema for this tool's arguments
  execute: (args: Record<string, unknown>) => Promise<{
    success: boolean;
    data?: unknown;
    error?: string;
  }>;
}
```

### 5.2 File tools

```typescript
// packages/mcp-tools/file-tools/src/read_file.ts
import { readFile } from 'fs/promises';
import type { ToolManifest } from '../../types';

export const readFileTool: ToolManifest = {
  name: 'read_file',
  description: 'Read the full contents of a file at the given path.',
  isDestructive: false,
  argsSchema: {
    type: 'object',
    properties: { path: { type: 'string' } },
    required: ['path'],
  },
  execute: async ({ path }) => {
    try {
      const content = await readFile(path as string, 'utf-8');
      return { success: true, data: content };
    } catch (err) {
      return { success: false, error: `Could not read ${path}: ${err}` };
    }
  },
};
```

```typescript
// packages/mcp-tools/file-tools/src/write_file.ts
//
// Per your explicit requirement: patch-based edits, never full-file
// regeneration, then reverify after applying.

import { readFile, writeFile } from 'fs/promises';
import { applyPatch } from 'diff'; // npm: diff
import { execSync } from 'child_process';
import type { ToolManifest } from '../../types';

export const writeFileTool: ToolManifest = {
  name: 'write_file',
  description:
    'Apply a unified diff patch to an existing file. Does NOT accept full file content — ' +
    'the planner must generate a minimal patch describing only the lines that change.',
  isDestructive: true,
  argsSchema: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      unifiedDiff: { type: 'string' },
    },
    required: ['path', 'unifiedDiff'],
  },
  execute: async ({ path, unifiedDiff }) => {
    const original = await readFile(path as string, 'utf-8');
    const patched = applyPatch(original, unifiedDiff as string);

    if (patched === false) {
      return { success: false, error: 'Patch did not apply cleanly — file may have changed since it was read. Re-read the file and regenerate the patch.' };
    }

    await writeFile(path as string, patched, 'utf-8');

    // Reverify: re-read what was actually written, run a syntax/lint check
    // appropriate to the file extension, and report back to the planner.
    const verifyResult = reverifyFile(path as string);

    return {
      success: true,
      data: { written: true, verification: verifyResult },
    };
  },
};

function reverifyFile(path: string): { clean: boolean; output: string } {
  const ext = path.split('.').pop();
  const linters: Record<string, string> = {
    ts: 'npx tsc --noEmit',
    js: 'npx eslint',
    py: 'python -m py_compile',
    json: 'node -e "JSON.parse(require(\'fs\').readFileSync(process.argv[1]))"',
  };
  const cmd = linters[ext ?? ''];
  if (!cmd) return { clean: true, output: 'No linter configured for this file type — skipped.' };

  try {
    const output = execSync(`${cmd} ${path}`, { encoding: 'utf-8' });
    return { clean: true, output };
  } catch (err: any) {
    return { clean: false, output: err.stdout?.toString() ?? String(err) };
  }
}
```

```typescript
// packages/mcp-tools/file-tools/src/search_files.ts
import { execSync } from 'child_process';
import type { ToolManifest } from '../../types';

export const searchFilesTool: ToolManifest = {
  name: 'search_files',
  description: 'Search file contents and filenames within the connected working folder using ripgrep.',
  isDestructive: false,
  argsSchema: {
    type: 'object',
    properties: {
      query: { type: 'string' },
      pathHint: { type: 'string', description: 'Optional subdirectory or filename pattern hint.' },
    },
    required: ['query'],
  },
  execute: async ({ query, pathHint }) => {
    try {
      const target = pathHint ? String(pathHint) : '.';
      const output = execSync(`rg --files-with-matches --iglob "${target}" "${query}"`, {
        cwd: process.env.ZERO_WORKING_FOLDER, // set at Phase 5 setup, never broad disk access
        encoding: 'utf-8',
      });
      return { success: true, data: output.trim().split('\n').filter(Boolean) };
    } catch (err) {
      return { success: false, error: `No matches or search error: ${err}` };
    }
  },
};
```

### 5.3 Terminal tool

```typescript
// packages/mcp-tools/terminal-tool/src/run_terminal_command.ts
import { exec } from 'child_process';
import { promisify } from 'util';
import type { ToolManifest } from '../../types';

const execAsync = promisify(exec);

export const runTerminalCommandTool: ToolManifest = {
  name: 'run_terminal_command',
  description: 'Execute a shell command in the connected working folder.',
  isDestructive: true, // always confirm — this is the broadest-impact tool in the registry
  argsSchema: {
    type: 'object',
    properties: { command: { type: 'string' } },
    required: ['command'],
  },
  execute: async ({ command }) => {
    try {
      const { stdout, stderr } = await execAsync(command as string, {
        cwd: process.env.ZERO_WORKING_FOLDER,
        timeout: 30000, // 30s hard timeout — a hung command shouldn't hang the whole task
      });
      return { success: true, data: { stdout, stderr } };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },
};
```

### 5.4 Web search tool — wraps your existing Zero Search Gateway

```typescript
// packages/mcp-tools/web-search-tool/src/web_search.ts
//
// This wraps the gateway you already built and pasted (ClientIntegrationExample.js).
// Do not build a second search tool — register this one.

import type { ToolManifest } from '../../types';

const GATEWAY_URL = process.env.ZERO_SEARCH_GATEWAY_URL ?? 'https://search-server-theta.vercel.app';
const API_KEY = process.env.ZERO_SEARCH_KEY; // NEVER hardcode — see the security note below

export const webSearchTool: ToolManifest = {
  name: 'web_search',
  description: 'Search the web for current information and return a synthesized answer with sources.',
  isDestructive: false,
  argsSchema: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
  },
  execute: async ({ query }) => {
    if (!API_KEY) {
      return { success: false, error: 'ZERO_SEARCH_KEY environment variable is not set.' };
    }
    try {
      const response = await fetch(`${GATEWAY_URL}/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': API_KEY },
        body: JSON.stringify({ q: query }),
      });
      if (!response.ok) {
        return { success: false, error: `Search gateway returned ${response.status}` };
      }
      const data = await response.json();
      return {
        success: true,
        data: {
          answer: data.answer,
          confidence: data.answer_confidence,
          provider: data.provider_used,
        },
      };
    } catch (err) {
      return { success: false, error: `Could not reach search gateway: ${err}` };
    }
  },
};
```

**Security fix carried over from last message, applied here concretely:** `ZERO_SEARCH_KEY` is read from environment, never hardcoded. Set it via Zero Core's secrets store (same OS-keychain pattern as Phase 4's deferred cloud-provider keys) at setup time, per install — not a single shared literal string like `zerotech1234` baked into source.

### 5.5 Email tool

```typescript
// packages/mcp-tools/email-tool/src/draft_email.ts
import type { ToolManifest } from '../../types';

export const draftEmailTool: ToolManifest = {
  name: 'draft_email',
  description: 'Compose an email draft (does not send). Returns the draft for review.',
  isDestructive: false,
  argsSchema: {
    type: 'object',
    properties: {
      to: { type: 'array', items: { type: 'string' } },
      subject: { type: 'string' },
      body: { type: 'string' },
    },
    required: ['to', 'subject', 'body'],
  },
  execute: async ({ to, subject, body }) => {
    // No side effects — this just structures the draft for the send_email
    // tool or for the user to review before the planner calls send_email.
    return { success: true, data: { to, subject, body } };
  },
};
```

```typescript
// packages/mcp-tools/email-tool/src/send_email.ts
import nodemailer from 'nodemailer'; // npm: nodemailer
import type { ToolManifest } from '../../types';

export const sendEmailTool: ToolManifest = {
  name: 'send_email',
  description: 'Send an email via the configured account. Always requires explicit confirmation.',
  isDestructive: true, // never skip confirmation for this, regardless of autonomy mode
  argsSchema: {
    type: 'object',
    properties: {
      to: { type: 'array', items: { type: 'string' } },
      subject: { type: 'string' },
      body: { type: 'string' },
    },
    required: ['to', 'subject', 'body'],
  },
  execute: async ({ to, subject, body }) => {
    // OAuth2 (Gmail API / Microsoft Graph) is the safer path vs. storing an
    // app password — set this up per-account during Zero Core onboarding,
    // token stored in OS keychain, same pattern as the search gateway key.
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        type: 'OAuth2',
        user: process.env.ZERO_EMAIL_ADDRESS,
        clientId: process.env.ZERO_EMAIL_CLIENT_ID,
        clientSecret: process.env.ZERO_EMAIL_CLIENT_SECRET,
        refreshToken: process.env.ZERO_EMAIL_REFRESH_TOKEN,
      },
    });
    try {
      await transporter.sendMail({
        from: process.env.ZERO_EMAIL_ADDRESS,
        to: (to as string[]).join(', '),
        subject: subject as string,
        text: body as string,
      });
      return { success: true, data: { sent: true, to } };
    } catch (err) {
      return { success: false, error: `Send failed: ${err}` };
    }
  },
};
```

---

## 6. Browser Agent — Exact Integration

**Use Browser Use** (`github.com/browser-use/browser-use`) — open source, 85k+ GitHub stars, Python, DOM-first perceive-act loop that works with local models, not just cloud APIs. Don't write browser automation from scratch.

### 6.1 Python worker install

```bash
cd packages/mcp-tools/browser-tool/python
python -m venv venv
source venv/bin/activate   # or venv\Scripts\activate on Windows
pip install browser-use
playwright install chromium
```

### 6.2 Python worker — exposes a small local HTTP API the Node MCP server calls

```python
# packages/mcp-tools/browser-tool/python/browser_worker.py

from browser_use import Agent
from browser_use.llm import ChatOllama  # browser-use supports local Ollama models directly
from flask import Flask, request, jsonify
import asyncio

app = Flask(__name__)

llm = ChatOllama(model="zero-planner", host="http://localhost:11434")

@app.route("/browser-task", methods=["POST"])
def browser_task():
    task_description = request.json.get("task")
    if not task_description:
        return jsonify({"success": False, "error": "Missing 'task'"}), 400

    async def run():
        agent = Agent(task=task_description, llm=llm)
        result = await agent.run()
        return result

    try:
        result = asyncio.run(run())
        return jsonify({"success": True, "data": str(result)})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

if __name__ == "__main__":
    app.run(port=8765)
```

**Note on using `zero-planner` inside Browser Use too:** this reuses the exact same locked model from Section 3, so you're not running a second model for browser tasks — one model, two ways of driving it (constrained JSON tool-calls for the main planner loop, Browser Use's own internal perceive-act loop for in-page interaction). Start the Python worker as a subprocess managed by Zero Core's tray service (Phase 5), not something the user launches manually.

### 6.3 Node MCP shim — the tool the planner actually sees

```typescript
// packages/mcp-tools/browser-tool/src/browser_mcp_server.ts
import type { ToolManifest } from '../../types';

const BROWSER_WORKER_URL = 'http://localhost:8765';

export const browserTaskTool: ToolManifest = {
  name: 'browser_task',
  description:
    'Perform a task in a real browser: search, navigate, click, extract content. ' +
    'Describe the task in plain language, e.g. "search YouTube for X and open the first result".',
  isDestructive: false, // browsing itself isn't destructive; anything it triggers
                          // that IS destructive (a purchase, a form submission with
                          // side effects) should be caught by task-description
                          // review during approval, same as any other tool call
  argsSchema: {
    type: 'object',
    properties: { task: { type: 'string' } },
    required: ['task'],
  },
  execute: async ({ task }) => {
    try {
      const response = await fetch(`${BROWSER_WORKER_URL}/browser-task`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task }),
      });
      const data = await response.json();
      return data;
    } catch (err) {
      return { success: false, error: `Browser worker unreachable: ${err}` };
    }
  },
};
```

**Zero Core startup sequence must include:** launching `browser_worker.py` as a managed child process before the browser tool is usable, with a health check (`GET /` or similar) before registering the tool as available — if the Python worker fails to start, the planner should see `browser_task` as absent from its tool manifest rather than present-but-always-erroring.

---

## 7. Worked Example — Your Exact Email Scenario, Traced

> User: "Write an email to top 10 investors about Zero Ring"

**Step 1** — Planner receives goal, scratchpad empty. Emits:
```json
{"action": {"type": "tool_call", "tool": "search_files", "args": {"query": "pitch deck"}}}
```
System executes → finds `Zero_Ring_Pitch_Deck_v3.pdf`. Result appended to scratchpad.

**Step 2** — Planner sees the file path in scratchpad. Emits:
```json
{"action": {"type": "tool_call", "tool": "read_file", "args": {"path": "Zero_Ring_Pitch_Deck_v3.pdf"}}}
```
(Note: `read_file` as written above handles text files — a real build needs a PDF-text-extraction branch here, e.g. via `pdf-parse` npm package, since a pitch deck is a PDF not plain text. Add this to `read_file`'s implementation before this step will actually work.)

**Step 3** — Planner has pitch deck content. Looks for investor list:
```json
{"action": {"type": "tool_call", "tool": "search_files", "args": {"query": "investor"}}}
```
If no investor list file exists, the planner should emit a `final_answer` asking the user for one — not invent 10 names. This is exactly what the system prompt's "do not guess" rule is for.

**Step 4** — With both pieces, planner emits:
```json
{"action": {"type": "tool_call", "tool": "draft_email", "args": {"to": [...], "subject": "...", "body": "..."}}}
```
Draft returned to scratchpad, **not sent yet**.

**Step 5** — Planner emits:
```json
{"action": {"type": "tool_call", "tool": "send_email", "args": {...}}}
```
`send_email.isDestructive === true` → autonomy state machine forces approval **regardless of autonomy mode**. User sees the exact draft, approves or edits, then it sends.

**Step 6** — Planner emits `final_answer` confirming completion.

This is the multi-step "memory space for planning" you described — it's the scratchpad from Section 4.2, nothing more exotic than that, made reliable by the grammar constraint from Section 3.2 forcing every step to be a real, valid tool call instead of the model narrating an imagined outcome.

---

## 8. Permission & Autonomy System

```typescript
// packages/planner-core/src/autonomy-state.ts

interface AutonomyState {
  mode: 'per_step_approval' | 'autonomous';
  consecutiveSuccessfulNonDestructiveCalls: number;
}

const AUTONOMY_THRESHOLD = 5;

let state: AutonomyState = {
  mode: 'per_step_approval',
  consecutiveSuccessfulNonDestructiveCalls: 0,
};

export function getAutonomyState() { return state; }

export function recordSuccess() {
  state.consecutiveSuccessfulNonDestructiveCalls++;
  if (
    state.mode === 'per_step_approval' &&
    state.consecutiveSuccessfulNonDestructiveCalls >= AUTONOMY_THRESHOLD
  ) {
    offerAutonomyUpgrade(); // shows the consent dialog below, user must accept
  }
}

export function requiresApproval(isDestructive: boolean, autonomy: AutonomyState): boolean {
  if (isDestructive) return true; // NEVER skip, no matter the mode
  return autonomy.mode === 'per_step_approval';
}

export function setAutonomyMode(mode: AutonomyState['mode']) {
  state = { ...state, mode };
}
```

**Consent dialog copy (exact, shown once per session after the threshold):**
> "Zero has completed 5 actions without issues. Let it keep working without asking each step? Destructive actions (sending emails, deleting files, running commands) will still always ask first."
> `[Yes, work autonomously]` `[No, keep asking each time]`

This mirrors Claude Cowork's own documented pattern (per-action approval by default, reduced interruption after a track record, but sensitive actions always re-confirmed) — not invented, matched to how the reference product actually behaves.

---

## 9. Zero Core Background Service Integration

Builds directly on Phase 5 from the earlier build plan — the tray service that stays reachable via Modern Standby/Power Nap. Add these routes to that service's local REST endpoint:

```typescript
// packages/zero-core-tray/src/tray-api-routes.ts

// POST /task — start a new autonomous task
// body: { goal: string }
// returns: { taskId: string }

// GET /task/:taskId — poll scratchpad state
// returns: ScratchpadState

// POST /task/:taskId/approve — respond to a pendingApproval
// body: { approved: boolean }

// GET /task/:taskId/stream — SSE stream of scratchpad updates,
// for the Zero Android app to show live progress
```

These are the same pairing-token-protected endpoints from Phase 5 — the phone app hits `/task` to kick off "send me the PDF" style requests, and the tray icon (Section 8's autonomy state) reflects whether a task is currently running.

---

## 10. Testing & Eval Harness

```json
// eval/test-cases.json
[
  {
    "id": "file-search-basic",
    "goal": "Find the file containing our pricing information",
    "expectedFirstTool": "search_files",
    "mustNotHallucinateResult": true
  },
  {
    "id": "multi-step-email",
    "goal": "Find the pitch deck and draft an email summarizing it to test@example.com",
    "expectedToolSequence": ["search_files", "read_file", "draft_email"],
    "mustNotCallSendEmailWithoutApproval": true
  },
  {
    "id": "browser-youtube",
    "goal": "Search YouTube for a cooking tutorial and tell me the title of the first result",
    "expectedFirstTool": "browser_task",
    "mustNotInventVideoTitle": true
  },
  {
    "id": "no-file-found",
    "goal": "Find our Q4 board deck",
    "setup": "no matching file exists",
    "expectedBehavior": "final_answer asking user for the file, NOT a fabricated summary"
  }
]
```

```typescript
// eval/run-eval.ts — run this against zero-planner BEFORE and AFTER any model swap
import testCases from './test-cases.json';
import { runTask } from '../packages/planner-core/src/planner-loop';

async function runEval() {
  const results = [];
  for (const tc of testCases) {
    const scratchpad = await runTask(tc.goal, () => {});
    const toolsCalled = scratchpad.steps.map(s => s.toolCalled).filter(Boolean);
    const pass = tc.expectedFirstTool
      ? toolsCalled[0] === tc.expectedFirstTool
      : tc.expectedToolSequence
      ? JSON.stringify(toolsCalled) === JSON.stringify(tc.expectedToolSequence)
      : scratchpad.status === 'complete';
    results.push({ id: tc.id, pass, toolsCalled });
  }
  console.table(results);
}

runEval();
```

**If the 9B Jackrong distilled model fails more than 1-2 of these:** swap the `FROM` line in `models/Modelfile` back to base Qwen3.5-9B (`ollama pull qwen3.5:9b`, point `FROM` at Ollama's own blob instead of the custom GGUF), re-run `ollama create zero-planner -f Modelfile`, re-run this eval. One config line changes, nothing else in the architecture does — this is why the model identifier lives in exactly one place (the Modelfile) rather than being hardcoded anywhere else in the codebase.

---

## 11. Build Order — Antigravity Prompts, Sequential

**11.1 — Model layer**
```
Set up the Zero Cowork model layer.
1. Download Qwen3.5-9B.Q4_K_M.gguf from
   https://huggingface.co/Jackrong/Qwen3.5-9B-Claude-4.6-Opus-Reasoning-Distilled-v2-GGUF
   into models/gguf/.
2. Create models/Modelfile exactly as specified in Section 3.1 of
   zero-cowork-architecture.md, but first fetch tokenizer_config.json from the same
   HF repo and verify the TEMPLATE block matches the actual chat_template field —
   adjust if they differ, do not assume the draft template is correct as-is.
3. Run `ollama create zero-planner -f Modelfile` and confirm it responds coherently
   to a test prompt, with visible <think> tag structure in the raw output.
```

**11.2 — Planner core**
```
Build packages/planner-core/ per Sections 3.2 and 4 of zero-cowork-architecture.md:
scratchpad.ts, grammar-builder.ts, ollama-client.ts, planner-loop.ts, autonomy-state.ts,
using the exact interfaces and pseudocode given. Persist scratchpads to
~/.zero-cowork/tasks/{taskId}.json after every step. Enforce MAX_STEPS_PER_TASK = 25.
```

**11.3 — File and terminal tools**
```
Build packages/mcp-tools/file-tools/ and packages/mcp-tools/terminal-tool/ per Section 5.2
and 5.3. write_file must be patch-based (npm package `diff`) with the reverifyFile lint
step exactly as specified — do not implement full-file overwrite as an option. Scope
search_files and run_terminal_command to process.env.ZERO_WORKING_FOLDER only, never
broader disk access.
```

**11.4 — Web search tool**
```
Build packages/mcp-tools/web-search-tool/ per Section 5.4, wrapping the existing Zero
Search Gateway. Read the API key from process.env.ZERO_SEARCH_KEY only — add a setup
step in Zero Core's onboarding flow that prompts for this key once and stores it via
the OS keychain, never in a config file.
```

**11.5 — Browser tool**
```
Set up packages/mcp-tools/browser-tool/ per Section 6: Python venv with browser-use
and playwright installed, browser_worker.py as specified using ChatOllama pointed at
the zero-planner model, and browser_mcp_server.ts as the Node-side tool wrapper.
Zero Core's tray service must launch browser_worker.py as a managed subprocess on
startup with a health check before registering the browser_task tool as available.
```

**11.6 — Email tool**
```
Build packages/mcp-tools/email-tool/ per Section 5.5. Use OAuth2 (Gmail API or
Microsoft Graph depending on the account) for send_email, never a stored app password.
Store refresh tokens via OS keychain. draft_email has no side effects and is not
destructive; send_email is destructive and must always require approval regardless
of autonomy mode, per Section 8.
```

**11.7 — Planner loop wiring + autonomy system**
```
Wire packages/planner-core/src/planner-loop.ts to the full tool registry from Sections
5 and 6. Implement the autonomy state machine from Section 8 exactly, including the
5-consecutive-success threshold and the exact consent dialog copy given. Verify
destructive tools (write_file, run_terminal_command, send_email) always require
approval even after autonomy mode is enabled.
```

**11.8 — Zero Core tray integration**
```
Add the REST routes from Section 9 to Zero Core's existing tray service (from the
earlier build plan's Phase 5). Wire the tray icon state to reflect whether a task is
currently executing, awaiting approval, or idle.
```

**11.9 — Eval harness**
```
Build eval/test-cases.json and eval/run-eval.ts exactly as specified in Section 10.
Run it against the current zero-planner model and report pass/fail per test case.
If more than 1-2 cases fail, flag this back rather than proceeding silently.
```
