import { z } from 'zod';
import { canReadFileViaModule } from '@/features/registry';
import { notFound } from '@/lib/errors';
import { defineRoute } from '@/lib/routes';
import {
  assertCanManageFile,
  assertCanReadFile,
  getFileRow,
  getSignedDownloadUrl,
  markFileReady,
  softDeleteFile,
} from '@/lib/storage';
import { zId } from '@/lib/validation';

const params = z.object({ id: zId('fil') });
const query = z.object({ disposition: z.enum(['inline', 'attachment']).default('attachment') });

/** Download: permission check, then a 302 to a short-lived signed URL. */
export const GET = defineRoute({
  name: 'platform.files_download',
  auth: 'user',
  params,
  query,
  handler: async ({ params: p, query: q, ctx }) => {
    const file = await getFileRow(p.id);
    if (!file || file.status !== 'ready') throw notFound('File');
    await assertCanReadFile(ctx.viewer, file, canReadFileViaModule);
    const url = await getSignedDownloadUrl({
      key: file.storageKey,
      filename: file.filename,
      disposition: q.disposition,
    });
    return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
  },
});

/** Confirms an upload finished (checks the object exists and its size), marking the file `ready`. */
export const PATCH = defineRoute({
  name: 'platform.files_confirm',
  auth: 'user',
  params,
  handler: async ({ params: p, ctx }) => {
    const file = await getFileRow(p.id);
    if (!file) throw notFound('File');
    assertCanManageFile(ctx.viewer, file);
    const ready = await markFileReady(file.id);
    return { fileId: ready.id, status: ready.status, sizeBytes: ready.sizeBytes };
  },
});

export const DELETE = defineRoute({
  name: 'platform.files_delete',
  auth: 'user',
  params,
  handler: async ({ params: p, ctx }) => {
    const file = await getFileRow(p.id);
    if (!file) throw notFound('File');
    assertCanManageFile(ctx.viewer, file);
    await softDeleteFile(file.id);
    return { fileId: file.id, deleted: true };
  },
});
