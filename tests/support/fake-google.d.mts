export interface FakeGoogleFile {
  id: string;
  name: string;
  mimeType: string;
  trashed: boolean;
  data?: Buffer;
}
export interface FakeGoogle {
  url: string;
  state: {
    files: Map<string, FakeGoogleFile>;
    refuseRefresh: boolean;
    /** Scopes the next sign-in grants; null = everything asked for. */
    scope: string | null;
    chunks: number;
    /** Cut the connection in the middle of the next piece of an upload. */
    dropNextChunk: boolean;
    addFolder(name: string): FakeGoogleFile;
  };
  close(): Promise<unknown>;
}
export function startFakeGoogle(port?: number): Promise<FakeGoogle>;
