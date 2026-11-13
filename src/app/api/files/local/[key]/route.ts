import { z } from 'zod';
import { defineRoute } from '@/lib/routes';
import { contentDisposition, readLocalObject, verifyLocalSignature, writeLocalObject } from '@/lib/storage';

/**
 * Development-only object store behind `STORAGE_PROVIDER=local-fs` signed URLs (the S3 provider never links here).
 * The HMAC signature in the query string is the authorization; it is bound to the key, operation and expiry.
 */
const params = z.object({ key: z.string().min(1).max(2048) });

export const GET = defineRoute({
  name: 'platform.files_local_get',
  auth: 'none',
  params,
  handler: async ({ request, params: p }) => {
    const signed = verifyLocalSignature({
      op: 'get',
      encodedKey: p.key,
      searchParams: new URL(request.url).searchParams,
    });
    const object = await readLocalObject(signed.key);
    const headers = new Headers({
      'content-type': object.contentType ?? 'application/octet-stream',
      'content-length': String(object.sizeBytes),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': contentDisposition(signed.disposition ?? 'attachment', signed.filename),
    });
    return new Response(object.body, { status: 200, headers });
  },
});

export const PUT = defineRoute({
  name: 'platform.files_local_put',
  auth: 'none',
  params,
  handler: async ({ request, params: p }) => {
    const signed = verifyLocalSignature({
      op: 'put',
      encodedKey: p.key,
      searchParams: new URL(request.url).searchParams,
    });
    if (!request.body) return new Response(null, { status: 400 });
    const { sizeBytes } = await writeLocalObject(signed.key, request.body, {
      contentType: signed.contentType ?? request.headers.get('content-type'),
      maxBytes: signed.maxBytes,
    });
    return { key: signed.key, sizeBytes };
  },
});
