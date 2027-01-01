//! The work the app does in the background: getting models, and turning recordings into text one at a time.
//! Every step is written down as it happens, so the app can be paused, closed or lose power at any point.
#[path = "ai.rs"]
pub mod ai;

use crate::{
    models::{self, Hardware, MODELS},
    net::{self, Download, Trouble},
    store::{self, backoff, now, Job, ModelState, Phase, Saved, Settings},
    worker::{self, Message, Task},
};
use reqwest::blocking::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, RecvTimeoutError},
        Arc, Condvar, Mutex, MutexGuard,
    },
    time::{Duration, Instant},
};

const POLL: Duration = Duration::from_secs(180);
const KEEP_HISTORY: usize = 40;
const SPARE_DISK: u64 = 500 << 20;
/// A worker silent for this long is stuck.
const STUCK: Duration = Duration::from_secs(600);

struct Data {
    saved: Saved,
    /// Bytes per model being downloaded.
    model_bytes: HashMap<String, u64>,
    running_job: Option<String>,
    user: Option<String>,
    signed_in: Option<bool>,
    online: bool,
    poll_now: bool,
    ai: ai::AiLive,
}

pub struct Core {
    data: Mutex<Data>,
    wake: Condvar,
    quitting: AtomicBool,
    dir: PathBuf,
    http: Client,
    pub hardware: Hardware,
    site: String,
    cookies: Box<dyn Fn() -> Option<String> + Send + Sync>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    pub id: String,
    pub org_id: String,
    pub class_id: String,
    pub title: String,
    pub duration_sec: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Waiting {
    user_id: String,
    recordings: Vec<Recording>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Source {
    done: bool,
    #[serde(default)]
    url: String,
    token: Option<String>,
    #[serde(default)]
    size_bytes: u64,
}

impl Core {
    pub fn new(dir: PathBuf, site: String, cookies: Box<dyn Fn() -> Option<String> + Send + Sync>) -> std::io::Result<Arc<Self>> {
        fs::create_dir_all(dir.join("jobs"))?;
        fs::create_dir_all(dir.join("models"))?;
        let hardware = Hardware::read();
        let mut saved = store::load(&dir);
        for m in MODELS.iter() {
            let ready = m.on_disk(&dir.join("models").join(&m.id));
            if let Some(s) = saved.models.get_mut(&m.id) {
                if s.ready && !ready && saved.model.as_ref() == Some(&m.id) {
                    s.wanted = true; // installed again after uninstalling, which removes the models
                }
                s.ready = ready;
            } else if ready {
                saved.models.insert(m.id.clone(), ModelState { ready, ..Default::default() });
            }
        }
        move_to_default(&mut saved, &dir);
        for j in &mut saved.jobs {
            j.next_try = 0; // a fresh start tries right away
            if !j.phase.over() {
                j.phase = Phase::Waiting;
            }
        }
        ai::recheck(&dir, &mut saved.ai);
        saved.ai.next_try = 0;
        for m in saved.models.values_mut().chain(saved.ai.models.values_mut()) {
            m.next_try = 0;
        }
        if let Ok(dirs) = fs::read_dir(dir.join("jobs")) {
            for d in dirs.flatten() {
                let name = d.file_name().to_string_lossy().into_owned();
                if !saved.jobs.iter().any(|j| j.id == name && j.phase != Phase::Done) {
                    let _ = fs::remove_dir_all(d.path());
                }
            }
        }
        let core = Arc::new(Self {
            data: Mutex::new(Data {
                saved,
                model_bytes: HashMap::new(),
                running_job: None,
                user: None,
                signed_in: None,
                online: true,
                poll_now: true,
                ai: ai::AiLive::default(),
            }),
            wake: Condvar::new(),
            quitting: AtomicBool::new(false),
            dir,
            http: net::client(),
            hardware,
            site,
            cookies,
        });
        core.save(&core.lock());
        Ok(core)
    }

    pub fn start(self: &Arc<Self>) {
        for (name, run) in [("models", Core::models_loop as fn(&Core)), ("jobs", Core::jobs_loop), ("check", Core::check_loop), ("ai-models", Core::ai_models_loop), ("ai", Core::ai_work_loop)] {
            let core = self.clone();
            std::thread::Builder::new()
                .name(name.into())
                .spawn(move || {
                    // One bug must not end the queue for good.
                    while !core.quitting() {
                        if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(&core))).is_ok() {
                            break;
                        }
                        log::error!("{name} stopped unexpectedly, starting it again");
                        std::thread::sleep(Duration::from_secs(5));
                    }
                })
                .expect("the system can start a thread");
        }
    }

