//! AI on this computer, for teachers who chose it on the website (Settings → AI): downloading a model, running it (or
//! using Ollama), and answering the questions Debrief has waiting. The website writes the questions and reads the
//! answers; this side only passes them on.
use super::*;
use std::{io::Read, path::Path, sync::LazyLock};

const OLLAMA: &str = "http://127.0.0.1:11434";
/// Older ones answer without the shape we ask for.
const OLLAMA_NEEDS: (u32, u32, u32) = (0, 31, 2);
/// How much text the model keeps in mind, in tokens. Told to the website, which writes questions that fit.
const CONTEXT: u32 = 16_384;
const BUSY_POLL: Duration = Duration::from_secs(2);
const IDLE_POLL: Duration = Duration::from_secs(30);
/// After the teacher did something, questions are likely.
const AWAKE: Duration = Duration::from_secs(60);
/// The model leaves the memory when nothing was asked for this long.
const ENGINE_IDLE: Duration = Duration::from_secs(300);
/// Loading many gigabytes from an old disk.
const ENGINE_START: Duration = Duration::from_secs(300);
/// Nothing for this long: reading a long class on a slow computer takes minutes before the first word.
const SILENT: Duration = Duration::from_secs(1800);
const PIECE: usize = 400_000;

#[derive(Deserialize)]
struct Asset {
    url: String,
    size: u64,
    sha256: String,
}
#[derive(Deserialize)]
struct Llm {
    id: String,
    name: String,
    url: String,
    file: String,
    size: u64,
    sha256: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Catalogue {
    engine_version: String,
    engine: HashMap<String, Asset>,
    models: Vec<Llm>,
}
static LLMS: LazyLock<Catalogue> = LazyLock::new(|| serde_json::from_str(include_str!("../llms.json")).expect("llms.json is checked by a test"));

fn find(id: &str) -> Option<&'static Llm> {
    LLMS.models.iter().find(|m| m.id == id)
}
fn engine_asset() -> Option<&'static Asset> {
    LLMS.engine.get(&format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH))
}

/// The disk decides what is there: files may have been deleted, or a new version of the app uses other ones.
pub(super) fn recheck(dir: &Path, ai: &mut store::AiSaved) {
    for m in &LLMS.models {
        if let Some(s) = ai.models.get_mut(&m.id) {
            let here = fs::metadata(dir.join("ai").join(&m.id).join(&m.file)).is_ok_and(|f| f.len() == m.size);
            if s.ready && !here {
                // Used before: get it again.
                *s = ModelState { wanted: true, ..Default::default() };
                if ai.model.as_ref() == Some(&m.id) {
                    ai.connected = false;
                }
            } else {
                s.ready = here;
            }
        }
    }
}

/// What changes while the app runs; what must survive a restart is in `store::AiSaved`.
#[derive(Default)]
pub struct AiLive {
    bytes: HashMap<String, u64>,
    awake_until: Option<Instant>,
    /// The question being answered.
    working: Option<(String, u64)>,
    starting: bool,
    ollama: Option<Ollama>,
    looked: Option<Instant>,
    ask_now: bool,
    cookies: Option<String>,
}
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Ollama {
    version: String,
    new_enough: bool,
    models: Vec<OllamaModel>,
}
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct OllamaModel {
    name: String,
    size_bytes: u64,
}

#[derive(Deserialize)]
struct Turn {
    on: bool,
    work: Option<Work>,
}
#[derive(Deserialize)]
struct Work {
    id: String,
    runtime: String,
    path: String,
    body: Value,
    live: bool,
    turn: u64,
}

struct Engine {
    /// Our own process around it: it ends the engine when its input closes, so also when this app crashes.
    keeper: Child,
    model: String,
    port: u16,
    key: String,
    used: Instant,
}
impl Drop for Engine {
    fn drop(&mut self) {
        drop(self.keeper.stdin.take());
        let _ = self.keeper.wait();
    }
}

impl Core {
    fn ai_dir(&self) -> PathBuf {
        self.dir.join("ai")
    }
    fn llm_file(&self, m: &Llm) -> PathBuf {
        self.ai_dir().join(&m.id).join(&m.file)
    }
    fn llm_ready(&self, m: &Llm) -> bool {
        fs::metadata(self.llm_file(m)).is_ok_and(|f| f.len() == m.size)
    }

    pub(super) fn ai_snapshot(&self, d: &Data) -> Value {
        let ai = &d.saved.ai;
        let models: Vec<_> = LLMS
            .models
            .iter()
            .map(|m| {
                let s = ai.models.get(&m.id).cloned().unwrap_or_default();
                let part = || fs::read_dir(self.ai_dir().join(&m.id)).map_or(0, |f| f.flatten().filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum());
                let status = match () {
                    _ if s.ready => "ready",
                    _ if s.paused => "paused",
                    _ if !s.wanted => if s.message.is_some() { "failed" } else { "none" },
                    _ if d.ai.bytes.contains_key(&m.id) => "downloading",
                    _ => "waiting",
                };
                json!({ "id": m.id, "sizeBytes": m.size, "status": status, "message": s.message,
                    "doneBytes": d.ai.bytes.get(&m.id).copied().unwrap_or_else(part) })
            })
            .collect();
        json!({
            "supported": engine_asset().is_some(), "models": models, "ollama": d.ai.ollama,
            "chosen": ai.model.as_ref().map(|m| json!({ "runtime": ai.runtime, "model": m, "connected": ai.connected, "message": ai.message })),
            "starting": d.ai.starting, "working": d.ai.working.is_some(),
        })
    }

