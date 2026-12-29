import 'server-only';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { getEnv } from '@/lib/env';

/**
 * The class recorder as a zip, made for this website: the files in `extension/` with our own address filled in.
 * Teachers unzip and load it; the same zip can be uploaded to the Chrome Web Store.
 */
const FOLDER = 'debrief-recorder';
const DEV_MATCH = 'http://localhost/*';

async function filesIn(dir: string, base = ''): Promise<string[]> {
  const entries = await readdir(join(dir, base), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((e) => (e.isDirectory() ? filesIn(dir, `${base}${e.name}/`) : Promise.resolve([`${base}${e.name}`]))),
  );
  return nested.flat().sort();
}

/** The website's address as an extension match pattern (patterns have no port). */
export function matchPattern(appUrl: string): string {
  const { protocol, hostname } = new URL(appUrl);
  return `${protocol}//${hostname}/*`;
}

export async function recorderFiles(appUrl = getEnv().appUrl): Promise<{ name: string; data: Buffer }[]> {
  const dir = join(process.cwd(), 'extension');
  return Promise.all(
    (await filesIn(dir)).map(async (name) => {
      const data = await readFile(join(dir, name));
      if (name === 'manifest.json') return { name, data: Buffer.from(data.toString('utf8').replaceAll(DEV_MATCH, matchPattern(appUrl))) };
      if (name === 'config.js') {
        const text = data.toString('utf8').replace(/'http:\/\/localhost:3000'/, () => JSON.stringify(appUrl));
        return { name, data: Buffer.from(text) };
      }
      return { name, data };
    }),
  );
}

/** A plain (uncompressed) zip: the files are small and mostly compressed already. */
export function zip(files: readonly { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const path = Buffer.from(name, 'utf8');
    // Shared by both headers: version, UTF-8 names, stored, 1 Jan 2026, checksum, sizes, name length, no extra field.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(((2026 - 1980) << 9) | (1 << 5) | 1, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, path, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, path]));
    parts.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export async function recorderZip(): Promise<Buffer> {
  return zip((await recorderFiles()).map((f) => ({ ...f, name: `${FOLDER}/${f.name}` })));
}
