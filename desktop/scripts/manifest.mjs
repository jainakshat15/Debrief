/** Writes `latest.json` (what installed apps look at to update themselves, and the website for sizes) and the notes. */
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [out, tag, repo] = process.argv.slice(2);
const version = tag.replace('desktop-v', '');
const cargo = /^version = "([\d.]+)"/m.exec(readFileSync('desktop/Cargo.toml', 'utf8'))?.[1];
const entry = JSON.parse(readFileSync('desktop/changelog.json', 'utf8')).find((e) => e.version === version);
if (cargo !== version) throw new Error(`The tag says ${version}, Cargo.toml says ${cargo}`);
if (!entry) throw new Error(`changelog.json has nothing about ${version}`);

const PLATFORMS = {
  'windows-x86_64': 'Debrief-Windows.exe',
  'darwin-aarch64': 'Debrief-Mac.app.tar.gz',
  'darwin-x86_64': 'Debrief-Mac-Intel.app.tar.gz',
  'linux-x86_64': 'Debrief-Linux.AppImage',
  'linux-x86_64-deb': 'Debrief-Linux.deb',
};
const platforms = Object.fromEntries(
  Object.entries(PLATFORMS).map(([key, file]) => [
    key,
    {
      url: `https://github.com/${repo}/releases/download/${tag}/${file}`,
      signature: readFileSync(path.join(out, `${file}.sig`), 'utf8').trim(),
    },
  ]),
);
for (const f of readdirSync(out).filter((f) => f.endsWith('.sig'))) unlinkSync(path.join(out, f));
const sizes = Object.fromEntries(readdirSync(out).map((f) => [f, statSync(path.join(out, f)).size]));
const notes = entry.changes.map((c) => `- ${c}`).join('\n');
writeFileSync(
  path.join(out, 'latest.json'),
  JSON.stringify(
    { version, notes, pub_date: new Date(`${entry.date}T00:00:00Z`).toISOString(), platforms, sizes },
    null,
    2,
  ),
);
writeFileSync(
  'notes.md',
  `${notes}\n\nDownload it from https://debrief.yourwingmanai.com/download, which also explains how to open it the first time.\n`,
);
