import { z } from 'zod';
import { layout, textVersion, type EmailSection, type RenderedEmail } from './layout';

/** Template name → data schema. Add a template here and a renderer below. */
export const EMAIL_TEMPLATE_SCHEMAS = {
  'verify-email': z.object({ name: z.string(), url: z.string().url() }),
  'reset-password': z.object({ name: z.string(), url: z.string().url() }),
  'invite-batch': z.object({
    inviterName: z.string(),
    batchName: z.string(),
    workspaceName: z.string(),
    url: z.string().url(),
    message: z.string().optional(),
  }),
  'invite-institute': z.object({
    inviterName: z.string(),
    workspaceName: z.string(),
    role: z.string(),
    url: z.string().url(),
    message: z.string().optional(),
  }),
  notification: z.object({
    title: z.string(),
    body: z.string().optional(),
    actionLabel: z.string().optional(),
    url: z.string().url().optional(),
  }),
  /** Multi-section email (daily digest): an intro line, then titled lists of items, then one button. */
  digest: z.object({
    subject: z.string(),
    heading: z.string(),
    intro: z.string().optional(),
    sections: z
      .array(
        z.object({
          heading: z.string(),
          items: z.array(z.object({ text: z.string(), url: z.string().url().optional() })).min(1).max(20),
          more: z.string().optional(),
        }),
      )
      .min(1)
      .max(12),
    actionLabel: z.string().optional(),
    url: z.string().url().optional(),
    footer: z.string().optional(),
  }),
} as const;

export type EmailTemplateName = keyof typeof EMAIL_TEMPLATE_SCHEMAS;
export type EmailTemplates = { [K in EmailTemplateName]: z.infer<(typeof EMAIL_TEMPLATE_SCHEMAS)[K]> };
export const EMAIL_TEMPLATE_NAMES = Object.keys(EMAIL_TEMPLATE_SCHEMAS) as [
  EmailTemplateName,
  ...EmailTemplateName[],
];

type Renderers = { [K in EmailTemplateName]: (data: EmailTemplates[K]) => RenderedEmail };

function render(
  subject: string,
  heading: string,
  paragraphs: string[],
  action?: { label: string; url: string },
  footer?: string,
  sections: EmailSection[] = [],
): RenderedEmail {
  return {
    subject,
    html: layout({ preheader: paragraphs[0] ?? heading, heading, paragraphs, sections, action, footer }),
    text: textVersion(heading, paragraphs, action, sections),
  };
}

export const renderers: Renderers = {
  'verify-email': ({ name, url }) =>
    render(
      'Confirm your email for Debrief',
      `Hi ${name}, confirm your email`,
      ['Confirm your email address to finish setting up your Debrief account. The link expires in 1 hour.'],
      { label: 'Confirm email', url },
      "If you didn't create a Debrief account, you can ignore this email.",
    ),
  'reset-password': ({ name, url }) =>
    render(
      'Reset your Debrief password',
      `Hi ${name}, reset your password`,
      ['Someone asked to reset the password for your Debrief account. The link expires in 1 hour.'],
      { label: 'Choose a new password', url },
      "If you didn't ask for this, you can ignore this email. Your password won't change.",
    ),
  'invite-batch': ({ inviterName, batchName, workspaceName, url, message }) =>
    render(
      `${inviterName} invited you to ${batchName}`,
      `Join ${batchName} on Debrief`,
      [
        `${inviterName} invited you to join ${batchName} at ${workspaceName}.`,
        ...(message ? [`“${message}”`] : []),
        'You will see your classes, recordings, notes and work in one place.',
      ],
      { label: `Join ${batchName}`, url },
    ),
  'invite-institute': ({ inviterName, workspaceName, role, url, message }) =>
    render(
      `${inviterName} invited you to ${workspaceName}`,
      `Join ${workspaceName} on Debrief`,
      [
        `${inviterName} invited you to join ${workspaceName} as ${role}.`,
        ...(message ? [`“${message}”`] : []),
      ],
      { label: `Join ${workspaceName}`, url },
    ),
  notification: ({ title, body, actionLabel, url }) =>
    render(title, title, body ? [body] : [], url ? { label: actionLabel ?? 'Open Debrief', url } : undefined),
  digest: ({ subject, heading, intro, sections, actionLabel, url, footer }) =>
    render(
      subject,
      heading,
      intro ? [intro] : [],
      url ? { label: actionLabel ?? 'Open Debrief', url } : undefined,
      footer,
      sections,
    ),
};

export function renderEmail<K extends EmailTemplateName>(
  template: K,
  data: EmailTemplates[K],
): RenderedEmail {
  const renderer = renderers[template] as (d: EmailTemplates[K]) => RenderedEmail;
  return renderer(data);
}

/** Validates untyped template data (e.g. from a job payload) and renders it. */
export function renderEmailFromUnknown(template: EmailTemplateName, data: unknown): RenderedEmail {
  const parsed = EMAIL_TEMPLATE_SCHEMAS[template].parse(data);
  return (renderers[template] as (d: typeof parsed) => RenderedEmail)(parsed);
}

export type { RenderedEmail };
