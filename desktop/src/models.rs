//! The speech models we offer (`models.json`, also shown on the website) and which one fits this computer.
use crate::worker::Kind;
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::LazyLock};

#[derive(Debug, Deserialize)]
pub struct ModelFile {
    pub name: String,
    pub size: u64,
    pub sha256: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub tags: Vec<String>,
    pub languages: Vec<String>,
    pub kind: Kind,
    pub ram_gb: f64,
    pub cores: usize,
    pub repo: String,
    pub revision: String,
    pub files: Vec<ModelFile>,
}

pub static MODELS: LazyLock<Vec<Model>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../models.json")).expect("models.json is checked by a test"));

pub fn find(id: &str) -> Option<&'static Model> {
    MODELS.iter().find(|m| m.id == id)
}

impl Model {
    pub fn size(&self) -> u64 {
        self.files.iter().map(|f| f.size).sum()
    }
    pub fn url(&self, file: &ModelFile) -> String {
        format!("https://huggingface.co/{}/resolve/{}/{}", self.repo, self.revision, file.name)
    }
    pub fn on_disk(&self, dir: &Path) -> bool {
        self.files.iter().all(|f| std::fs::metadata(dir.join(&f.name)).is_ok_and(|m| m.len() == f.size))
    }
    pub fn fit(&self, hw: &Hardware) -> Fit {
        if hw.ram_gb < self.ram_gb * 0.7 {
            Fit::TooBig
        } else if hw.ram_gb < self.ram_gb || hw.cores < self.cores {
            Fit::Slow
        } else {
            Fit::Good
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Fit {
    Good,
    Slow,
    TooBig,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    pub cpu: String,
    /// Logical processors.
    pub cores: usize,
    /// Real ones: what an AI model can use.
    pub real_cores: usize,
    /// These run AI models on their graphics part, several times faster.
    pub apple_chip: bool,
    pub ram_gb: f64,
}

impl Hardware {
    pub fn read() -> Self {
        use sysinfo::{CpuRefreshKind, MemoryRefreshKind, RefreshKind, System};
        let s = System::new_with_specifics(
            RefreshKind::nothing().with_cpu(CpuRefreshKind::nothing()).with_memory(MemoryRefreshKind::nothing().with_ram()),
        );
        Self {
            cpu: s.as_ref().ok().and_then(|s| s.cpus().first()).map_or(String::new(), |c| c.brand().trim().to_string()),
            cores: std::thread::available_parallelism().map_or(2, |n| n.get()),
            real_cores: System::physical_core_count().unwrap_or(2),
            apple_chip: cfg!(all(target_os = "macos", target_arch = "aarch64")),
            ram_gb: (s.as_ref().map_or(0, |s| s.total_memory()) as f64 / (1u64 << 30) as f64 * 10.0).round() / 10.0,
        }
    }
    /// Leaves room for the class, the browser and everything else that is open.
    pub fn threads(&self) -> i32 {
        (self.cores / 2).clamp(1, 4) as i32
    }
    pub fn ai_threads(&self) -> usize {
        self.real_cores.clamp(1, 8)
    }
    /// The best general model that runs well here (English Pro is a choice, never a guess).
    pub fn suggestion(&self) -> &'static str {
        let general = || MODELS.iter().filter(|m| m.id != "english-pro");
        general().find(|m| m.fit(self) == Fit::Good).or(general().last()).map_or("mini", |m| &m.id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hw(ram_gb: f64, cores: usize) -> Hardware {
        Hardware { cpu: String::new(), cores, real_cores: cores / 2, apple_chip: false, ram_gb }
    }

    #[test]
    fn suggests_what_fits() {
        assert_eq!(hw(7.7, 8).suggestion(), "core");
        assert_eq!(hw(3.8, 4).suggestion(), "lite");
        assert_eq!(hw(7.7, 2).suggestion(), "lite");
        assert_eq!(hw(1.5, 1).suggestion(), "mini");
        assert_eq!(find("core").unwrap().fit(&hw(3.8, 4)), Fit::TooBig);
        assert_eq!((hw(4.0, 2).threads(), hw(32.0, 12).threads()), (1, 4));
    }

    #[test]
    fn the_catalogue_is_complete() {
        for m in MODELS.iter() {
            assert_eq!(m.revision.len(), 40, "{}: pinned to one revision", m.id);
            assert!(m.files.iter().all(|f| f.sha256.is_some() || f.size < 1_000_000), "{}: big files are checked", m.id);
        }
    }
}