    /// The page is in use: questions may come any second. Also looks for Ollama again when Settings is open.
    pub fn ai_wake(&self) {
        let mut d = self.lock();
        d.ai.awake_until = Some(Instant::now() + AWAKE);
        d.ai.looked = None;
        d.ai.ask_now = true;
        self.wake.notify_all();
    }

    pub fn ai_action(&self, runtime: &str, id: &str, action: &str) -> Result<(), String> {
        let known = match runtime {
            "builtin" => find(id).is_some(),
            "ollama" => !id.is_empty() && id.len() <= 120 && matches!(action, "use" | "stop"),
            _ => false,
        };
        if !known {
            return Err("Unknown model".into());
        }
        if runtime == "builtin" && matches!(action, "download" | "use") && engine_asset().is_none() {
            return Err("AI models don’t run on this kind of computer yet. Use Ollama or a cloud AI.".into());
        }
        let mut choose = false;
        self.change(|d| {
            let user = d.user.clone();
            let ai = &mut d.saved.ai;
            match action {
                "download" | "use" => {
                    // The first model that is downloaded is also used: one press is enough to get going.
                    choose = action == "use" || ai.model.is_none();
                    if runtime == "builtin" {
                        let m = ai.models.entry(id.into()).or_default();
                        if !m.ready {
                            *m = ModelState { wanted: true, ..Default::default() };
                        }
                    }
                    if choose {
                        (ai.runtime, ai.model, ai.connected, ai.message) = (runtime.into(), Some(id.into()), false, None);
                        (ai.tries, ai.next_try, ai.chosen_at, ai.user) = (0, 0, now(), user);
                    }
                }
                "pause" => ai.models.entry(id.into()).or_default().paused = true,
                "delete" | "stop" => {
                    if ai.model.as_deref() == Some(id) {
                        (ai.model, ai.connected, ai.message) = (None, false, None);
                    }
                    if action == "delete" {
                        ai.models.remove(id);
                    }
                }
                _ => return Err("Unknown action".to_string()),
            }
            d.ai.awake_until = Some(Instant::now() + AWAKE);
            Ok(())
        })
        // The files go in `ai_models_loop`: a model that is in memory can't be deleted on Windows.
    }

    // -------------------------------------------------------------------------------------------------- getting models

    pub(super) fn ai_models_loop(&self) {
        while !self.quitting() {
            self.tidy_models();
            let next = {
                let d = self.lock();
                let ready = |m: &&Llm| d.saved.ai.models.get(&m.id).is_some_and(|m| m.wanted && !m.ready && !m.paused && m.next_try <= now());
                LLMS.models.iter().find(ready)
            };
            let Some(m) = next else {
                self.nap(Duration::from_secs(5));
                continue;
            };
            let result = self.get_llm(m);
            self.change(|d| {
                d.ai.bytes.remove(&m.id);
                let Some(s) = d.saved.ai.models.get_mut(&m.id) else { return }; // deleted meanwhile
                match result {
                    Ok(()) => *s = ModelState { ready: true, ..Default::default() },
                    Err(Trouble::Final(e)) => *s = ModelState { message: Some(e), ..Default::default() },
                    Err(Trouble::Later(e)) => (s.message, s.next_try, s.tries) = (Some(e), backoff(s.tries), s.tries + 1),
                    Err(Trouble::Stopped | Trouble::SignedOut) => {}
                }
            });
        }
    }

