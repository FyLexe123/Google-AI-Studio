import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProviderRequestPlan,
  computeDiffStats,
  filterSelectorRecentModels,
  filterSlashCommands,
  findSelectedModel,
  formatTokenCount,
  formatTokensPerSec,
  getActiveTriggerQuery,
  getModelKey,
  isProviderConnected,
  simulateTerminalCommand,
  vfsApplyDiff,
  vfsListFiles,
  vfsReadFile,
  vfsSearchFiles,
  vfsWriteFile,
} from './agentLogic';
import { INITIAL_MODELS_CATALOG, PROVIDERS_CATALOG } from '../data/providersAndModels';
import { VirtualFile } from '../types/opencode';

const TEST_FILES: VirtualFile[] = [
  {
    path: 'package.json',
    language: 'json',
    updatedAt: 1,
    content: '{\n  "name": "test-workspace",\n  "version": "1.0.0"\n}',
  },
  {
    path: 'src/core/battleArena.ts',
    language: 'typescript',
    updatedAt: 1,
    content: 'export class BattleArena {}',
  },
  {
    path: 'src/core/duelVfx.ts',
    language: 'typescript',
    updatedAt: 1,
    content: 'export class DuelVfx {}',
  },
  {
    path: 'src/chessEngine.ts',
    language: 'typescript',
    updatedAt: 1,
    content: 'export class ChessEngine {\n  private turn = "white";\n}',
  },
];

test('formatTokenCount formats tokens cleanly', () => {
  assert.equal(formatTokenCount(420), '420');
  assert.equal(formatTokenCount(3500), '3.5k');
  assert.equal(formatTokenCount(23000), '23k');
});

test('formatTokensPerSec uses Turkish comma decimal formatting', () => {
  assert.equal(formatTokensPerSec(65.5), '65,5 token/sn');
  assert.equal(formatTokensPerSec(48.3), '48,3 token/sn');
});

test('VFS read, write, diff, and search work end-to-end', () => {
  const initial = [...TEST_FILES];
  const listed = vfsListFiles(initial, 'src/core');
  assert.deepEqual(listed, ['src/core/battleArena.ts', 'src/core/duelVfx.ts']);

  const readRes = vfsReadFile(initial, 'src/chessEngine.ts', 1, 5);
  assert.equal(readRes.ok, true);
  assert.ok(readRes.content?.includes('ChessEngine'));

  const writeRes = vfsWriteFile(initial, 'src/newFile.ts', 'export const a = 1;\nexport const b = 2;');
  assert.equal(writeRes.additions, 2);
  assert.equal(writeRes.deletions, 0);

  const diffRes = vfsApplyDiff(writeRes.files, 'src/newFile.ts', 'export const a = 1;', 'export const a = 42;');
  assert.equal(diffRes.ok, true);
  assert.equal(diffRes.additions, 1);
  assert.equal(diffRes.deletions, 1);

  const searchRes = vfsSearchFiles(diffRes.files, 'const a = 42');
  assert.equal(searchRes.matches.length, 1);
  assert.equal(searchRes.matches[0].path, 'src/newFile.ts');
});

test('computeDiffStats counts added and removed lines', () => {
  const stats = computeDiffStats('a\nb\nc', 'a\nd\nc\ne');
  assert.equal(stats.additions, 2);
  assert.equal(stats.deletions, 1);
});

test('simulateTerminalCommand detects JSON/brace syntax errors on npm run build', () => {
  const okBuild = simulateTerminalCommand('npm run build', TEST_FILES, '/workspace');
  assert.equal(okBuild.exitCode, 0);

  const brokenFiles = vfsWriteFile(TEST_FILES, 'src/broken.ts', 'export function x() { return 1;').files;
  const failBuild = simulateTerminalCommand('npm run build', brokenFiles, '/workspace');
  assert.equal(failBuild.exitCode, 2);
  assert.ok(failBuild.output.includes('Parantez eşleşmiyor'));
});

test('getActiveTriggerQuery detects / and @ triggers accurately', () => {
  assert.deepEqual(getActiveTriggerQuery('/mo', 3), { trigger: '/', query: 'mo', startIndex: 0 });
  assert.deepEqual(getActiveTriggerQuery('dosyayı oku @src/main', 21), {
    trigger: '@',
    query: 'src/main',
    startIndex: 12,
  });
  assert.equal(getActiveTriggerQuery('normal metin', 12).trigger, null);
  assert.ok(filterSlashCommands('plan').some((c) => c.command === '/plan'));
});

test('findSelectedModel returns null when no model is selected and resolves provider-scoped keys', () => {
  assert.equal(findSelectedModel(INITIAL_MODELS_CATALOG, null), null);
  const gemini = INITIAL_MODELS_CATALOG.find((m) => m.id === 'gemini-2.5-flash')!;
  const found = findSelectedModel(INITIAL_MODELS_CATALOG, getModelKey(gemini));
  assert.equal(found?.id, 'gemini-2.5-flash');
  assert.equal(found?.providerId, 'gemini');

  const disabledCatalog = INITIAL_MODELS_CATALOG.map((m) =>
    getModelKey(m) === getModelKey(gemini) ? { ...m, enabled: false } : m
  );
  assert.equal(findSelectedModel(disabledCatalog, getModelKey(gemini)), null);
});

