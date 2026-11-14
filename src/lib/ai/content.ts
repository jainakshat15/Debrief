import { AppError } from '@/lib/errors';
import type { AiContentPart, AiUserContent } from './types';

/** Image types models accept as `image_url` parts. */
export const AI_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type AiImageMime = (typeof AI_IMAGE_MIME_TYPES)[number];

export function isAiImageMime(mime: string): mime is AiImageMime {
  return (AI_IMAGE_MIME_TYPES as readonly string[]).includes(mime);
}

/** `data:<mime>;base64,<…>` for inline attachments. */
export function toDataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

/** An image part from bytes (or pass `{ type: 'image', url }` for an https URL). */
export function imagePart(mime: AiImageMime, bytes: Uint8Array): AiContentPart {
  return { type: 'image', url: toDataUrl(mime, bytes) };
}

/** A PDF part from bytes. */
export function pdfPart(filename: string, bytes: Uint8Array): AiContentPart {
  return { type: 'file', filename, data: toDataUrl('application/pdf', bytes) };
}

/** The text of a message's content (parts: the text parts joined; attachments are skipped). */
export function contentText(content: AiUserContent): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is Extract<AiContentPart, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join('\n');
}

const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
const PDF_DATA_URL = /^data:application\/pdf;base64,[A-Za-z0-9+/]+=*$/;

/** Throws INTERNAL for malformed parts (a programming error in the calling feature, never user input). */
export function assertValidContent(content: AiUserContent): void {
  if (typeof content === 'string') return;
  if (content.length === 0) throw new AppError('INTERNAL', { message: 'AI message with no content parts.' });
  for (const part of content) {
    switch (part.type) {
      case 'text':
        break;
      case 'image':
        if (!part.url.startsWith('https://') && !IMAGE_DATA_URL.test(part.url)) {
          throw new AppError('INTERNAL', {
            message: 'AI image part must be an https URL or a base64 image data URL.',
          });
        }
        break;
      case 'file':
        if (!PDF_DATA_URL.test(part.data)) {
          throw new AppError('INTERNAL', { message: 'AI file part must be a base64 PDF data URL.' });
        }
        if (!part.filename.trim())
          throw new AppError('INTERNAL', { message: 'AI file part needs a filename.' });
        break;
    }
  }
}
