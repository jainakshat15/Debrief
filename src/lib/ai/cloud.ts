/**
 * AI companies a teacher can connect with their own key. Checked against each company's documentation on 2026-12-31;
 * model names change often, so teachers can also type another one. Shown in Settings → AI; no secrets, safe anywhere.
 */

/**
 * Whether teachers can connect a cloud AI. Off for now: it will come with paid packs. While it is off, nothing on the
 * website or in the app mentions it, keys can't be connected, and a key saved earlier isn't used.
 */
export const CLOUD_AI_OFFERED: boolean = false;

export interface CloudModel {
  id: string;
  name: string;
  note: string;
}

export interface CloudProvider {
  name: string;
  summary: string;
  tags: readonly string[];
  /** What it costs to begin. */
  cost: string;
  /** What the company may do with what is sent to it. */
  privacy: string;
  keyUrl: string;
  steps: readonly string[];
  /** The first one is the default. */
  models: readonly CloudModel[];
  baseUrl: string;
  dialect: Dialect;
}

/** How a company's API differs from the usual chat format. */
export interface Dialect {
  api: 'chat' | 'anthropic';
  tokens?: 'max_tokens' | 'max_completion_tokens';
  /** `object`: only "some JSON"; the shape goes in the prompt. */
  json?: 'schema' | 'object';
  temperature?: boolean;
  /** Models that think first use up part of the answer's length. */
  spareTokens?: number;
  /** The most one answer may be on the smallest plan. */
  maxTokens?: number;
  streamUsage?: boolean;
  body?: Readonly<Record<string, unknown>>;
  /** Only with a JSON answer. */
  jsonBody?: Readonly<Record<string, unknown>>;
  /** Tool calls need a signature; this stands in for calls another model made. */
  toolSignature?: boolean;
}

