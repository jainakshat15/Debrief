import { z } from 'zod';
import { FILE_PURPOSES } from '@/db/schema';
import { isFeatureKey } from '@/lib/features/keys';
import { defineRoute } from '@/lib/routes';
import { assertCanUploadTo, createFileRecord } from '@/lib/storage';
import { zId } from '@/lib/validation';

const body = z.object({
  orgId: zId('org').nullable(),
  filename: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(127),
  sizeBytes: z.number().int().positive(),
  purpose: z.enum(FILE_PURPOSES),
  /** Feature that will own the file (must be a feature key). */
  feature: z.string().refine(isFeatureKey, 'Unknown feature').nullable().optional(),
});

/**
 * Step 1 of an upload: creates a `pending` file row and returns a presigned PUT URL.
 * The browser PUTs the bytes, then calls PATCH /api/files/[id] to confirm.
 */
export const POST = defineRoute({
  name: 'platform.files_upload_url',
  auth: 'user',
  body,
  handler: async ({ body: input, ctx }) => {
    assertCanUploadTo(ctx.viewer, input.orgId, input.purpose);
    const created = await createFileRecord({
      orgId: input.orgId,
      ownerId: ctx.userId,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      purpose: input.purpose,
      feature: input.feature ?? null,
    });
    return {
      fileId: created.file.id,
      uploadUrl: created.uploadUrl,
      method: created.uploadMethod,
      headers: created.uploadHeaders,
      expiresAt: created.expiresAt.toISOString(),
    };
  },
});
