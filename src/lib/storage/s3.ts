import 'server-only';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { external, isAppError, notFound } from '@/lib/errors';
import { contentDisposition } from './keys';
import type {
  ObjectInfo,
  SignedDownloadInput,
  SignedUpload,
  SignedUploadInput,
  StorageBody,
  StorageProvider,
  StoredObject,
} from './types';

export interface S3Config {
  bucket: string;
  /** Folder in the bucket that holds everything we store, without slashes at the ends. */
  prefix: string;
  region: string;
  endpoint: string | null;
  /** Host used in presigned URLs (e.g. http://localhost:9000 for MinIO from the browser). */
  publicEndpoint: string | null;
  accessKeyId: string | null;
  secretAccessKey: string | null;
  forcePathStyle: boolean;
  /** Upper bound when buffering a stream without a known length. */
  maxUploadBytes: number;
}

function isNotFound(error: unknown): boolean {
  if (error instanceof S3ServiceException) {
    return error.name === 'NotFound' || error.name === 'NoSuchKey' || error.$metadata.httpStatusCode === 404;
  }
  return false;
}

function wrap(error: unknown, message?: string) {
  const retryable =
    !(error instanceof S3ServiceException) ||
    (error.$metadata.httpStatusCode ?? 500) >= 500 ||
    error.$metadata.httpStatusCode === 429;
  return external('storage', error, { retryable, ...(message ? { message } : {}) });
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>, limit: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw external('storage', new Error('Stream exceeds upload limit'), {
        retryable: false,
        message: 'The file is larger than allowed.',
      });
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export class S3Storage implements StorageProvider {
  readonly name = 's3' as const;
  private readonly client: S3Client;
  private readonly presignClient: S3Client;

  constructor(private readonly config: S3Config) {
    const credentials =
      config.accessKeyId && config.secretAccessKey
        ? { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
        : undefined;
    const base = {
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      ...(credentials ? { credentials } : {}),
    };
    this.client = new S3Client({ ...base, ...(config.endpoint ? { endpoint: config.endpoint } : {}) });
    const presignEndpoint = config.publicEndpoint ?? config.endpoint;
    this.presignClient = config.publicEndpoint
      ? new S3Client({ ...base, ...(presignEndpoint ? { endpoint: presignEndpoint } : {}) })
      : this.client;
  }

  /** Where a file lives in the bucket. Keys in the database don't include the folder. */
  private path(key: string): string {
    return `${this.config.prefix}/${key}`;
  }

  async put(key: string, body: StorageBody, options: { contentType: string; contentLength?: number }) {
    let payload: Uint8Array | string | Buffer;
    if (typeof body === 'string' || body instanceof Uint8Array) payload = body;
    else payload = await streamToBuffer(body, this.config.maxUploadBytes);
    const sizeBytes = typeof payload === 'string' ? Buffer.byteLength(payload) : payload.length;
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: this.path(key),
          Body: payload,
          ContentType: options.contentType,
          ContentLength: sizeBytes,
        }),
      );
    } catch (error) {
      throw wrap(error, 'The file could not be stored. Please try again.');
    }
    return { sizeBytes };
  }

  async head(key: string): Promise<ObjectInfo | null> {
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucket, Key: this.path(key) }));
      return {
        sizeBytes: res.ContentLength ?? 0,
        contentType: res.ContentType ?? null,
        etag: res.ETag ?? null,
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw wrap(error);
    }
  }

  async get(key: string): Promise<StoredObject> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: this.path(key) }));
      if (!res.Body) throw notFound('File');
      return {
        body: res.Body.transformToWebStream(),
        sizeBytes: res.ContentLength ?? 0,
        contentType: res.ContentType ?? null,
        etag: res.ETag ?? null,
      };
    } catch (error) {
      if (isNotFound(error)) throw notFound('File');
      if (isAppError(error)) throw error;
      throw wrap(error);
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: this.path(key) }));
    } catch (error) {
      if (isNotFound(error)) return;
      throw wrap(error);
    }
  }

  async signedUploadUrl({
    key,
    contentType,
    sizeBytes,
    expiresInSec = 900,
  }: SignedUploadInput): Promise<SignedUpload> {
    try {
      const url = await getSignedUrl(
        this.presignClient,
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: this.path(key),
          ContentType: contentType,
          ContentLength: sizeBytes,
        }),
        { expiresIn: expiresInSec },
      );
      return {
        url,
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        expiresAt: new Date(Date.now() + expiresInSec * 1000),
      };
    } catch (error) {
      throw wrap(error);
    }
  }

  async signedDownloadUrl({
    key,
    filename,
    expiresInSec = 300,
    disposition = 'attachment',
  }: SignedDownloadInput) {
    try {
      return await getSignedUrl(
        this.presignClient,
        new GetObjectCommand({
          Bucket: this.config.bucket,
          Key: this.path(key),
          ResponseContentDisposition: contentDisposition(disposition, filename),
        }),
        { expiresIn: expiresInSec },
      );
    } catch (error) {
      throw wrap(error);
    }
  }
}
