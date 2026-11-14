import 'server-only';
import { getEnv, type ServerEnv } from '@/lib/env';
import { external } from '@/lib/errors';
import { LocalFsStorage } from './local-fs';
import { S3Storage } from './s3';
import type { ObjectInfo, SignedUpload, StorageProvider, StoredObject } from './types';

const notConfigured = () =>
  external('storage', new Error('STORAGE_PROVIDER is not configured'), {
    retryable: false,
    message: 'File storage is not configured.',
  });

class NoStorage implements StorageProvider {
  readonly name = 'none' as const;
  put(): Promise<{ sizeBytes: number }> {
    throw notConfigured();
  }
  head(): Promise<ObjectInfo | null> {
    throw notConfigured();
  }
  get(): Promise<StoredObject> {
    throw notConfigured();
  }
  delete(): Promise<void> {
    throw notConfigured();
  }
  signedUploadUrl(): Promise<SignedUpload> {
    throw notConfigured();
  }
  signedDownloadUrl(): Promise<string> {
    throw notConfigured();
  }
}

let cached: { env: ServerEnv; provider: StorageProvider } | null = null;

export function getStorage(): StorageProvider {
  const env = getEnv();
  if (cached && cached.env === env) return cached.provider;
  const s = env.storage;
  const provider: StorageProvider =
    s.provider === 's3'
      ? new S3Storage(s)
      : s.provider === 'local-fs'
        ? new LocalFsStorage({ dir: s.dir, secret: env.auth.secret, appUrl: env.appUrl })
        : new NoStorage();
  cached = { env, provider };
  return provider;
}