    /// Called when the app closes: whatever runs stops, and goes on next time.
    pub fn quit(&self) {
        self.quitting.store(true, Ordering::SeqCst);
        self.wake.notify_all();
        self.save(&self.lock());
        self.ai_hand_back();
    }
    /// Before the app is removed: everything big it downloaded goes too. The app must end right after this.
    pub fn remove_downloads(&self) -> std::io::Result<()> {
        self.quit();
        let started = Instant::now();
        loop {
            // The model or engine that was running may need a moment to let go of its files.
            match remove_downloads(&self.dir) {
                Err(_) if started.elapsed() < Duration::from_secs(10) => std::thread::sleep(Duration::from_millis(300)),
                done => return done,
            }
        }
    }
    fn quitting(&self) -> bool {
        self.quitting.load(Ordering::SeqCst)
    }
    fn lock(&self) -> MutexGuard<'_, Data> {
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn save(&self, d: &Data) {
        if let Err(e) = store::save(&self.dir, &d.saved) {
            log::error!("can't save the state: {e}");
        }
    }
    fn change<T>(&self, f: impl FnOnce(&mut Data) -> T) -> T {
        let mut d = self.lock();
        let out = f(&mut d);
        self.save(&d);
        self.wake.notify_all();
        out
    }
    fn nap(&self, time: Duration) {
        if !self.quitting() {
            drop(self.wake.wait_timeout(self.lock(), time));
        }
    }
    pub fn settings(&self) -> Settings {
        self.lock().saved.settings.clone()
    }
    fn free_disk(&self) -> Option<u64> {
        let disks = sysinfo::Disks::new_with_refreshed_list().ok()?;
        let dir = self.dir.canonicalize().ok()?;
        let dir = PathBuf::from(dir.to_string_lossy().trim_start_matches(r"\\?\"));
        disks.iter().filter(|d| dir.starts_with(d.mount_point())).max_by_key(|d| d.mount_point().as_os_str().len()).map(|d| d.available_space())
    }
    fn room_for(&self, bytes: u64) -> Result<(), Trouble> {
        match self.free_disk() {
            Some(free) if free < bytes + SPARE_DISK => Err(Trouble::Final(format!(
                "Not enough space on this computer. Free up {:.1} GB, then try again.",
                (bytes + SPARE_DISK - free) as f64 / 1e9
            ))),
            _ => Ok(()),
        }
    }

    // -------------------------------------------------------------------------------------------- what the page shows

    pub fn snapshot(&self) -> Value {
        let free = self.free_disk();
        let d = self.lock();
        let models: Vec<_> = MODELS
            .iter()
            .map(|m| {
                let s = d.saved.models.get(&m.id).cloned().unwrap_or_default();
                let status = if s.ready {
                    "ready"
                } else if s.paused {
                    "paused"
                } else if !s.wanted {
                    if s.message.is_some() { "failed" } else { "none" }
                } else if d.model_bytes.contains_key(&m.id) {
                    "downloading"
                } else {
                    "waiting"
                };
                json!({
                    "id": m.id, "name": m.name, "summary": m.summary, "tags": m.tags, "languages": m.languages,
                    "sizeBytes": m.size(), "ramGb": m.ram_gb, "cores": m.cores, "fit": m.fit(&self.hardware),
                    "suggested": m.id == models::DEFAULT, "inUse": d.saved.model.as_deref() == Some(&m.id),
                    "status": status, "message": s.message,
                    "doneBytes": d.model_bytes.get(&m.id).copied().unwrap_or_else(|| self.partly(&m.id)),
                })
            })
            .collect();
        json!({
            "hardware": self.hardware, "freeDiskBytes": free, "models": models, "jobs": d.saved.jobs,
            "settings": d.saved.settings, "signedIn": d.signed_in, "online": d.online, "user": d.user,
            "runningJob": d.running_job, "ai": self.ai_snapshot(&d),
        })
    }

    fn partly(&self, id: &str) -> u64 {
        fs::read_dir(self.dir.join("models").join(id))
            .map_or(0, |files| files.flatten().filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum())
    }

    // ------------------------------------------------------------------------------------------------ what people press

    pub fn set_settings(&self, settings: Settings) {
        self.change(|d| {
            d.poll_now = settings.auto_transcribe && !d.saved.settings.auto_transcribe;
            d.saved.settings = settings;
        });
    }

    pub fn model_action(&self, id: &str, action: &str) -> Result<(), String> {
        models::find(id).ok_or("Unknown model")?;
        let mut d = self.lock();
        match action {
            "download" => {
                let m = d.saved.models.entry(id.into()).or_default();
                *m = ModelState { wanted: true, ready: m.ready, ..Default::default() };
            }
            "pause" => d.saved.models.entry(id.into()).or_default().paused = true,
            "use" => d.saved.model = Some(id.into()),
            "delete" => {
                let running = d.running_job.clone();
                if d.saved.jobs.iter().any(|j| Some(&j.id) == running.as_ref() && j.phase == Phase::Transcribing && j.model.as_deref() == Some(id)) {
                    return Err("This model is turning a class into text right now. Pause that first.".into());
                }
                d.saved.models.remove(id);
                if d.saved.model.as_deref() == Some(id) {
                    d.saved.model = MODELS.iter().map(|m| &m.id).find(|m| d.saved.models.get(*m).is_some_and(|s| s.ready)).cloned();
                }
                for j in d.saved.jobs.iter_mut().filter(|j| j.model.as_deref() == Some(id)) {
                    j.model = None;
                }
                if let Err(e) = fs::remove_dir_all(self.dir.join("models").join(id)) {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        log::warn!("model {id} not fully deleted: {e}");
                    }
                }
            }
            _ => return Err("Unknown action".into()),
        }
        // Using a model that isn't here yet downloads it.
        if action == "use" {
            let m = d.saved.models.entry(id.into()).or_default();
            if !m.ready {
                *m = ModelState { wanted: true, ..Default::default() };
            }
        }
        self.save(&d);
        self.wake.notify_all();
        Ok(())
    }

    pub fn transcribe(&self, r: Recording, user: Option<String>) {
        self.change(|d| {
            d.saved.skipped.retain(|s| *s != r.id);
            let user = user.or(d.user.clone()).unwrap_or_default();
            add(&mut d.saved, r, user);
        });
    }

    pub fn job_action(&self, id: &str, action: &str) -> Result<(), String> {
        let mut d = self.lock();
        let at = d.saved.jobs.iter().position(|j| j.id == id).ok_or("That recording isn’t on the list any more.")?;
        let job = &mut d.saved.jobs[at];
        match action {
            "pause" => job.paused = true,
            "resume" | "retry" => {
                job.paused = false;
                (job.crashes, job.tries, job.next_try, job.message) = (0, 0, 0, None);
                if job.phase == Phase::Failed {
                    job.phase = Phase::Waiting;
                    job.finished_at = None;
                }
            }
            "remove" => {
                let job = d.saved.jobs.remove(at);
                if job.phase != Phase::Done {
                    d.saved.skipped.push(job.id.clone());
                }
                if d.running_job.as_ref() != Some(&job.id) {
                    let _ = fs::remove_dir_all(self.dir.join("jobs").join(&job.id));
                } // else the queue cleans up once it has let go of the files
            }
            _ => return Err("Unknown action".into()),
        }
        self.save(&d);
        self.wake.notify_all();
        Ok(())
    }

    pub fn check_now(&self) {
        let mut d = self.lock();
        d.poll_now = true;
        self.wake.notify_all();
    }

    // --------------------------------------------------------------------------------------------------- new recordings

    fn check_loop(&self) {
        let mut last: Option<Instant> = None;
        while !self.quitting() {
            let due = std::mem::take(&mut self.lock().poll_now) || last.is_none_or(|l| l.elapsed() >= POLL);
            if due {
                last = Some(Instant::now());
                self.check();
            }
            self.nap(Duration::from_secs(5));
        }
    }

    fn check(&self) {
        let found = net::api::<Waiting>(&self.http, &format!("{}/api/desktop/recordings", self.site), (self.cookies)(), None);
        self.change(|d| match found {
            Ok(w) => {
                (d.signed_in, d.online) = (Some(true), true);
                d.user = Some(w.user_id.clone());
                if d.saved.settings.auto_transcribe {
                    for r in w.recordings {
                        if !d.saved.skipped.contains(&r.id) && !d.saved.jobs.iter().any(|j| j.id == r.id) {
                            add(&mut d.saved, r, w.user_id.clone());
                        }
                    }
                }
            }
            Err(Trouble::SignedOut) => (d.signed_in, d.user, d.online) = (Some(false), None, true),
            // Signed in, but not a teacher or recording is switched off.
            Err(Trouble::Final(_)) => (d.signed_in, d.online) = (Some(true), true),
            Err(_) => d.online = false,
        });
    }

    // ---------------------------------------------------------------------------------------------------------- models

    fn models_loop(&self) {
        while !self.quitting() {
            let next = {
                let d = self.lock();
                let ready = |id: &String| d.saved.models.get(id).is_some_and(|m| m.wanted && !m.ready && !m.paused && m.next_try <= now());
                d.saved.model.iter().chain(MODELS.iter().map(|m| &m.id)).find(|id| ready(id)).cloned()
            };
            let Some(id) = next else {
                self.nap(Duration::from_secs(5));
                continue;
            };
            let result = self.get_model(&id);
            self.change(|d| {
                d.model_bytes.remove(&id);
                let Some(m) = d.saved.models.get_mut(&id) else { return }; // deleted meanwhile
                match result {
                    Ok(()) => *m = ModelState { ready: true, ..Default::default() },
                    Err(Trouble::Stopped) => {}
                    Err(Trouble::Final(e)) => *m = ModelState { message: Some(e), ..Default::default() },
                    Err(Trouble::Later(e)) => (m.message, m.next_try, m.tries) = (Some(e), backoff(m.tries), m.tries + 1),
                    Err(Trouble::SignedOut) => {}
                }
            });
            if self.lock().saved.models.get(&id).is_none() {
                let _ = fs::remove_dir_all(self.dir.join("models").join(&id));
            }
        }
    }

    fn get_model(&self, id: &str) -> Result<(), Trouble> {
        let model = models::find(id).ok_or(Trouble::Stopped)?;
        let dir = self.dir.join("models").join(id);
        fs::create_dir_all(&dir)?;
        self.room_for(model.size().saturating_sub(self.partly(id)))?;
        let stop = || self.quitting() || self.lock().saved.models.get(id).is_none_or(|m| m.paused || !m.wanted);
        let mut before = 0;
        for f in &model.files {
            let url = model.url(f);
            let d = Download { url: &url, token: None, to: &dir.join(&f.name), size: f.size, sha256: f.sha256.as_deref() };
            net::download(
                &self.http,
                &d,
                &|n| {
                    let mut data = self.lock();
                    data.model_bytes.insert(id.into(), before + n);
                    if let Some(m) = data.saved.models.get_mut(id) {
                        (m.message, m.tries) = (None, 0);
                    }
                },
                &stop,
            )?;
            before += f.size;
        }
        Ok(())
    }

    // ---------------------------------------------------------------------------------------------------------- jobs

    fn jobs_loop(&self) {
        while !self.quitting() {
            let next = {
                let mut d = self.lock();
                let model = d.saved.model.clone().filter(|m| d.saved.models.get(m).is_some_and(|s| s.ready));
                let user = d.user.clone();
                let id = d
                    .saved
                    .jobs
                    .iter()
                    .filter(|j| user.as_ref() == Some(&j.user_id) && model.is_some())
                    .find(|j| !j.paused && !j.phase.over() && j.next_try <= now())
                    .map(|j| j.id.clone());
                d.running_job = id.clone();
                id
            };
            let Some(id) = next else {
                self.nap(Duration::from_secs(5));
                continue;
            };
            let result = self.run_job(&id);
            let keep_files = self.change(|d| {
                d.running_job = None;
                if result == Err(Trouble::SignedOut) {
                    (d.signed_in, d.user) = (Some(false), None);
                }
                let Some(job) = d.saved.jobs.iter_mut().find(|j| j.id == id) else { return false }; // removed meanwhile
                match result {
                    Ok(()) => (job.phase, job.progress, job.message) = (Phase::Done, 1.0, None),
                    Err(Trouble::Final(e)) => (job.phase, job.message) = (Phase::Failed, Some(e)),
                    Err(Trouble::Later(e)) => {
                        (job.phase, job.message, job.next_try) = (Phase::Waiting, Some(e), backoff(job.tries));
                        job.tries += 1;
                    }
                    Err(Trouble::Stopped | Trouble::SignedOut) => job.phase = Phase::Waiting,
                }
                if job.phase.over() {
                    job.finished_at = Some(now());
                }
                let keep = job.phase != Phase::Done;
                let over = d.saved.jobs.iter().filter(|j| j.phase == Phase::Done).count();
                if over > KEEP_HISTORY {
                    if let Some(old) = d.saved.jobs.iter().position(|j| j.phase == Phase::Done) {
                        d.saved.jobs.remove(old);
                    }
                }
                keep
            });
            if !keep_files {
                let _ = fs::remove_dir_all(self.dir.join("jobs").join(&id));
            }
        }
    }

    fn job(&self, id: &str) -> Result<Job, Trouble> {
        self.lock().saved.jobs.iter().find(|j| j.id == id).cloned().ok_or(Trouble::Stopped)
    }
    fn stopped(&self, id: &str) -> bool {
        self.quitting() || self.lock().saved.jobs.iter().find(|j| j.id == id).is_none_or(|j| j.paused)
    }
    fn phase(&self, id: &str, phase: Phase) {
        self.change(|d| {
            if let Some(j) = d.saved.jobs.iter_mut().find(|j| j.id == id) {
                (j.phase, j.progress) = (phase, 0.0);
            }
        });
    }
    fn progress(&self, id: &str, progress: f64) {
        if let Some(j) = self.lock().saved.jobs.iter_mut().find(|j| j.id == id) {
            (j.progress, j.message, j.tries) = (progress.clamp(0.0, 1.0), None, 0);
        }
    }

    fn run_job(&self, id: &str) -> Result<(), Trouble> {
        let job = self.job(id)?;
        let dir = self.dir.join("jobs").join(id);
        fs::create_dir_all(&dir)?;
        let url = |what: &str| format!("{}/api/desktop/recordings/{id}/{what}?org={}", self.site, job.org_id);

        // The model is chosen when the work starts and stays: half a class each from two models would read badly.
        let (model_id, language) = {
            let mut d = self.lock();
            let usable = |m: &String| d.saved.models.get(m).is_some_and(|s| s.ready);
            let model = job.model.clone().filter(usable).or(d.saved.model.clone().filter(usable)).ok_or(Trouble::Stopped)?;
            // A model for one language is told so; guessing would only give it a chance to be wrong.
            let only = models::find(&model).filter(|m| m.languages.len() == 1).map(|m| m.languages[0].clone());
            let language = job.language.clone().or(only).unwrap_or(d.saved.settings.language.clone());
            if let Some(j) = d.saved.jobs.iter_mut().find(|j| j.id == id) {
                (j.model, j.language) = (Some(model.clone()), Some(language.clone()));
            }
            (model, language)
        };
        let model = models::find(&model_id).ok_or(Trouble::Stopped)?;
        let out = dir.join(format!("text-{model_id}-{language}.jsonl"));

        if !worker::read_lines(&out)?.last().is_some_and(|l| l.done) {
            let media = dir.join("media");
            if !media.exists() {
                self.phase(id, Phase::Downloading);
                let source: Source = net::api(&self.http, &url("source"), (self.cookies)(), Some(b"{}".to_vec()))?;
                if source.done {
                    return Ok(()); // another computer was faster
                }
                self.room_for(source.size_bytes)?;
                let size = source.size_bytes;
                let d = Download { url: &source.url, token: source.token.as_deref(), to: &media, size, sha256: None };
                net::download(&self.http, &d, &|n| self.progress(id, n as f64 / size.max(1) as f64), &|| self.stopped(id))?;
            }
            self.phase(id, Phase::Transcribing);
            let task = Task {
                media,
                model: self.dir.join("models").join(&model_id),
                kind: model.kind,
                language: language.clone(),
                threads: self.hardware.threads(),
                out: out.clone(),
            };
            self.transcribe_file(id, &dir, &task, job.duration_sec)?;
        }

        self.phase(id, Phase::Sending);
        let lines = worker::read_lines(&out)?;
        let duration = lines.last().map_or(0.0, |l| l.at);
        let round = |t: f64| (t.max(0.0) * 100.0).round() / 100.0;
        let segments: Vec<_> = lines
            .into_iter()
            .filter_map(|l| l.segment)
            .map(|s| {
                let words: Vec<_> = s.words.into_iter().map(|(t, w)| (round(t), w)).collect();
                json!({ "startSec": round(s.start), "endSec": round(s.end), "words": words })
            })
            .collect();
        let body = json!({ "model": model_id, "language": language, "durationSec": round(duration), "segments": segments });
        let body = serde_json::to_vec(&body).map_err(|e| Trouble::Final(e.to_string()))?;
        net::api::<Value>(&self.http, &url("transcript"), (self.cookies)(), Some(body)).map(|_| ())
    }

    fn transcribe_file(&self, id: &str, dir: &std::path::Path, task: &Task, known: Option<f64>) -> Result<(), Trouble> {
        let file = dir.join("task.json");
        fs::write(&file, serde_json::to_vec(task).map_err(|e| Trouble::Final(e.to_string()))?)?;
        let mut child = Worker(spawn_worker(&file, &dir.join("worker.log"))?);
        let (send, messages) = mpsc::channel();
        let lines = BufReader::new(child.0.stdout.take().ok_or(Trouble::Later("The model didn’t start.".into()))?);
        std::thread::spawn(move || {
            for m in lines.lines().map_while(Result::ok).filter_map(|l| serde_json::from_str::<Message>(&l).ok()) {
                if send.send(m).is_err() {
                    break;
                }
            }
        });
        let mut heard = Instant::now();
        let why = loop {
            if self.stopped(id) {
                return Err(Trouble::Stopped);
            }
            match messages.recv_timeout(Duration::from_millis(250)) {
                Ok(Message::Progress { at, duration }) => {
                    heard = Instant::now();
                    if let Some(total) = duration.or(known).filter(|t| *t > 0.0) {
                        self.progress(id, at / total);
                    }
                }
                Ok(Message::Done { .. }) => {
                    self.change(|d| d.saved.jobs.iter_mut().filter(|j| j.id == id).for_each(|j| j.crashes = 0));
                    return Ok(());
                }
                Ok(Message::Failed { message }) => break message,
                Err(RecvTimeoutError::Timeout) if heard.elapsed() < STUCK => {}
                Err(_) => break "it stopped by itself".into(),
            }
        };
        drop(child);
        let crashes = self.change(|d| {
            let job = d.saved.jobs.iter_mut().find(|j| j.id == id)?;
            job.crashes += 1;
            Some(job.crashes)
        });
        log::warn!("transcribing {id} failed ({why}), attempt {crashes:?}");
        if crashes.unwrap_or(1) < 3 {
            // What was done so far is kept; only the last few seconds are read again.
            return Err(Trouble::Later("The model stopped. It goes on from where it was in a moment.".into()));
        }
        // A broken download would fail for ever: the next try gets the video afresh.
        let _ = fs::remove_file(&task.media);
        Err(Trouble::Final(format!("This recording couldn’t be turned into text ({why}). Try again, or try another model.")))
    }
}

/// Speech models, AI models with their engine, and recordings being worked on. The installers remove the same folders
/// (`installer/`).
fn remove_downloads(dir: &std::path::Path) -> std::io::Result<()> {
    for name in ["models", "ai", "jobs"] {
        match fs::remove_dir_all(dir.join(name)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// Models we no longer offer.
const GONE: [&str; 2] = ["lite", "mini"];

/// Everyone gets the default model once, at the first start and when the default changes, whatever they used before.
/// Models that are here stay for whoever wants them back; what we don't offer any more goes.
fn move_to_default(saved: &mut Saved, dir: &std::path::Path) {
    if saved.default_model.as_deref() == Some(models::DEFAULT) {
        return;
    }
    let remove = |id: &str| {
        let _ = fs::remove_dir_all(dir.join("models").join(id));
    };
    for id in GONE {
        saved.models.remove(id);
        remove(id);
    }
    // The old default was downloaded without asking: a download that isn't finished stops.
    if saved.models.get("core").is_some_and(|m| !m.ready) {
        saved.models.remove("core");
        remove("core");
    }
    // A class that was begun with a model that is gone starts again with the new one.
    for j in &mut saved.jobs {
        if j.model.as_deref().is_some_and(|m| !saved.models.get(m).is_some_and(|s| s.ready)) {
            j.model = None;
        }
    }
    saved.default_model = Some(models::DEFAULT.into());
    saved.model = Some(models::DEFAULT.into());
    let m = saved.models.entry(models::DEFAULT.into()).or_default();
    *m = ModelState { wanted: !m.ready, ready: m.ready, ..Default::default() };
}

fn add(saved: &mut Saved, r: Recording, user_id: String) {
    if let Some(at) = saved.jobs.iter().position(|j| j.id == r.id) {
        if !saved.jobs[at].phase.over() {
            return;
        }
        saved.jobs.remove(at);
    }
    saved.jobs.push(Job {
        id: r.id,
        org_id: r.org_id,
        class_id: r.class_id,
        title: r.title,
        duration_sec: r.duration_sec,
        user_id,
        ..Default::default()
    });
}

/// Ends the process when we stop caring about it, whatever the reason.
struct Worker(Child);
impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn spawn_worker(task: &std::path::Path, log: &std::path::Path) -> std::io::Result<Child> {
    let mut c = Command::new(std::env::current_exe()?);
    c.arg("--transcribe").arg(task).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(fs::File::create(log)?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no console window
    }
    c.spawn()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uninstalling_leaves_no_models() {
        let dir = std::env::temp_dir().join(format!("debrief-gone-{}", std::process::id()));
        let core = Core::new(dir.clone(), "http://localhost:1".into(), Box::new(|| None)).unwrap();
        fs::create_dir_all(dir.join("models/swift")).unwrap();
        fs::create_dir_all(dir.join("ai/ai-quick")).unwrap();
        fs::write(dir.join("ai/ai-quick/model.gguf"), b"x").unwrap();
        core.remove_downloads().unwrap();
        assert!(["models", "ai", "jobs"].iter().all(|d| !dir.join(d).exists()));
        drop(core);
        // Installed again: the model that was used comes back by itself.
        let mut s = store::load(&dir);
        *s.models.get_mut(models::DEFAULT).unwrap() = ModelState { ready: true, ..Default::default() };
        store::save(&dir, &s).unwrap();
        let core = Core::new(dir.clone(), "http://localhost:1".into(), Box::new(|| None)).unwrap();
        assert!(core.lock().saved.models[models::DEFAULT].wanted);
        drop(core);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn everyone_moves_to_the_default_once() {
        let dir = std::env::temp_dir().join(format!("debrief-default-{}", std::process::id()));
        for id in ["core", "english-pro", "lite"] {
            fs::create_dir_all(dir.join("models").join(id)).unwrap();
        }
        let ready = || ModelState { ready: true, ..Default::default() };
        let job = |model: &str| Job { model: Some(model.into()), ..Default::default() };
        // From version 1.1: Lite in use, Core half downloaded, English Pro here.
        let mut s: Saved = serde_json::from_str(r#"{"startedBefore":true,"model":"lite"}"#).unwrap();
        s.models = [
            ("lite".to_string(), ready()),
            ("english-pro".into(), ready()),
            ("core".into(), ModelState { wanted: true, ..Default::default() }),
        ]
        .into();
        s.jobs = vec![job("lite"), job("english-pro")];
        move_to_default(&mut s, &dir);
        assert_eq!(s.model.as_deref(), Some(models::DEFAULT));
        assert!(s.models[models::DEFAULT].wanted);
        assert_eq!(s.models.keys().collect::<Vec<_>>(), ["english-pro", models::DEFAULT]);
        assert_eq!((s.jobs[0].model.as_deref(), s.jobs[1].model.as_deref()), (None, Some("english-pro")));
        let there = |id: &str| dir.join("models").join(id).exists();
        assert!(!there("lite") && !there("core") && there("english-pro"));

        // What they choose after that stays.
        s.model = Some("english-pro".into());
        move_to_default(&mut s, &dir);
        assert_eq!(s.model.as_deref(), Some("english-pro"));

        // A finished Core is kept, and a new computer downloads only the default.
        let mut s = Saved { model: Some("core".into()), models: [("core".to_string(), ready())].into(), ..Default::default() };
        move_to_default(&mut s, &dir);
        assert!(s.models["core"].ready && s.model.as_deref() == Some(models::DEFAULT));
        let mut s = Saved::default();
        move_to_default(&mut s, &dir);
        assert_eq!(s.models.iter().filter(|(_, m)| m.wanted).map(|(id, _)| id.as_str()).collect::<Vec<_>>(), [models::DEFAULT]);
        fs::remove_dir_all(&dir).unwrap();
    }
}
