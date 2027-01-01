import { AppPreferences, ChatSession, VirtualFile } from '../types/opencode';
import { DEFAULT_SHORTCUTS } from './providersAndModels';

export const DEFAULT_PREFERENCES: AppPreferences = {
  layoutStyle: 'sidebar',
  language: 'tr',
  autoAcceptTraces: false,
  autoRouterEnabled: true,
  autoEffortEnabled: true,
  followUpBehavior: 'redirect',
  keepPanelOpenAcrossSessions: true,
  spellCheck: false,
  continueInBackground: true,
  showTimestamps: true,
  compactMode: false,
  density: 'normal',
  fontSizeScale: 'md',
  colorScheme: 'dark',
  theme: 'amoled',
  uiFont: 'Inter',
  codeFont: 'JetBrains Mono',
  reducedMotion: false,
  liquidGlassMode: 'full',
  notifyAgentDone: true,
  notifyPermissions: true,
  notifyQuestions: true,
  notifyErrors: true,
  messagePreviews: true,
  hapticEnabled: true,
  soundEnabled: false,
  shortcuts: { ...DEFAULT_SHORTCUTS },
  executionEnvironment: 'sandbox',
  localBridgeUrl: 'http://127.0.0.1:3456',
  modelSwitchMode: 'ask',
  titleModelId: 'auto',
  experimentalCodeMode: true,
  experimentalCodeModeTimeline: true,
  extensions: {
    filesystem: true,
    terminal: true,
    subagents: true,
    git_mcp: false,
    github_download: false,
  },
};

export const INITIAL_VIRTUAL_FILES: VirtualFile[] = [];

export const SEEDED_SESSIONS: ChatSession[] = [];