    /// Removes what was deleted, and engines of earlier versions of the app.
    fn tidy_models(&self) {
        let engine = format!("engine-{}", LLMS.engine_version);
        for f in fs::read_dir(self.ai_dir()).into_iter().flatten().flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            let keep = !f.path().is_dir() || name == engine || name == "unpacking" || self.lock().saved.ai.models.contains_key(&name);
            if !keep {
                let _ = fs::remove_dir_all(f.path()); // still in memory: again in a moment
            }
        }
    }

    fn get_llm(&self, m: &Llm) -> Result<(), Trouble> {
        let dir = self.ai_dir().join(&m.id);
        fs::create_dir_all(&dir)?;
        let to = self.llm_file(m);
        let have = fs::metadata(format!("{}.part", to.display())).map_or(0, |f| f.len());
        self.room_for(m.size.saturating_sub(have) + (200 << 20))?;
        let stop = || self.quitting() || self.lock().saved.ai.models.get(&m.id).is_none_or(|s| s.paused || !s.wanted);
        self.lock().ai.bytes.insert(m.id.clone(), have);
        self.get_engine(&stop)?;
        let progress = |n| {
            let mut d = self.lock();
            d.ai.bytes.insert(m.id.clone(), n);
            if let Some(s) = d.saved.ai.models.get_mut(&m.id) {
                (s.message, s.tries) = (None, 0);
            }
        };
        net::download(&self.http, &Download { url: &m.url, token: None, to: &to, size: m.size, sha256: Some(&m.sha256) }, &progress, &stop)
    }

    fn engine_dir(&self) -> PathBuf {
        self.ai_dir().join(format!("engine-{}", LLMS.engine_version))
    }

    /// The program that runs our models: about 25 MB, so it isn't part of the app itself.
    fn get_engine(&self, stop: &dyn Fn() -> bool) -> Result<(), Trouble> {
        // Both the downloads and a question may need it at once.
        static ONE: Mutex<()> = Mutex::new(());
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = self.engine_dir();
        if engine_program(&dir).is_some() {
            return Ok(());
        }
        let asset = engine_asset().ok_or(Trouble::Final("AI models don’t run on this kind of computer yet.".into()))?;
        let name = asset.url.rsplit('/').next().unwrap_or("engine");
        let archive = self.ai_dir().join(name);
        net::download(&self.http, &Download { url: &asset.url, token: None, to: &archive, size: asset.size, sha256: Some(&asset.sha256) }, &|_| {}, stop)?;
        // Unpacked next to its place and moved there whole, so a half-unpacked engine never looks finished.
        let temp = self.ai_dir().join("unpacking");
        let _ = fs::remove_dir_all(&temp);
        fs::create_dir_all(&temp)?;
        unpack(&archive, &temp)?;
        if engine_program(&temp).is_none() {
            return Err(Trouble::Later("The AI engine is incomplete. Getting it again.".into()));
        }
        let _ = fs::remove_dir_all(&dir);
        fs::rename(&temp, &dir)?;
        let _ = fs::remove_file(&archive);
        Ok(())
    }

    // ------------------------------------------------------------------------------------------------------- answering

    pub(super) fn ai_work_loop(&self) {
        let mut engine: Option<Engine> = None;
        let mut asked: Option<Instant> = None;
        // Its own client: an answer may take many minutes, and nothing here leaves the computer.
        let local = Client::builder().timeout(None::<Duration>).connect_timeout(Duration::from_secs(5)).no_proxy().build().expect("a plain HTTP client");
        while !self.quitting() {
            self.look_for_ollama(&local);
            let ai = self.lock().saved.ai.clone();
            let wanted = ai.model.clone().filter(|m| ai.runtime == "builtin" && find(m).is_some());
            if engine.as_ref().is_some_and(|e| Some(&e.model) != wanted.as_ref() || e.used.elapsed() > ENGINE_IDLE) {
                engine = None;
            }
            let Some(model) = ai.model.clone() else {
                self.nap(Duration::from_secs(5));
                continue;
            };
            if !ai.connected {
                let ready = ai.runtime == "ollama" || find(&model).is_some_and(|m| self.llm_ready(m));
                // Chosen by someone else who used this computer: it waits until they are back.
                let theirs = ai.user.is_some() && self.lock().user.as_ref().is_some_and(|u| Some(u) != ai.user.as_ref());
                if ready && !theirs && ai.next_try <= now() {
                    let result = self.connect(&local, &mut engine, &ai.runtime, &model, ai.chosen_at);
                    self.change(|d| {
                        let ai = &mut d.saved.ai;
                        if ai.model.as_ref() != Some(&model) {
                            return; // something else was chosen meanwhile
                        }
                        match result {
                            Ok(true) => (ai.connected, ai.message, ai.tries) = (true, None, 0),
                            // They set up a cloud AI while this one was downloading.
                            Ok(false) => (ai.model, ai.message) = (None, None),
                            Err(Trouble::Final(e)) => (ai.message, ai.next_try) = (Some(e), u64::MAX), // until pressed again
                            Err(Trouble::Later(e)) => (ai.message, ai.next_try, ai.tries) = (Some(e), backoff(ai.tries), ai.tries + 1),
                            Err(Trouble::SignedOut) => (ai.message, ai.next_try) = (Some("Sign in to Debrief to finish.".into()), now() + 10),
                            Err(Trouble::Stopped) => {}
                        }
                    });
                }
                self.nap(BUSY_POLL);
                continue;
            }
            if std::mem::take(&mut self.lock().ai.ask_now) {
                asked = None;
            }
            let awake = self.lock().ai.awake_until.is_some_and(|t| t > Instant::now());
            if asked.is_some_and(|t| t.elapsed() < if awake { BUSY_POLL } else { IDLE_POLL }) {
                self.nap(Duration::from_millis(500));
                continue;
            }
            asked = Some(Instant::now());
            match self.next_question() {
                Ok(Turn { work: Some(work), .. }) => {
                    self.lock().ai.awake_until = Some(Instant::now() + AWAKE); // the next one often follows
                    asked = None;
                    self.answer(&local, &mut engine, work);
                }
                // Another AI is in use now; Settings turns this one on again.
                Ok(Turn { on: false, .. }) => asked = Some(Instant::now() + IDLE_POLL),
                Ok(_) | Err(_) => {}
            }
        }
    }

    fn site_call<T: serde::de::DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T, Trouble> {
        let cookies = (self.cookies)();
        self.lock().ai.cookies.clone_from(&cookies);
        let body = serde_json::to_vec(body).map_err(|e| Trouble::Final(e.to_string()))?;
        net::api(&self.http, &format!("{}/api/desktop/ai/{path}", self.site), cookies, Some(body))
    }

    fn next_question(&self) -> Result<Turn, Trouble> {
        let builtin: Vec<_> = LLMS.models.iter().filter(|m| self.llm_ready(m)).map(|m| &m.id).collect();
        let ollama: Vec<_> = self.lock().ai.ollama.iter().filter(|o| o.new_enough).flat_map(|o| o.models.iter().map(|m| m.name.clone())).take(200).collect();
        self.site_call("work", &json!({ "builtin": builtin, "ollama": ollama }))
    }

    /// Tries the model with one word before Debrief starts to rely on it.
    fn connect(&self, local: &Client, engine: &mut Option<Engine>, runtime: &str, model: &str, chosen_at: u64) -> Result<bool, Trouble> {
        self.lock().ai.starting = true;
        let result = (|| {
            let (path, body, label) = if runtime == "ollama" {
                let new_enough = self.lock().ai.ollama.as_ref().map(|o| o.new_enough);
                match new_enough {
                    None => return Err(Trouble::Later("Ollama isn’t running. Open it on this computer.".into())),
                    Some(false) => return Err(Trouble::Final("Your Ollama is too old for this. Update it, then try again.".into())),
                    Some(true) => {}
                }
                let body = json!({ "model": model, "stream": true, "think": false, "keep_alive": "10m", "messages": [{ "role": "user", "content": "Say OK." }], "options": { "num_ctx": CONTEXT, "num_predict": 8 } });
                ("/api/chat", body, format!("{model} (Ollama)"))
            } else {
                let body = json!({ "model": model, "stream": true, "max_tokens": 8, "messages": [{ "role": "user", "content": "Say OK." }], "chat_template_kwargs": { "enable_thinking": false } });
                ("/v1/chat/completions", body, find(model).map_or(model, |m| &m.name).to_string())
            };
            let stop = || self.quitting() || self.lock().saved.ai.model.as_deref() != Some(model);
            let mut heard = String::new();
            self.ask_engine(local, engine, runtime, model, path, &body, &stop, &mut |t| {
                heard.push_str(t);
                true
            })?;
            if heard.trim().is_empty() {
                return Err(Trouble::Final("The model didn’t answer. Try a smaller one.".into()));
            }
            self.site_call::<Value>("connect", &json!({ "runtime": runtime, "model": model, "label": label.chars().take(80).collect::<String>(), "contextTokens": CONTEXT, "chosenAgoSec": now().saturating_sub(chosen_at) })).map(|v| v["inUse"].as_bool().unwrap_or(true))
        })();
        self.lock().ai.starting = false;
        result
    }

    fn answer(&self, local: &Client, engine: &mut Option<Engine>, work: Work) {
        self.lock().ai.working = Some((work.id.clone(), work.turn));
        let path = format!("work/{}", work.id);
        let model = work.body["model"].as_str().unwrap_or_default().to_string();
        let every = Duration::from_millis(if work.live { 500 } else { 8000 });
        let (mut unsent, mut sent, mut wanted) = (String::new(), Instant::now(), true);
        let at = std::cell::Cell::new(0usize); // letters Debrief has already
        // `false`: nobody waits for this any more. Losing the connection for a moment is no reason to stop.
        let send = |text: &mut String| -> bool {
            let n = (0..=text.len().min(PIECE)).rev().find(|n| text.is_char_boundary(*n)).unwrap_or(0);
            match self.site_call::<Value>(&path, &json!({ "turn": work.turn, "at": at.get(), "add": &text[..n] })) {
                Ok(v) => {
                    at.set(at.get() + text[..n].chars().count());
                    text.drain(..n);
                    v["wanted"].as_bool().unwrap_or(true)
                }
                Err(_) => true,
            }
        };
        let result = {
            let stop = || self.quitting();
            self.ask_engine(local, engine, &work.runtime, &model, &work.path, &work.body, &stop, &mut |text| {
                unsent.push_str(text);
                // Nothing new for a while is still a sign of life.
                if sent.elapsed() >= if text.is_empty() { Duration::from_secs(8) } else { every } {
                    wanted = send(&mut unsent);
                    sent = Instant::now();
                }
                wanted
            })
        };
        let last = match result {
            Ok(()) => {
                while wanted && unsent.len() > PIECE {
                    let before = unsent.len();
                    wanted = send(&mut unsent);
                    if unsent.len() == before {
                        self.nap(Duration::from_secs(2));
                        if self.quitting() || sent.elapsed() > Duration::from_secs(60) {
                            break; // silent for a minute: Debrief gives the question out again
                        }
                    }
                }
                json!({ "at": at.get(), "add": unsent, "done": true })
            }
            Err(Trouble::Stopped) => json!({ "again": true }),
            Err(Trouble::Later(e) | Trouble::Final(e)) => {
                log::warn!("answering {} failed: {e}", work.id);
                json!({ "error": e.chars().take(390).collect::<String>() })
            }
            Err(Trouble::SignedOut) => json!({ "again": true }),
        };
        let mut last = last;
        last["turn"] = json!(work.turn);
        if wanted && !self.quitting() {
            for wait in [1, 3, 9, 20] {
                match self.site_call::<Value>(&path, &last) {
                    Err(Trouble::Later(_)) if !self.quitting() => self.nap(Duration::from_secs(wait)),
                    _ => break,
                }
            }
        }
        self.lock().ai.working = None;
    }

    /// The app closes in the middle of an answer: hand the question back, so it doesn't count as a failure.
    pub(super) fn ai_hand_back(&self) {
        let (work, cookies) = {
            let d = self.lock();
            (d.ai.working.clone(), d.ai.cookies.clone())
        };
        if let (Some((id, turn)), Some(cookies)) = (work, cookies) {
            let _ = self
                .http
                .post(format!("{}/api/desktop/ai/work/{id}", self.site))
                .timeout(Duration::from_secs(3))
                .header("cookie", cookies)
                .json(&json!({ "turn": turn, "again": true }))
                .send();
        }
    }

    /// Sends one question and passes the answer on as it comes. `hear` is also called about once a second without
    /// text; when it says `false`, the model stops.
    #[allow(clippy::too_many_arguments)]
    fn ask_engine(
        &self,
        local: &Client,
        engine: &mut Option<Engine>,
        runtime: &str,
        model: &str,
        path: &str,
        body: &Value,
        stop: &dyn Fn() -> bool,
        hear: &mut dyn FnMut(&str) -> bool,
    ) -> Result<(), Trouble> {
        // The website only ever needs these two.
        let mut request = match (runtime, path) {
            ("ollama", "/api/chat") => local.post(format!("{OLLAMA}{path}")),
            ("builtin", "/v1/chat/completions") => {
                let e = self.engine(local, engine, model, stop, hear)?;
                e.used = Instant::now();
                local.post(format!("http://127.0.0.1:{}{path}", e.port)).bearer_auth(&e.key)
            }
            _ => return Err(Trouble::Final("Update the Debrief app for this.".into())),
        };
        request = request.json(body);
        let (send, parts) = mpsc::channel::<Result<Vec<u8>, String>>();
        std::thread::spawn(move || {
            let mut res = match request.send() {
                Ok(r) if r.status().is_success() => r,
                Ok(r) => {
                    let text = r.text().unwrap_or_default();
                    let json: Value = serde_json::from_str(&text).unwrap_or_default();
                    let said = json["error"]["message"].as_str().or(json["error"].as_str()).unwrap_or("no details");
                    let _ = send.send(Err(said.chars().take(200).collect()));
                    return;
                }
                Err(e) => {
                    let _ = send.send(Err(if e.is_connect() { "it isn’t running".into() } else { "it stopped".to_string() }));
                    return;
                }
            };
            let mut buf = vec![0; 16 * 1024];
            loop {
                let part = match res.read(&mut buf) {
                    Ok(0) => return,
                    Ok(n) => Ok(buf[..n].to_vec()),
                    Err(_) => Err("it stopped".to_string()),
                };
                let over = part.is_err();
                if send.send(part).is_err() || over {
                    return; // nobody listens: closing the connection makes the engine stop
                }
            }
        });
        let (mut bytes, mut heard) = (vec![], Instant::now());
        let result = loop {
            if stop() {
                break Err(Trouble::Stopped);
            }
            match parts.recv_timeout(Duration::from_secs(1)) {
                Ok(Ok(part)) => {
                    heard = Instant::now();
                    bytes.extend(part);
                    let whole = match std::str::from_utf8(&bytes) {
                        Ok(s) => s.len(),
                        Err(e) => e.valid_up_to(), // the rest of this letter comes with the next part
                    };
                    let text = String::from_utf8_lossy(&bytes[..whole]).into_owned();
                    bytes.drain(..whole);
                    if !hear(&text) {
                        break Err(Trouble::Stopped);
                    }
                }
                Ok(Err(e)) => break Err(Trouble::Later(format!("The AI on your computer had a problem: {e}."))),
                Err(RecvTimeoutError::Timeout) if heard.elapsed() > SILENT => break Err(Trouble::Later("The model took too long. Try a smaller one.".into())),
                Err(RecvTimeoutError::Timeout) => {
                    if !hear("") {
                        break Err(Trouble::Stopped);
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break Ok(()),
            }
        };
        if runtime == "builtin" {
            match &result {
                Ok(()) => engine.iter_mut().for_each(|e| e.used = Instant::now()),
                // Reading a long text can't be interrupted from outside, and after a crash it is gone anyway.
                Err(_) => *engine = None,
            }
        }
        result
    }

    /// The running engine with this model, started if needed.
    fn engine<'a>(
        &self,
        local: &Client,
        engine: &'a mut Option<Engine>,
        model: &str,
        stop: &dyn Fn() -> bool,
        hear: &mut dyn FnMut(&str) -> bool,
    ) -> Result<&'a mut Engine, Trouble> {
        let alive = engine.as_mut().is_some_and(|e| e.model == model && matches!(e.keeper.try_wait(), Ok(None)));
        if !alive {
            *engine = None; // first out of memory with the other one
            let m = find(model).filter(|m| self.llm_ready(m)).ok_or(Trouble::Final("This model isn’t on this computer any more.".into()))?;
            self.get_engine(stop)?;
            let program = engine_program(&self.engine_dir()).ok_or(Trouble::Later("The AI engine is missing.".into()))?;
            let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
            let key = secret();
            let log = self.ai_dir().join("engine.log");
            let mut e = Engine {
                keeper: spawn_engine(&program, &self.llm_file(m), port, &key, self.hardware.ai_threads(), &log)?,
                model: model.into(),
                port,
                key,
                used: Instant::now(),
            };
            let started = Instant::now();
            loop {
                let healthy = local.get(format!("http://127.0.0.1:{port}/health")).timeout(Duration::from_secs(5)).send().is_ok_and(|r| r.status().is_success());
                if healthy {
                    break;
                }
                if let Ok(Some(status)) = e.keeper.try_wait() {
                    let tail = fs::read_to_string(&log).unwrap_or_default();
                    log::error!("the AI engine ended with {status}: {}", tail.lines().rev().take(5).collect::<Vec<_>>().join(" | "));
                    return Err(Trouble::Final(why_not(status.code())));
                }
                if started.elapsed() > ENGINE_START {
                    return Err(Trouble::Final("The model didn’t start in time. Try a smaller one.".into()));
                }
                if stop() || !hear("") {
                    return Err(Trouble::Stopped);
                }
                self.nap(Duration::from_millis(400));
            }
            log::info!("{model} started in {:.1} s", started.elapsed().as_secs_f64());
            *engine = Some(e);
        }
        engine.as_mut().ok_or(Trouble::Stopped)
    }

    /// Looks again every 10 seconds while someone is around, else every few minutes.
    fn look_for_ollama(&self, local: &Client) {
        {
            let d = self.lock();
            let awake = d.ai.awake_until.is_some_and(|t| t > Instant::now());
            if d.ai.looked.is_some_and(|l| l.elapsed() < Duration::from_secs(if awake { 10 } else { 240 })) {
                return;
            }
        }
        let get = |path: &str| -> Option<Value> { local.get(format!("{OLLAMA}{path}")).timeout(Duration::from_secs(3)).send().ok()?.json().ok() };
        let found = get("/api/version").and_then(|v| {
            let version = v["version"].as_str()?.to_string();
            let models = get("/api/tags")
                .and_then(|t| {
                    let list = t["models"].as_array()?.iter();
                    Some(
                        list.filter_map(|m| Some(OllamaModel { name: m["name"].as_str()?.into(), size_bytes: m["size"].as_u64().unwrap_or(0) }))
                            .filter(|m| !m.name.contains("embed"))
                            .collect(),
                    )
                })
                .unwrap_or_default();
            Some(Ollama { new_enough: new_enough(&version), version, models })
        });
        let mut d = self.lock();
        (d.ai.ollama, d.ai.looked) = (found, Some(Instant::now()));
    }
}

