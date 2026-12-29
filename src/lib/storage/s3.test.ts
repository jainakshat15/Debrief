import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';
import { S3Storage } from './s3';

const store = (S3_PREFIX?: string) => {
  const { storage } = parseEnv({
    STORAGE_PROVIDER: 's3',
    S3_BUCKET: 'shared',
    S3_REGION: 'ap-south-1',
    S3_ACCESS_KEY_ID: 'test',
    S3_SECRET_ACCESS_KEY: 'test',
    S3_PREFIX,
  });
  if (storage.provider !== 's3') throw new Error('expected s3');
  return new S3Storage(storage);
};

describe('S3 folder', () => {
  it('keeps every file under our own folder of a shared bucket', async () => {
    const key = 'org_1/recordings/a.webm';
    const up = await store().signedUploadUrl({ key, contentType: 'video/webm', sizeBytes: 10 });
    expect(new URL(up.url).pathname).toBe(`/debrief/${key}`);
    const down = await store('/teaching/files/').signedDownloadUrl({ key, filename: 'a.webm' });
    expect(new URL(down).pathname).toBe(`/teaching/files/${key}`);
  });
});
