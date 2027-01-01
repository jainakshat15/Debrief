# Desktop app

`desktop/` is the Debrief app for Windows, Mac and Linux. It is a small native window ([Tauri](https://tauri.app)) that
shows the **live website**, so it looks and works exactly like it. On top of that it does what a web page can't: turn
class recordings into text and run AI on the teacher's own computer, and update itself.

## What needs which release

| You change…                               | How it reaches the app                                           |
| ----------------------------------------- | ---------------------------------------------------------------- |
| Anything in `src/` (pages, features, API) | Deploy the website. The app shows it the next time a page loads. |
| Anything in `desktop/` (the app itself)   | Release a new app version, see below. Apps update themselves.    |

Apps in use can be older than the website: keep `/api/desktop/*` and the commands in `src/lib/desktop/bridge.ts`
working for older versions.

## Release a new version

1. Raise `version` in `desktop/Cargo.toml` (the only place) and add an entry at the top of `desktop/changelog.json`. The
   changelog is what teachers see in the app, on `/download` and on GitHub. A test checks that both agree.
2. Push to `main` and wait until the "Desktop app" workflow is green.
3. `git tag desktop-v1.2.3 && git push origin desktop-v1.2.3`. The workflow builds, signs and publishes the release.

`/download` links to `releases/latest`, so it needs no change. Installed apps look for updates at start and every hour.
They always go straight to the newest version, also when an older one is downloaded already and waits for a restart. So a
release must be able to follow **any** earlier one: changes to what is saved (`store.rs`) have to cope with every old
version. The left menu shows how many releases wait (`app-update-card.tsx`), counted from `desktop/changelog.json`.

**Two keys, don't mix them up**

- _Update key_ (we have it): proves that an update comes from us. Public half in `desktop/tauri.conf.json`, private half
  in the GitHub secret `TAURI_SIGNING_PRIVATE_KEY` and in `~/.tauri/debrief.key` on the computer it was made on. **Keep a
  backup: without it, installed apps can never update again.**
- _Publisher certificates_ (we don't have them): make the "unknown app" warnings on Windows and Mac go away. Apple:
  99 USD a year. Windows: a paid certificate, or [SignPath](https://signpath.org) for open-source projects. When we get
  them, remove the first-open steps in `download-app.tsx`.

## How it works

```
desktop/src/
  main.rs      start; `--transcribe` runs the worker instead of the window
  shell.rs     the window, what opens in the browser, the commands the website may call
  core.rs      the queue: get models, download a recording, transcribe, send the text
  ai.rs        AI models: get them, run them (or use Ollama), answer Debrief's questions
  worker/      a separate process per recording: sound → pieces → text (Swift's engine: `desktop/vendor/tinyasr`)
  store.rs     what is remembered (state.json, written safely, with a backup)
  net.rs       downloads that continue, calls to Debrief
  updates.rs   new versions of the app
desktop/models.json   the speech models: names, sizes, needs, checksums
desktop/llms.json     the AI models and the engine that runs them
```

- **Sign-in.** The window keeps the website's cookies; the background work uses the same ones. Google doesn't allow its
  sign-in page inside apps, so "Continue with Google" finishes in the browser (`src/lib/auth/desktop-link.ts`).
- **What the website may ask.** Only the commands in `build.rs`, only from our domain, only in the main window
  (`capabilities/website.json`). No file or system access.
- **Recordings.** The app asks `GET /api/desktop/recordings` what has no transcript, gets the video straight from Drive or
  storage (never through our server), and posts words with their times. The server gives the words to speakers using the
  recorder's speaker times (`src/features/recording/speakers.ts`).
- **Stopping and going on.** The sound is cut at quiet moments into pieces of about 20 seconds. Each finished piece is
  written to disk at once and in order. Pause, crash, shutdown, no internet: it goes on after the last finished piece.
  Downloads continue where they stopped and models are checked with SHA-256.
- **Staying out of the way.** The worker runs at low priority, reads one piece per thread (at most half of the
  processor, 4 at most), and gives its memory back when it is done. If it crashes, the window doesn't.
- **Speech models.** Everyone starts with Swift (`DEFAULT` in `models.rs`); the others are downloaded only when someone asks.
  When the default changes, every computer moves to it once (`move_to_default` in `core.rs`), whatever was used before; a
  later choice stays. Swift has one small model per language. With the language on "find out by itself", each piece is read
  by the Hindi one, which writes English words in English letters, and again by the English one if it was all English.
- **Uninstalling** removes the models, the AI engine and recordings being worked on (`models`, `ai`, `jobs`). Windows:
  `installer/windows.nsh`; the Linux package: `installer/deb-removed.sh`; both skip it during an update. A Mac app or
  AppImage that is thrown away can't run anything, so Settings → Desktop app has **Uninstall Debrief** there (`uninstall`
  in `shell.rs`). Models in Ollama belong to Ollama and stay. `scripts/try-uninstall.sh` checks it on GitHub.
- **Model names.** We show our own names. The licences require naming the originals, which `/licences` and
  `desktop/THIRD-PARTY.md` do. Change both when you change `models.json` or `llms.json`.
- **AI.** Off until the teacher picks a model in Settings → AI. The engine (llama.cpp's `llama-server`) starts with the
  first question on a free port, only reachable from this computer and with a one-time key, at low priority, and leaves
  the memory after 5 idle minutes. It runs under `debrief --engine`, which ends it when the app is gone, even after a
  crash. How questions get here: `docs/ai.md`. `cargo test -- --ignored` tries it with a real model (1.3 GB); GitHub does
  that on every system before a release.
- **Feels like an app.** `src/lib/desktop/app-feel.ts` and `html[data-app]` in `globals.css` (no bouncing, no pinch zoom,
  no dragging of links and pictures) and `BROWSER_ARGS` in `shell.rs`. Ctrl +/- still zooms.

Everything the app stores is in one folder: `%LOCALAPPDATA%\com.yourwingmanai.debrief` (Windows),
`~/Library/Application Support/com.yourwingmanai.debrief` (Mac), `~/.local/share/com.yourwingmanai.debrief` (Linux).
`debrief.log` there helps when someone has a problem; it has no names or text from classes.

## Work on it

Needs [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
cd desktop
cargo test --profile quick
# The app with your local website, in its own folder:
DEBRIEF_SITE=http://localhost:3000 DEBRIEF_DATA=/tmp/debrief cargo run --profile quick --features dev-site
# An installer like the released one:
npx @tauri-apps/cli@2 build
```

Tests: `cargo test` (saved state, downloads, model choice, cutting), `desktop/scripts/try-models.mjs` (every model on real
English and Hindi speech, runs in GitHub Actions), `src/features/recording/desktop.integration.test.ts` (the server side)
and `tests/desktop/run.mjs` (the real app on Windows from sign-in to transcript, with a crash and a lost connection).