fn new_enough(version: &str) -> bool {
    let mut n = version.split(['.', '-']).map(|p| p.parse::<u32>().unwrap_or(0));
    (n.next().unwrap_or(0), n.next().unwrap_or(0), n.next().unwrap_or(0)) >= OLLAMA_NEEDS
}

fn why_not(code: Option<i32>) -> String {
    match code.map(|c| c as u32) {
        Some(0xC000_0135) => "Windows is missing a part this needs: the Microsoft Visual C++ Redistributable. Install it from Microsoft, then try again.".into(),
        Some(0xC000_001D) => "This computer’s processor is too old for AI models. Use a cloud AI instead.".into(),
        _ => "The model couldn’t start on this computer. Close other programs or try a smaller one.".into(),
    }
}

/// Only this app may talk to the engine, not other programs or web pages.
fn secret() -> String {
    use std::hash::{BuildHasher, Hasher};
    // Each `RandomState` is seeded by the operating system.
    (0..2).map(|_| format!("{:016x}", std::collections::hash_map::RandomState::new().build_hasher().finish())).collect()
}

fn engine_program(dir: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    let here = dir.join(name);
    if here.is_file() {
        return Some(here);
    }
    fs::read_dir(dir).ok()?.flatten().filter(|f| f.path().is_dir()).find_map(|f| engine_program(&f.path()))
}

