/** Body accepted by `putObject` (Buffer is a Uint8Array). */
export type StorageBody = Uint8Array | string | ReadableStream<Uint8Array>;

export interface ObjectInfo {
  sizeBytes: number;
  contentType: string | null;
  etag?: string | null;
}

export interface StoredObject extends ObjectInfo {
  body: ReadableStream<Uint8Array>;
}

export interface SignedUpload {
  url: string;
  method: 'PUT';
  /** Headers the browser must send with the PUT. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface SignedUploadInput {
  key: string;
  contentType: string;
  sizeBytes: number;
  expiresInSec?: number;
}

export interface SignedDownloadInput {
  key: string;
  /** Download name shown to the user. */
  filename?: string;
  expiresInSec?: number;
  disposition?: 'inline' | 'attachment';
}

export interface StorageProvider {
  readonly name: 's3' | 'local-fs' | 'none';
  put(
    key: string,
    body: StorageBody,
    options: { contentType: string; contentLength?: number },
  ): Promise<{ sizeBytes: number }>;
  head(key: string): Promise<ObjectInfo | null>;
  get(key: string): Promise<StoredObject>;
  delete(key: string): Promise<void>;
  signedUploadUrl(input: SignedUploadInput): Promise<SignedUpload>;
  signedDownloadUrl(input: SignedDownloadInput): Promise<string>;
}
