'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { CLOUD_PROVIDER_KEYS } from '@/lib/ai/cloud';
import {
  connectCloudAi,
  pauseOwnAi,
  removeAiConnection,
  useAiConnection as switchTo,
} from '../server/ai-connections';

const provider = z.enum([...CLOUD_PROVIDER_KEYS, 'local']);

/** Checks the key with the company, saves it encrypted and starts using it. */
export const connectCloudAiAction = defineAction({
  name: '_platform.connect_cloud_ai',
  auth: 'teacher',
  input: z.object({
    provider: z.enum(CLOUD_PROVIDER_KEYS),
    model: z
      .string()
      .trim()
      .regex(/^[\w.:/@-]{1,120}$/, 'Copy the model’s name exactly as the company writes it'),
    apiKey: z
      .string()
      .trim()
      .max(400, 'That’s too long for a key')
      .regex(/^[\x21-\x7e]*$/, 'A key has no spaces. Copy it again.')
      .nullish(),
  }),
  handler: async (input, ctx) => {
    await connectCloudAi(ctx.userId, input);
    return { ok: true };
  },
});

export const switchAiAction = defineAction({
  name: '_platform.switch_ai',
  auth: 'teacher',
  input: z.object({ provider: provider.nullable() }),
  handler: async (input, ctx) => {
    if (input.provider) await switchTo(ctx.userId, input.provider);
    else await pauseOwnAi(ctx.userId);
    return { ok: true };
  },
});

export const removeAiAction = defineAction({
  name: '_platform.remove_ai',
  auth: 'teacher',
  input: z.object({ provider }),
  handler: async (input, ctx) => {
    await removeAiConnection(ctx.userId, input.provider);
    return { ok: true };
  },
});
