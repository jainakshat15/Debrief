import 'server-only';
import { Resend } from 'resend';
import { getEnv } from '@/lib/env';
import { external, isAppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  renderEmail,
  renderEmailFromUnknown,
  type EmailTemplateName,
  type EmailTemplates,
  type RenderedEmail,
} from './templates';

export {
  EMAIL_TEMPLATE_NAMES,
  EMAIL_TEMPLATE_SCHEMAS,
  renderEmail,
  type EmailTemplateName,
  type EmailTemplates,
} from './templates';

export interface SendEmailInput<K extends EmailTemplateName> {
  to: string | string[];
  template: K;
  data: EmailTemplates[K];
  replyTo?: string;
  /** Provider-side idempotency key (Resend), e.g. "notification:<id>". */
  idempotencyKey?: string;
  tags?: Record<string, string>;
}

export interface SentEmail {
  id: string;
  provider: 'resend' | 'console';
}

export interface OutboxEntry extends RenderedEmail {
  to: string[];
  template: EmailTemplateName;
  at: Date;
}

interface EmailProvider {
  send(
    message: RenderedEmail & { to: string[]; from: string; replyTo?: string; idempotencyKey?: string },
  ): Promise<string>;
}

// In-memory record of console-sent emails (dev inspection and tests).
const outbox: OutboxEntry[] = [];
const MAX_OUTBOX = 200;

export function getOutbox(): readonly OutboxEntry[] {
  return outbox;
}

export function clearOutbox(): void {
  outbox.length = 0;
}

function consoleProvider(): EmailProvider {
  return {
    async send(message) {
      const env = getEnv();
      // Development only: print the text body so links (verification, invites) are usable without a mail server.
      if (!env.isProd && !env.isTest) {
        logger.info({ subject: message.subject, text: message.text }, 'email (console provider)');
      }
      return `console_${Date.now()}`;
    },
  };
}

let resendClient: Resend | null = null;

function resendProvider(apiKey: string): EmailProvider {
  resendClient ??= new Resend(apiKey);
  const client = resendClient;
  return {
    async send(message) {
      const { data, error } = await client.emails.send(
        {
          from: message.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        },
        message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : undefined,
      );
      if (error || !data) {
        throw external('email', error ?? new Error('Resend returned no data'), {
          message: 'Email could not be sent. Please try again shortly.',
        });
      }
      return data.id;
    },
  };
}

function provider(): { name: 'resend' | 'console'; impl: EmailProvider } {
  const env = getEnv();
  if (env.email.provider === 'resend' && env.email.apiKey) {
    return { name: 'resend', impl: resendProvider(env.email.apiKey) };
  }
  return { name: 'console', impl: consoleProvider() };
}

/** Renders a template and sends it. Throws EXTERNAL_SERVICE('email') on provider failure. */
export async function sendEmail<K extends EmailTemplateName>(input: SendEmailInput<K>): Promise<SentEmail> {
  return deliver(renderEmail(input.template, input.data), input);
}

/** Like `sendEmail` but validates `data` against the template schema first (for job payloads). */
export async function sendEmailUnchecked(input: {
  to: string | string[];
  template: EmailTemplateName;
  data: unknown;
  replyTo?: string;
  idempotencyKey?: string;
}): Promise<SentEmail> {
  return deliver(renderEmailFromUnknown(input.template, input.data), input);
}

async function deliver(
  rendered: RenderedEmail,
  input: { to: string | string[]; template: EmailTemplateName; replyTo?: string; idempotencyKey?: string },
): Promise<SentEmail> {
  const env = getEnv();
  const to = Array.isArray(input.to) ? input.to : [input.to];
  if (to.length === 0) throw new RangeError('sendEmail: no recipients');
  const { name, impl } = provider();
  try {
    const id = await impl.send({
      ...rendered,
      to,
      from: env.email.from,
      replyTo: input.replyTo,
      idempotencyKey: input.idempotencyKey,
    });
    if (name === 'console') {
      outbox.push({ ...rendered, to, template: input.template, at: new Date() });
      if (outbox.length > MAX_OUTBOX) outbox.shift();
    }
    logger.debug(
      { template: input.template, provider: name, emailId: id, recipients: to.length },
      'email sent',
    );
    return { id, provider: name };
  } catch (error) {
    logger.error({ template: input.template, provider: name, err: error }, 'email failed');
    if (isAppError(error)) throw error;
    throw external('email', error);
  }
}