test('buildProviderRequestPlan switches actual API URL, headers, model id, and capabilities', () => {
  const geminiModel = INITIAL_MODELS_CATALOG.find((m) => m.id === 'gemini-2.5-flash')!;
  const geminiProvider = PROVIDERS_CATALOG.find((p) => p.id === 'gemini')!;
  const gemPlan = buildProviderRequestPlan({
    model: geminiModel,
    provider: geminiProvider,
    providerConfig: { providerId: 'gemini', apiKey: 'AIzaTest123', connectedAt: 1 },
    reasoningEffort: 'High',
    systemInstruction: 'sys',
    messages: [{ role: 'user', parts: [{ text: 'hi' }] }],
    toolDeclarations: [],
  });
  assert.equal(gemPlan.apiFormat, 'gemini');
  assert.ok(gemPlan.url.includes('/models/gemini-2.5-flash:streamGenerateContent'));
  assert.ok((gemPlan.body.generationConfig as Record<string, unknown>).thinkingConfig);

  const gpt41Model = INITIAL_MODELS_CATALOG.find((m) => m.providerId === 'openai' && m.id === 'gpt-4.1')!;
  const openaiProvider = PROVIDERS_CATALOG.find((p) => p.id === 'openai')!;
  const openaiPlan = buildProviderRequestPlan({
    model: gpt41Model,
    provider: openaiProvider,
    providerConfig: { providerId: 'openai', apiKey: 'sk-test-openai', connectedAt: 1 },
    reasoningEffort: 'High',
    systemInstruction: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
    toolDeclarations: [],
  });
  assert.equal(openaiPlan.apiFormat, 'openai');
  assert.equal(openaiPlan.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(openaiPlan.body.model, 'gpt-4.1');
  assert.equal(openaiPlan.headers.Authorization, 'Bearer sk-test-openai');
  // Non-reasoning model must NOT receive reasoning_effort even when UI effort is High
  assert.equal(openaiPlan.body.reasoning_effort, undefined);

  const claudeModel = INITIAL_MODELS_CATALOG.find((m) => m.providerId === 'anthropic')!;
  const anthropicProvider = PROVIDERS_CATALOG.find((p) => p.id === 'anthropic')!;
  const claudePlan = buildProviderRequestPlan({
    model: claudeModel,
    provider: anthropicProvider,
    providerConfig: { providerId: 'anthropic', apiKey: 'sk-ant-test', connectedAt: 1 },
    reasoningEffort: 'Medium',
    systemInstruction: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
    toolDeclarations: [],
  });
  assert.equal(claudePlan.apiFormat, 'anthropic');
  assert.equal(claudePlan.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(claudePlan.body.model, claudeModel.id);
  assert.equal(claudePlan.headers['x-api-key'], 'sk-ant-test');
});

test('catalog includes comprehensive web-synced providers and models', () => {
  assert.ok(PROVIDERS_CATALOG.length > 300, `Expected >300 providers, got ${PROVIDERS_CATALOG.length}`);
  assert.ok(INITIAL_MODELS_CATALOG.length > 5000, `Expected >5000 models, got ${INITIAL_MODELS_CATALOG.length}`);
  const providerIds = new Set(PROVIDERS_CATALOG.map((p) => p.id));
  for (const requiredId of [
    'openai',
    'anthropic',
    'gemini',
    'nvidia',
    'openrouter',
    'deepseek',
    'groq',
    'xai',
    'mistral',
    'cohere',
    'perplexity',
    'cerebras',
    'sambanova',
    'huggingface',
    'togetherai',
    'fireworks-ai',
    'opencode',
  ]) {
    assert.ok(providerIds.has(requiredId), `Missing expected provider: ${requiredId}`);
  }
});

test('filterSelectorRecentModels excludes unconnected models in connected tab and paid models in free tab', () => {
  const paidOpenAi = INITIAL_MODELS_CATALOG.find((m) => m.providerId === 'openai' && !m.isFree)!;
  const freeNvidia = INITIAL_MODELS_CATALOG.find((m) => m.providerId === 'nvidia' && m.isFree)!;
  const geminiModel = INITIAL_MODELS_CATALOG.find((m) => m.providerId === 'gemini')!;
  const recentKeys = [getModelKey(paidOpenAi), getModelKey(freeNvidia), getModelKey(geminiModel)];

  // Nothing connected -> Connected tab must show 0 recent models even after selecting models
  const noneConnected = filterSelectorRecentModels({
    recentModelKeys: recentKeys,
    enabledModels: INITIAL_MODELS_CATALOG,
    connectedProviders: {},
    filterMode: 'connected',
    search: '',
  });
  assert.equal(noneConnected.length, 0);

  // Only Gemini connected -> Connected tab must show only Gemini recent model
  const onlyGeminiConnected = filterSelectorRecentModels({
    recentModelKeys: recentKeys,
    enabledModels: INITIAL_MODELS_CATALOG,
    connectedProviders: {
      gemini: { providerId: 'gemini', apiKey: 'AIzaValidKey', connectedAt: 1 },
      openai: { providerId: 'openai', apiKey: '   ', connectedAt: 1 },
    },
    filterMode: 'connected',
    search: '',
  });
  assert.equal(onlyGeminiConnected.length, 1);
  assert.equal(onlyGeminiConnected[0].providerId, 'gemini');
  assert.equal(isProviderConnected({ openai: { providerId: 'openai', apiKey: '   ', connectedAt: 1 } }, 'openai'), false);

  // Free tab -> excludes paid models from recent list
  const freeRecent = filterSelectorRecentModels({
    recentModelKeys: recentKeys,
    enabledModels: INITIAL_MODELS_CATALOG,
    connectedProviders: {},
    filterMode: 'free',
    search: '',
  });
  assert.ok(freeRecent.every((m) => m.isFree));
  assert.ok(!freeRecent.some((m) => getModelKey(m) === getModelKey(paidOpenAi)));
});

