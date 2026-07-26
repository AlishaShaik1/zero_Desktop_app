import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export interface ScratchpadStep {
  stepNumber: number;
  timestamp: string;
  toolCalled: string | null;
  args: Record<string, unknown> | null;
  result: { success: boolean; data?: unknown; error?: string } | null;
}

export interface ScratchpadState {
  taskId: string;
  goal: string;
  status: 'planning' | 'awaiting_approval' | 'executing' | 'complete' | 'failed';
  steps: ScratchpadStep[];
  pendingApproval: { tool: string; args: Record<string, unknown>; isDestructive: boolean } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Creates a fresh ScratchpadState for a new task.
 */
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

/**
 * Immutably appends a step to the ScratchpadState.
 */
export function appendStep(state: ScratchpadState, step: ScratchpadStep): ScratchpadState {
  return {
    ...state,
    steps: [...state.steps, step],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Helper to get the path where a scratchpad is persisted.
 */
function getScratchpadPath(taskId: string): string {
  const baseDir = path.join(os.homedir(), '.zero-cowork', 'tasks');
  return path.join(baseDir, `${taskId}.json`);
}

/**
 * Writes the scratchpad to disk at ~/.zero-cowork/tasks/{taskId}.json
 */
export async function persistScratchpad(state: ScratchpadState): Promise<void> {
  const filePath = getScratchpadPath(state.taskId);
  const dirPath = path.dirname(filePath);
  
  await fs.mkdir(dirPath, { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(state, null, 2), 'utf8');
}

/**
 * Reads a scratchpad from disk to recover a crashed session.
 */
export async function resumeScratchpad(taskId: string): Promise<ScratchpadState> {
  const filePath = getScratchpadPath(taskId);
  const data = await fs.readFile(filePath, 'utf8');
  return JSON.parse(data) as ScratchpadState;
}