/// Every system we run on comes with a `tar` that opens both kinds (Windows since 2018).
fn unpack(archive: &Path, to: &Path) -> Result<(), Trouble> {
    let tar = std::env::var_os("SystemRoot").filter(|_| cfg!(windows)).map_or("tar".into(), |w| PathBuf::from(w).join(r"System32\tar.exe"));
    let mut c = Command::new(tar);
    c.arg("-xf").arg(archive).arg("-C").arg(to).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    no_window(&mut c);
    match c.status() {
        Ok(s) if s.success() => Ok(()),
        other => {
            log::error!("can't unpack the AI engine: {other:?}");
            Err(Trouble::Final("The AI engine couldn’t be unpacked on this computer.".into()))
        }
    }
}

fn spawn_engine(program: &Path, model: &Path, port: u16, key: &str, threads: usize, log: &Path) -> std::io::Result<Child> {
    let (port, threads, context) = (port.to_string(), threads.to_string(), CONTEXT.to_string());
    let out = fs::File::create(log)?;
    let app = std::env::current_exe()?;
    #[cfg(test)]
    let app = std::env::var_os("DEBRIEF_ENGINE_KEEPER").map_or(app, PathBuf::from);
    let mut c = Command::new(app);
    c.arg("--engine").arg(program).arg("--model").arg(model);
    c.args(["--host", "127.0.0.1", "--port", &port, "-c", &context, "--parallel", "1", "--threads", &threads]);
    c.args(["--reasoning", "off", "--reasoning-budget", "0", "--cache-ram", "512", "--ctx-checkpoints", "4", "--no-ui", "--offline"]);
    c.env("LLAMA_API_KEY", key).stdin(Stdio::piped()).stdout(out.try_clone()?).stderr(out);
    no_window(&mut c);
    c.spawn()
}

