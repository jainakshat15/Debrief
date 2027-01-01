/**
 * Tries every model in models.json on real speech, through the app's own worker:
 *
 *   node scripts/try-models.mjs <path to the app> [model id …]
 *
 * Checks the words (English and Hindi), the speed, and that work goes on correctly after being killed in the middle.
 * Speech: LibriSpeech samples that come with the models, and Google's FLEURS (CC BY 4.0). Runs in CI; downloads ~1.8 GB.
 */
/* eslint-disable no-console -- a command line script */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const [app, ...only] = process.argv.slice(2);
const dir = path.join(tmpdir(), 'debrief-try-models');
mkdirSync(dir, { recursive: true });
const HF = 'https://huggingface.co';
const models = JSON.parse(readFileSync(new URL('../models.json', import.meta.url), 'utf8')).filter(
  (m) => !only.length || only.includes(m.id),
);

async function get(url, to) {
  if (existsSync(to)) return to;
  mkdirSync(path.dirname(to), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(`${to}.part`));
  renameSync(`${to}.part`, to);
  return to;
}

const plain = (s) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
/** Word error rate. */
function wer(want, got) {
  const [a, b] = [plain(want), plain(got)];
  let row = b.map((_, i) => i + 1);
  row.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] / a.length;
}

/** Runs the worker; `killAfter` pieces it is killed the hard way. */
function run(task, killAfter) {
  return new Promise((done, fail) => {
    const file = `${task.out}.task.json`;
    writeFileSync(file, JSON.stringify(task));
    const p = spawn(app, ['--transcribe', file], { stdio: ['pipe', 'pipe', 'inherit'] });
    let failed = '';
    p.stdout.on('data', (d) => {
      const bad = d
        .toString()
        .split('\n')
        .find((l) => l.includes('"failed"'));
      if (bad) failed = bad;
      if (killAfter && lines(task.out).length >= killAfter) p.kill('SIGKILL');
    });
    p.on('error', fail);
    p.on('exit', (code) => (failed ? fail(new Error(failed)) : done(code)));
  });
}
const lines = (f) =>
  existsSync(f)
    ? readFileSync(f, 'utf8')
        .split('\n')
        .slice(0, -1)
        .map((l) => JSON.parse(l))
    : [];
const words = (f) => lines(f).flatMap((l) => l.segment?.words ?? []);
const seconds = (f) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));

/** One file out of many, a second of quiet between them, packed like the Chrome recorder does (WebM with Opus). */
function join(files, to) {
  const inputs = files.flatMap((f) => ['-i', f]);
  const pad = files.map((_, i) => `[${i}:a]aresample=48000,apad=pad_dur=1[a${i}]`).join(';');
  const all = files.map((_, i) => `[a${i}]`).join('');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    ...inputs,
    '-filter_complex',
    `${pad};${all}concat=n=${files.length}:v=0:a=1[o]`,
    '-map',
    '[o]',
    '-c:a',
    'libopus',
    '-b:a',
    '64k',
    to,
  ]);
}

const base = `${HF}/csukuangfj/sherpa-onnx-whisper-base/resolve/bb53ee204431c90d314c1cc08d28d23e5b7927cc/test_wavs`;
const en = [
  await get(`${base}/0.wav`, path.join(dir, '0.wav')),
  await get(`${base}/1.wav`, path.join(dir, '1.wav')),
];
const enText = readFileSync(await get(`${base}/trans.txt`, path.join(dir, 'trans.txt')), 'utf8')
  .split('\n')
  .slice(0, 2)
  .map((l) => l.replace(/^\S+\s+/, ''))
  .join(' ');
join([...en, ...en, ...en], path.join(dir, 'en.webm'));

const fleurs = `${HF}/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/hi_in`;
const rows = readFileSync(await get(`${fleurs}/dev.tsv`, path.join(dir, 'dev.tsv')), 'utf8')
  .split('\n')
  .map((l) => l.split('\t'))
  .filter((r) => r.length > 3)
  .slice(0, 15);
const tar = await get(`${fleurs}/audio/dev.tar.gz`, path.join(dir, 'dev.tar.gz'));
execFileSync('tar', ['xzf', tar, '-C', dir, ...rows.map((r) => `dev/${r[1]}`)]);
join(
  rows.map((r) => path.join(dir, 'dev', r[1])),
  path.join(dir, 'hi.webm'),
);

// Many people reading different English sentences, half of them very softly.
const fleursEn = fleurs.replace('hi_in', 'en_us');
const enRows = readFileSync(await get(`${fleursEn}/dev.tsv`, path.join(dir, 'en.tsv')), 'utf8')
  .split('\n')
  .map((l) => l.split('\t'))
  .filter((r) => r.length > 3)
  .slice(0, 30);
