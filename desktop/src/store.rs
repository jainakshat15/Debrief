//! What the app remembers between runs. Written to a new file and swapped in, with the previous one kept as a
//! backup, so losing power in the middle of a save never loses the queue.
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Turn every new recording into text without asking.
    pub auto_transcribe: bool,
    pub language: String,
    pub auto_update: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self { auto_transcribe: true, language: "auto".into(), auto_update: true }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    #[default]
    Waiting,
    Downloading,
    Transcribing,
    Sending,
    Done,
    Failed,
}
impl Phase {
    pub fn over(self) -> bool {
        matches!(self, Phase::Done | Phase::Failed)
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub org_id: String,
    pub class_id: String,
    pub title: String,
    pub duration_sec: Option<f64>,
    /// Whose recording it is: it waits while someone else is signed in.
    pub user_id: String,
    pub phase: Phase,
    pub paused: bool,
    /// 0 to 1 within the phase.
    pub progress: f64,
    /// Why it failed, or why it is trying again.
    pub message: Option<String>,
    pub model: Option<String>,
    pub language: Option<String>,
    pub crashes: u32,
    pub tries: u32,
    pub next_try: u64,
    pub finished_at: Option<u64>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ModelState {
    pub wanted: bool,
    pub paused: bool,
    pub ready: bool,
    pub message: Option<String>,
    pub tries: u32,
    pub next_try: u64,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Saved {
    pub settings: Settings,
    /// The default model this computer was last moved to. A new default reaches everyone once, whatever they used before;
    /// what they choose after that stays.
    pub default_model: Option<String>,
    pub model: Option<String>,
    pub models: BTreeMap<String, ModelState>,
    pub jobs: Vec<Job>,
    /// Recordings the teacher took off the list: not added again by themselves.
    pub skipped: Vec<String>,
    pub ai: AiSaved,
}

/// The AI that answers Debrief's questions on this computer.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AiSaved {
    pub models: BTreeMap<String, ModelState>,
    /// `builtin` or `ollama`.
    pub runtime: String,
    pub model: Option<String>,
    pub chosen_at: u64,
    /// Who chose it.
    pub user: Option<String>,
    /// Tried out, and Debrief knows about it.
    pub connected: bool,
    pub message: Option<String>,
    pub tries: u32,
    pub next_try: u64,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// 10 s, 20 s, 40 s … up to 5 minutes.
pub fn backoff(tries: u32) -> u64 {
    now() + (10u64 << tries.min(5)).min(300)
}

pub fn load(dir: &Path) -> Saved {
    ["state.json", "state.bak"]
        .iter()
        .find_map(|n| serde_json::from_slice(&fs::read(dir.join(n)).ok()?).ok())
        .unwrap_or_default()
}

pub fn save(dir: &Path, saved: &Saved) -> std::io::Result<()> {
    let (new, main, backup) = (dir.join("state.new"), dir.join("state.json"), dir.join("state.bak"));
    let mut file = fs::File::create(&new)?;
    file.write_all(&serde_json::to_vec(saved)?)?;
    file.sync_all()?;
    drop(file);
    if main.exists() {
        fs::rename(&main, &backup)?;
    }
    fs::rename(&new, &main)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn survives_a_broken_file() {
        let dir = std::env::temp_dir().join(format!("debrief-store-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let mut s = Saved { model: Some("core".into()), ..Default::default() };
        save(&dir, &s).unwrap();
        s.jobs.push(Job { id: "rec_1".into(), ..Default::default() });
        save(&dir, &s).unwrap();
        assert_eq!(load(&dir).jobs.len(), 1);
        fs::write(dir.join("state.json"), b"{\"mod").unwrap();
        assert_eq!(load(&dir).model.as_deref(), Some("core"));
        fs::write(dir.join("state.bak"), b"").unwrap();
        assert!(load(&dir).settings.auto_transcribe);
        // A file from a newer or older version still opens.
        fs::write(dir.join("state.json"), br#"{"jobs":[{"id":"a","new":1}],"settings":{"language":"hi"}}"#).unwrap();
        let s = load(&dir);
        assert!(s.settings.auto_update && s.settings.language == "hi" && s.jobs[0].phase == Phase::Waiting);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn waits_longer_each_time() {
        assert!((9..=11).contains(&(backoff(0) - now())));
        assert!((299..=301).contains(&(backoff(40) - now())));
    }
}
