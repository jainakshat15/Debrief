/* eslint-disable no-console -- a command line script */
/** After a build: copies the installers and their signatures to `out` under the names the website links to. */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

const [name, bundle, out] = process.argv.slice(2);
const WANTED = {
  windows: [['nsis', '-setup.exe', 'Debrief-Windows.exe']],
  mac: [
    ['dmg', '.dmg', 'Debrief-Mac.dmg'],
    ['macos', '.app.tar.gz', 'Debrief-Mac.app.tar.gz'],
  ],
  'mac-intel': [
    ['dmg', '.dmg', 'Debrief-Mac-Intel.dmg'],
    ['macos', '.app.tar.gz', 'Debrief-Mac-Intel.app.tar.gz'],
  ],
  linux: [
    ['appimage', '.AppImage', 'Debrief-Linux.AppImage'],
    ['deb', '.deb', 'Debrief-Linux.deb'],
  ],
}[name];
mkdirSync(out, { recursive: true });
for (const [folder, end, to] of WANTED) {
  const dir = path.join(bundle, folder);
  const file = readdirSync(dir).find((f) => f.endsWith(end));
  // The Mac update file only exists when the update key is there; manifest.mjs refuses a release without it.
  if (!file && end === '.app.tar.gz' && !process.env.GITHUB_REF?.startsWith('refs/tags/')) continue;
  if (!file) throw new Error(`No ${end} in ${dir}`);
  copyFileSync(path.join(dir, file), path.join(out, to));
  // Without the signing key (a fork, a pull request) there is no signature; releases refuse to go out without one.
  if (existsSync(path.join(dir, `${file}.sig`)))
    copyFileSync(path.join(dir, `${file}.sig`), path.join(out, `${to}.sig`));
}
console.log(readdirSync(out).join('\n'));