mkdirSync(path.join(dir, 'en'), { recursive: true });
const enTar = await get(`${fleursEn}/audio/dev.tar.gz`, path.join(dir, 'en.tar.gz'));
execFileSync('tar', ['xzf', enTar, '-C', path.join(dir, 'en'), ...enRows.map((r) => `dev/${r[1]}`)]);
join(
  enRows.map((r) => path.join(dir, 'en', 'dev', r[1])),
  path.join(dir, 'people.webm'),
);

// A teacher who changes between Hindi and English all the time.
join(
  rows.flatMap((r, i) => [path.join(dir, 'dev', r[1]), path.join(dir, 'en', 'dev', enRows[i][1])]),
  path.join(dir, 'both.webm'),
);

// A minute in which nobody speaks, with a soft hiss.
execFileSync('ffmpeg', [
  ...['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anoisesrc=d=60:c=pink:a=0.004:r=48000:seed=1'],
  ...['-c:a', 'libopus', '-b:a', '64k', path.join(dir, 'hiss.webm')],
]);

const TESTS = {
  people: { media: path.join(dir, 'people.webm'), text: enRows.map((r) => r[2]).join(' ') },
  en: { media: path.join(dir, 'en.webm'), text: `${enText} ${enText} ${enText}` },
  hi: { media: path.join(dir, 'hi.webm'), text: rows.map((r) => r[2]).join(' ') },
  both: { media: path.join(dir, 'both.webm'), text: rows.map((r, i) => `${r[2]} ${enRows[i][2]}`).join(' ') },
};
/** The most mistakes we accept. */
const LIMIT = {
  swift: { en: 0.1, people: 0.2, hi: 0.2, both: 0.2 },
  core: { en: 0.08, people: 0.2, hi: 0.25 },
  'english-pro': { en: 0.08, people: 0.12 },
};

let bad = 0;
async function tryModel(m) {
  const model = path.join(dir, m.id);
  for (const f of m.files) {
    const at = await get(`${HF}/${m.repo}/resolve/${m.revision}/${m.folder ?? ''}${f.name}`, path.join(model, f.name));
    if (f.sha256)
      assert.equal(
        createHash('sha256').update(readFileSync(at)).digest('hex'),
        f.sha256,
        `${m.id} ${f.name}`,
      );
    else assert.equal(readFileSync(at).length, f.size, `${m.id} ${f.name}`);
  }
  const hiss = path.join(dir, `${m.id}-hiss.jsonl`);
  rmSync(hiss, { force: true });
  const about = { model, kind: m.kind, language: 'en', threads: 4, out: hiss };
  assert.equal(await run({ ...about, media: path.join(dir, 'hiss.webm') }), 0);
  const invented = words(hiss).length;
  if (invented > 3) bad++;
  console.log(`${invented > 3 ? 'FAIL' : 'ok  '} ${m.id}: ${invented} words out of a minute of hiss`);

  for (const [language, { media, text }] of Object.entries(TESTS)) {
    if (['hi', 'both'].includes(language) && !m.languages.includes('hi')) continue;
    const task = {
      media,
      model,
      kind: m.kind,
      language: m.languages.length === 1 ? m.languages[0] : 'auto',
      threads: 4,
      out: path.join(dir, `${m.id}-${language}.jsonl`),
    };
    rmSync(task.out, { force: true });
    const start = performance.now();
    assert.equal(await run(task), 0);
    const speed = seconds(media) / ((performance.now() - start) / 1000);
    const got = words(task.out);
    const said = got.map((w) => w[1]).join(' ');
    const errors = wer(text, said);
    const limit = LIMIT[m.id]?.[language];
    const ok = limit === undefined || errors <= limit;
    if (!ok) bad++;
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${m.id} ${language}: ${(errors * 100).toFixed(1)}% wrong, ${speed.toFixed(1)}x real time\n     ${said.slice(0, 220)}`,
    );
    assert(
      got.every((w, i) => i === 0 || w[0] >= got[i - 1][0]),
      'word times go forward',
    );

    if (language === 'en') {
      const again = { ...task, out: path.join(dir, `${m.id}-killed.jsonl`) };
      rmSync(again.out, { force: true });
      await run(again, 1);
      const kept = lines(again.out).length;
      assert(kept > 0 && !lines(again.out).at(-1).done, 'was killed in the middle');
      assert.equal(await run(again), 0);
      const cuts = (f) => lines(f).map((l) => l.at.toFixed(3));
      assert.deepEqual(cuts(again.out), cuts(task.out), `${m.id}: cut at the same places after being killed`);
      assert.equal(
        words(again.out)
          .map((w) => w[1])
          .join(' '),
        said,
        `${m.id}: the same text after being killed`,
      );
      console.log(`ok   ${m.id}: killed after ${kept} piece(s), then finished with the same text`);
    }
  }
}
// One bad model doesn't hide the results of the others.
for (const m of models)
  await tryModel(m).catch((error) => {
    bad++;
    console.log(`FAIL ${m.id}: ${error.message}`);
  });
process.exit(bad ? 1 : 0);