fn no_window(_c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        _c.creation_flags(0x0800_0000);
    }
}

/// `debrief --engine <program> <arguments>`: runs the engine at low priority and ends it when the app is gone.
pub fn keep_engine(args: &[String]) -> i32 {
    crate::worker::lower_priority();
    let Some((program, args)) = args.split_first() else { return 2 };
    let mut c = Command::new(program);
    c.args(args).stdin(Stdio::null());
    no_window(&mut c);
    let mut child = match c.spawn() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("can't start {program}: {e}");
            return 2;
        }
    };
    let gone = Arc::new(AtomicBool::new(false));
    let tell = gone.clone();
    std::thread::spawn(move || {
        let _ = std::io::stdin().read_to_end(&mut vec![]);
        tell.store(true, Ordering::SeqCst);
    });
    loop {
        if gone.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            return 3;
        }
        match child.try_wait() {
            Ok(Some(s)) => return s.code().unwrap_or(1),
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => return 1,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_catalogue_is_complete() {
        for a in LLMS.engine.values() {
            assert!(a.sha256.len() == 64 && a.size > 1_000_000 && a.url.contains(&LLMS.engine_version));
        }
        assert_eq!(LLMS.engine.len(), 4);
        assert!(engine_asset().is_some(), "every system we build for has an engine");
        for m in &LLMS.models {
            assert!(m.id.chars().all(|c| c.is_ascii_lowercase() || c == '-'), "{} is a folder name", m.id);
            assert!(m.sha256.len() == 64 && m.url.ends_with(&m.file) && !m.url.contains("/main/"), "{}: pinned", m.id);
        }
    }

    #[test]
    fn knows_which_ollama_is_new_enough() {
        assert!(new_enough("0.31.2") && new_enough("0.32.0-rc1") && new_enough("1.0"));
        assert!(!new_enough("0.31.1") && !new_enough("0.9.9") && !new_enough("?"));
    }

    #[test]
    fn keys_differ() {
        assert!(secret().len() == 32 && secret() != secret());
    }

    #[test]
    fn unpacks_an_archive() {
        let dir = std::env::temp_dir().join(format!("debrief-unpack-{}", std::process::id()));
        let (from, to) = (dir.join("from/bin"), dir.join("to"));
        fs::create_dir_all(&from).unwrap();
        fs::create_dir_all(&to).unwrap();
        let name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
        fs::write(from.join(name), b"x").unwrap();
        let archive = dir.join("a.tar.gz");
        assert!(Command::new("tar").current_dir(dir.join("from")).args(["-czf", "../a.tar.gz", "bin"]).status().unwrap().success());
        unpack(&archive, &to).unwrap();
        assert_eq!(engine_program(&to), Some(to.join("bin").join(name)));
        assert!(unpack(&dir.join("missing.zip"), &to).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    /// A stand-in for Debrief: gives out `questions`, keeps what the app sends back.
    struct Site {
        url: String,
        heard: Arc<Mutex<Vec<(String, Value)>>>,
    }
    fn site(questions: Vec<Value>) -> Site {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let heard = Arc::new(Mutex::new(vec![]));
        let (keep, mut questions) = (heard.clone(), questions.into_iter());
        std::thread::spawn(move || {
            use std::io::Write;
            for s in listener.incoming() {
                let mut s = s.unwrap();
                let mut r = BufReader::new(s.try_clone().unwrap());
                let (mut first, mut length) = (String::new(), 0);
                r.read_line(&mut first).unwrap();
                loop {
                    let mut line = String::new();
                    if r.read_line(&mut line).unwrap() == 0 || line.trim().is_empty() {
                        break;
                    }
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; length];
                r.read_exact(&mut body).unwrap();
                let path = first.split(' ').nth(1).unwrap_or("").to_string();
                let connected = keep.lock().unwrap().iter().any(|(p, _): &(String, Value)| p.ends_with("/connect"));
                let data = if path.ends_with("/ai/work") {
                    json!({ "on": connected, "work": if connected { questions.next() } else { None } })
                } else {
                    json!({ "wanted": true, "ok": true })
                };
                if !path.ends_with("/ai/work") {
                    keep.lock().unwrap().push((path, serde_json::from_slice(&body).unwrap_or_default()));
                }
                let text = json!({ "ok": true, "data": data }).to_string();
                let _ = write!(s, "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}", text.len());
            }
        });
        Site { url, heard }
    }

    /// Downloads the smallest model and answers two questions with it, through everything a teacher's computer does.
    /// `cargo test -- --ignored`: 1.3 GB, some minutes. GitHub runs it on every system before a release.
    #[test]
    #[ignore = "downloads 1.3 GB"]
    fn a_real_model_answers() {
        // The engine is started through the app itself (`--engine`), which a test program isn't.
        let app = std::env::var("DEBRIEF_APP").expect("DEBRIEF_APP: the built app");
        std::env::set_var("DEBRIEF_ENGINE_KEEPER", app);
        let shape = json!({ "type": "object", "properties": { "summary": { "type": "string" }, "topics": { "type": "array", "items": { "type": "string" } } }, "required": ["summary", "topics"], "additionalProperties": false });
        let question = |id: &str, live: bool, extra: Value| {
            let mut body = json!({
                "model": "ai-mini", "stream": true, "stream_options": { "include_usage": true }, "max_tokens": 800, "temperature": 0,
                "chat_template_kwargs": { "enable_thinking": false }, "reasoning_budget_tokens": 0,
                "messages": [
                    { "role": "system", "content": "You help a teacher. Answer in English, in one short sentence." },
                    { "role": "user", "content": "Class: today we solved quadratic equations by factoring and with the formula. आज हमने द्विघात समीकरण हल किए।" },
                ],
            });
            body.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            json!({ "id": id, "turn": 1, "runtime": "builtin", "path": "/v1/chat/completions", "body": body, "live": live })
        };
        let site = site(vec![
            question("alr_json", false, json!({ "response_format": { "type": "json_schema", "json_schema": { "name": "answer", "strict": true, "schema": shape } } })),
            question("alr_chat", true, json!({ "tool_choice": "auto", "tools": [{ "type": "function", "function": { "name": "find_class", "description": "Finds a class by its topic.", "parameters": { "type": "object", "properties": { "topic": { "type": "string" } }, "required": ["topic"] } } }] })),
        ]);
        let dir = std::env::var("DEBRIEF_AI_CACHE").map_or(std::env::temp_dir().join(format!("debrief-ai-{}", std::process::id())), PathBuf::from);
        let core = Core::new(dir, site.url.clone(), Box::new(|| Some("session_token=x".into()))).unwrap();
        core.change(|d| d.saved.models.clear()); // no speech model for this test
        core.start();
        core.ai_action("builtin", "ai-mini", "download").unwrap();
        let started = Instant::now();
        let answer = |id: &str| {
            let heard = site.heard.lock().unwrap();
            let parts: Vec<_> = heard.iter().filter(|(p, _)| p.ends_with(id)).map(|(_, v)| v.clone()).collect();
            let over = parts.iter().any(|v| v["done"] == true || v["error"].is_string());
            over.then(|| (parts.iter().filter_map(|v| v["add"].as_str()).collect::<String>(), parts))
        };
        while answer("alr_chat").is_none() {
            assert!(started.elapsed() < Duration::from_secs(1500), "{}", core.snapshot()["ai"]);
            std::thread::sleep(Duration::from_secs(1));
        }
        let read = |id: &str| {
            let (text, parts) = answer(id).unwrap();
            assert!(parts.iter().all(|p| p["error"].is_null()), "{parts:?}");
            assert!(text.trim_end().ends_with("[DONE]"), "{text}");
            let events = text.lines().filter_map(|l| l.strip_prefix("data: ")).filter_map(|l| serde_json::from_str::<Value>(l).ok());
            let events: Vec<_> = events.collect();
            assert!(events.iter().any(|e| e["usage"]["total_tokens"].as_u64().unwrap_or(0) > 20), "says how much it read");
            events.iter().filter_map(|e| e["choices"][0]["delta"]["content"].as_str()).collect::<String>()
        };
        let said = read("alr_json");
        println!("{said}\n{}\nafter {:?}", read("alr_chat"), started.elapsed());
        let json: Value = serde_json::from_str(&said).expect("the shape we asked for");
        assert!(json["summary"].as_str().is_some_and(|s| s.len() > 10) && json["topics"].is_array());
        core.quit();
    }
}
