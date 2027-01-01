import {
  ChatSession,
  FileCheckpoint,
  InstalledIntegration,
  OrchestratorWorker,
} from '../types/opencode';
import {
  isDeviceFolderWritable,
  readFromDeviceFolder,
  writeToDeviceFolder,
} from './deviceFolder';

export const WORKSPACE_DB_PATH = '.opencode/workspace_db.json';

export interface WorkspaceDbPayload {
  version: 1;
  updatedAt: number;
  workspaceName: string;
  sessions: ChatSession[];
  activeSessionId: string | null;
  undoStack: FileCheckpoint[];
  redoStack: FileCheckpoint[];
  installedIntegrations: InstalledIntegration[];
  projectMemoryMarkdown: string;
  orchestratorConfig: {
    autoRouterEnabled: boolean;
    workers: OrchestratorWorker[];
  };
}

let writeQueue: Promise<boolean> = Promise.resolve(true);

function sanitizeSessionsForDisk(sessions: ChatSession[]): ChatSession[] {
  return sessions.slice(0, 40).map((session) => ({
    ...session,
    isRunning: false,
    messages: session.messages.map((msg) => ({
      ...msg,
      isStreaming: false,
      subAgents: msg.subAgents?.map((sub) => ({
        ...sub,
        status: sub.status === 'running' ? 'stopped' : sub.status,
      })),
    })),
  }));
}

export async function loadWorkspaceDbFromFolder(): Promise<WorkspaceDbPayload | null> {
  if (!isDeviceFolderWritable()) return null;
  try {
    const raw = await readFromDeviceFolder(WORKSPACE_DB_PATH);
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceDbPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      workspaceName: typeof parsed.workspaceName === 'string' ? parsed.workspaceName : '',
      sessions: Array.isArray(parsed.sessions) ? sanitizeSessionsForDisk(parsed.sessions) : [],
      activeSessionId:
        typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : null,
      undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack.slice(-25) : [],
      redoStack: Array.isArray(parsed.redoStack) ? parsed.redoStack.slice(-25) : [],
      installedIntegrations: Array.isArray(parsed.installedIntegrations)
        ? parsed.installedIntegrations
        : [],
      projectMemoryMarkdown:
        typeof parsed.projectMemoryMarkdown === 'string' ? parsed.projectMemoryMarkdown : '',
      orchestratorConfig: {
        autoRouterEnabled:
          parsed.orchestratorConfig?.autoRouterEnabled !== undefined
            ? Boolean(parsed.orchestratorConfig.autoRouterEnabled)
            : true,
        workers: Array.isArray(parsed.orchestratorConfig?.workers)
          ? parsed.orchestratorConfig.workers.map((w) => ({
              ...w,
              enabled: w.enabled !== false,
              status: 'waiting',
            }))
          : [],
      },
    };
  } catch {
    return null;
  }
}

export function saveWorkspaceDbToFolder(payload: WorkspaceDbPayload): Promise<boolean> {
  if (!isDeviceFolderWritable()) return Promise.resolve(false);
  const sanitized: WorkspaceDbPayload = {
    version: 1,
    updatedAt: Date.now(),
    workspaceName: payload.workspaceName,
    sessions: sanitizeSessionsForDisk(payload.sessions),
    activeSessionId: payload.activeSessionId,
    undoStack: payload.undoStack.slice(-25),
    redoStack: payload.redoStack.slice(-25),
    installedIntegrations: payload.installedIntegrations,
    projectMemoryMarkdown: payload.projectMemoryMarkdown,
    orchestratorConfig: {
      autoRouterEnabled: payload.orchestratorConfig.autoRouterEnabled,
      workers: payload.orchestratorConfig.workers.map((w) => ({
        ...w,
        status: 'waiting',
      })),
    },
  };

  const json = JSON.stringify(sanitized, null, 2);
  writeQueue = writeQueue
    .catch(() => false)
    .then(async () => {
      if (!isDeviceFolderWritable()) return false;
      try {
        return await writeToDeviceFolder(WORKSPACE_DB_PATH, json);
      } catch {
        return false;
      }
    });
  return writeQueue;
}
