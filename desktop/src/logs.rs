//! `debrief.log` next to the saved state, for when someone needs help. No names, titles or text from classes.
use std::{fs::File, io::Write, path::Path, sync::Mutex};

struct Log(Mutex<File>);
impl log::Log for Log {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.level() <= log::Level::Warn || m.target().starts_with("debrief")
    }
    fn log(&self, r: &log::Record) {
        if self.enabled(r.metadata()) {
            if let Ok(mut f) = self.0.lock() {
                let _ = writeln!(f, "{} {} {}: {}", crate::store::now(), r.level(), r.target(), r.args());
            }
        }
    }
    fn flush(&self) {}
}

pub fn start(dir: &Path) {
    let path = dir.join("debrief.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 2 << 20) {
        let _ = std::fs::rename(&path, dir.join("debrief.old.log"));
    }
    if let Ok(file) = File::options().create(true).append(true).open(path) {
        if log::set_boxed_logger(Box::new(Log(Mutex::new(file)))).is_ok() {
            log::set_max_level(log::LevelFilter::Info);
        }
    }
    std::panic::set_hook(Box::new(|p| log::error!("panic: {p}")));
}