export const CLOUD_PROVIDERS = {
  gemini: {
    name: 'Google Gemini',
    summary: 'The easiest free start: a Google account is enough, no card needed.',
    tags: ['Free plan', 'Reads images'],
    cost: 'Free to start, with daily limits',
    privacy: 'On the free plan Google may use what you send to improve its products. On the paid plan it doesn’t.',
    keyUrl: 'https://aistudio.google.com/apikey',
    steps: ['Sign in with a Google account.', 'Press “Create API key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', note: 'Fast, on the free plan' },
      { id: 'gemini-helium', name: 'Gemini Helium', note: 'Better writing, on the free plan' },
      { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', note: 'Best quality, paid plan only' },
    ],
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    dialect: {
      api: 'chat',
      json: 'schema',
      temperature: false,
      spareTokens: 4000,
      streamUsage: true,
      body: { reasoning_effort: 'low' },
      toolSignature: true,
    },
  },
  openai: {
    name: 'OpenAI (ChatGPT)',
    summary: 'The company behind ChatGPT. Very low cost per class with Luna.',
    tags: ['Popular', 'Low cost', 'Reads images'],
    cost: 'Pay as you go, from $5 of credit. A ChatGPT subscription doesn’t include it.',
    privacy: 'What you send isn’t used for training unless you allow it.',
    keyUrl: 'https://platform.openai.com/settings/organization/api-keys',
    steps: ['Sign in and add credit under Billing.', 'Press “Create new secret key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'gpt-6-luna', name: 'GPT-6 Luna', note: 'Fast and cheap' },
      { id: 'gpt-6-sol', name: 'GPT-6 Sol', note: 'Best quality' },
    ],
    baseUrl: 'https://api.openai.com/v1',
    // Tools only work with thinking off in this API.
    dialect: {
      api: 'chat',
      tokens: 'max_completion_tokens',
      json: 'schema',
      temperature: true,
      streamUsage: true,
      body: { reasoning_effort: 'none' },
    },
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    summary: 'Clear, careful writing. Haiku is low cost, Sonnet and Opus write best.',
    tags: ['Best writing', 'Low cost', 'Reads images'],
    cost: 'Pay as you go. A Claude subscription doesn’t include it.',
    privacy: 'What you send isn’t used for training unless you allow it.',
    keyUrl: 'https://platform.claude.com/settings/keys',
    steps: [
      'Sign in and add credit under Billing.',
      'Press “Create key” and choose one workspace.',
      'Copy the key and paste it here.',
    ],
    models: [
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'Fast and cheap' },
      { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', note: 'Better writing' },
      { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', note: 'Best quality' },
    ],
    baseUrl: 'https://api.anthropic.com/v1',
    dialect: { api: 'anthropic', temperature: false, spareTokens: 4000 },
  },
  sarvam: {
    name: 'Sarvam AI',
    summary: 'Made in India for Hindi, Hinglish and other Indian languages. Paid in rupees.',
    tags: ['Hindi and Hinglish', 'Pay in ₹', 'Free credit'],
    cost: '₹100 of free credit, then pay as you go',
    privacy: 'Their policy says your text is used for training only with your consent.',
    keyUrl: 'https://indus.sarvam.ai/key-management',
    steps: ['Sign in or make an account.', 'Create an API key.', 'Copy the key and paste it here.'],
    models: [
      { id: 'glm5.3-flash', name: 'GLM 5.3 Flash', note: 'Good for long summaries' },
      { id: 'sarvam-105b', name: 'Sarvam 105B', note: 'Best Hindi, shorter answers' },
      { id: 'glm5.3', name: 'GLM 5.3', note: 'Best quality, costs more' },
    ],
    baseUrl: 'https://api.sarvam.ai/v2',
    dialect: {
      api: 'chat',
      json: 'schema',
      temperature: true,
      maxTokens: 4096,
      streamUsage: true,
      jsonBody: { reasoning_effort: null },
    },
  },
  openrouter: {
    name: 'OpenRouter',
    summary: 'One key for models of many companies. Good if you like to compare.',
    tags: ['Many models', 'Some free models'],
    cost: 'Pay as you go. A few models are free with a small daily limit.',
    privacy: 'Depends on the model you choose. Free ones may use what you send.',
    keyUrl: 'https://openrouter.ai/settings/keys',
    steps: ['Sign in or make an account.', 'Add credit, then press “Create key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', note: 'Fast and cheap' },
      { id: 'google/gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', note: 'Fast' },
      { id: 'anthropic/claude-sonnet-5.6', name: 'Claude Sonnet 5.6', note: 'Best quality' },
    ],
    baseUrl: 'https://openrouter.ai/api/v1',
    dialect: {
      api: 'chat',
      json: 'schema',
      temperature: true,
      spareTokens: 2000,
      jsonBody: { provider: { require_parameters: true } },
    },
  },
  deepseek: {
    name: 'DeepSeek',
    summary: 'Good answers at a very low price. Costs double during the Indian morning and afternoon.',
    tags: ['Low cost'],
    cost: 'Pay as you go',
    privacy: 'Their policy allows using what you send for training. You can opt out.',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    steps: ['Sign in and top up your balance.', 'Press “Create new API key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'deepseek-flash', name: 'DeepSeek Flash', note: 'Fast and cheap' },
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', note: 'Best quality' },
    ],
    baseUrl: 'https://api.deepseek.com',
    dialect: { api: 'chat', json: 'object', temperature: true, streamUsage: true, body: { thinking: { type: 'disabled' } } },
  },
  groq: {
    name: 'Groq',
    summary: 'The fastest answers. The free plan is too small for whole classes.',
    tags: ['Very fast'],
    cost: 'Pay as you go. The free plan only suits short questions.',
    privacy: 'What you send isn’t used for training.',
    keyUrl: 'https://console.groq.com/keys',
    steps: ['Sign in or make an account.', 'Press “Create API Key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B', note: 'Best quality' },
      { id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B', note: 'Cheapest' },
    ],
    baseUrl: 'https://api.groq.com/openai/v1',
    dialect: {
      api: 'chat',
      tokens: 'max_completion_tokens',
      json: 'schema',
      temperature: true,
      spareTokens: 2000,
      body: { reasoning_effort: 'low' },
    },
  },
  mistral: {
    name: 'Mistral',
    summary: 'A European company with good, low-cost models.',
    tags: ['Low cost', 'Reads images'],
    cost: 'Pay as you go. The free plan doesn’t work with Debrief.',
    privacy: 'You can opt out of training in their settings.',
    keyUrl: 'https://console.mistral.ai/api-keys',
    steps: ['Sign in and turn on billing.', 'Press “Create new key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'mistral-small-2603', name: 'Mistral Small', note: 'Fast and cheap' },
      { id: 'mistral-large-4-0', name: 'Mistral Large 4', note: 'Best quality' },
    ],
    baseUrl: 'https://api.mistral.ai/v1',
    dialect: { api: 'chat', json: 'schema', temperature: true, spareTokens: 2000 },
  },
  xai: {
    name: 'xAI (Grok)',
    summary: 'The Grok models. They read very long classes in one go.',
    tags: ['Reads images'],
    cost: 'Pay as you go',
    privacy: 'What you send isn’t used for training.',
    keyUrl: 'https://console.x.ai/team/default/api-keys',
    steps: ['Sign in and add credit.', 'Press “Create API key”.', 'Copy the key and paste it here.'],
    models: [
      { id: 'grok-4.3', name: 'Grok 4.3', note: 'Lower cost' },
      { id: 'grok-4.7', name: 'Grok 4.7', note: 'Best quality' },
    ],
    baseUrl: 'https://api.x.ai/v1',
    dialect: { api: 'chat', json: 'schema', temperature: true, spareTokens: 4000, streamUsage: true },
  },
  moonshot: {
    name: 'Moonshot (Kimi)',
    summary: 'The Kimi models: strong at long texts, at a fair price.',
    tags: ['Low cost', 'Reads images'],
    cost: 'Pay as you go, from $1',
    privacy: 'Their terms allow using what you send to improve their service.',
    keyUrl: 'https://platform.kimi.ai/console/api-keys',
    steps: ['Sign in and add credit.', 'Create an API key.', 'Copy the key and paste it here.'],
    models: [
      { id: 'kimi-k3.2-flash', name: 'Kimi K3.2 Flash', note: 'Fast and cheap' },
      { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro', note: 'Best quality' },
    ],
    baseUrl: 'https://api.moonshot.ai/v1',
    dialect: {
      api: 'chat',
      tokens: 'max_completion_tokens',
      json: 'schema',
      temperature: false,
      spareTokens: 4000,
      streamUsage: true,
      body: { reasoning_effort: 'low' },
    },
  },
} as const satisfies Record<string, CloudProvider>;

export type CloudProviderKey = keyof typeof CLOUD_PROVIDERS;
export const CLOUD_PROVIDER_KEYS = Object.keys(CLOUD_PROVIDERS) as [CloudProviderKey, ...CloudProviderKey[]];
export const isCloudProvider = (key: string): key is CloudProviderKey => Object.hasOwn(CLOUD_PROVIDERS, key);
export const cloudProvider = (key: CloudProviderKey): CloudProvider => CLOUD_PROVIDERS[key];

/** A model's name for people: from the list above, or the id the teacher typed. */
export function cloudModelName(provider: CloudProviderKey, model: string): string {
  return cloudProvider(provider).models.find((m) => m.id === model)?.name ?? model;
}
