import 'server-only';

export {
  ai,
  aiCallerForPlatform,
  aiCallerForTeacher,
  extractJson,
  generateObject,
  generateText,
  parseToolArguments,
  setAiPreCallGuard,
  setAiProviderForTests,
  streamText,
  toolSpec,
  toSSE,
  type AiCallOptions,
  type AiCaller,
  type AiObjectResult,
  type AiPreCallGuard,
  type AiStream,
  type AiStreamEvent,
  type AiTextResult,
  type AiTool,
} from './gateway';
export {
  AI_TASK_KINDS,
  DEFAULT_AI_TIERS,
  DEFAULT_TIER_KEY,
  effectiveTier,
  invalidateAiTierCache,
  loadAiTiers,
  mergeTiers,
  modelFor,
  resolveTeacherAiTier,
  type AiTaskKind,
  type AiTier,
} from './tiers';
export {
  clearAiFixtures,
  getFakeAiRequests,
  registerAiFixture,
  sampleFromSchema,
  type FakeFixture,
  type FakeResponse,
} from './fake';
export { defineAssistantTool, type AssistantTool } from './tools';
export type { AiMessage, AiToolCall, ProviderUsage } from './types';
