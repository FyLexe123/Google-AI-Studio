import { AppPreferences, ChatSession, VirtualFile } from '../types/opencode';

export const DEFAULT_PREFERENCES: AppPreferences = {
  layoutStyle: 'sidebar',
  language: 'tr',
  newSessionStart: 'last_project',
  autoAcceptTraces: false,
  followUpBehavior: 'redirect',
  keepPanelOpenAcrossSessions: true,
  spellCheck: false,
  continueInBackground: true,
  showTimestamps: true,
  compactMode: false,
  colorScheme: 'dark',
  theme: 'amoled',
  uiFont: 'Inter',
  codeFont: 'JetBrains Mono',
  zoomPercent: 100,
  reducedMotion: false,
  notifyAgentDone: true,
  notifyPermissions: true,
  notifyQuestions: true,
  notifyErrors: true,
  messagePreviews: true,
  executionEnvironment: 'sandbox',
  localBridgeUrl: 'http://127.0.0.1:3456',
  modelSwitchMode: 'ask',
  titleModelId: 'auto',
  experimentalMcpApps: false,
  experimentalCodeModeTimeline: true,
  experimentalModelRoles: true,
  experimentalSources: true,
  experimentalUnifiedSearch: false,
  extensions: {
    filesystem: true,
    terminal: true,
    subagents: true,
    git_mcp: false,
    github_download: false,
  },
  pairingRemoteAccess: false,
};

export const INITIAL_VIRTUAL_FILES: VirtualFile[] = [];

export const SEEDED_SESSIONS: ChatSession[] = [];
