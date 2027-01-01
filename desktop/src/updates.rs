//! New versions of the app itself. (The website inside it is always the newest.) Updates come from our GitHub releases
//! and are refused unless they carry our signature. There is only ever one to get: the newest. Versions in between are
//! skipped, also when one of them was downloaded already and waits for a restart.
use crate::{core::Core, store::now};
use serde_json::{json, Value};
use std::{
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};
use tauri::{utils::config::BundleType, utils::platform::bundle_type, AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const EVERY: Duration = Duration::from_secs(3600);

#[derive(Default)]
enum Stage {
    #[default]
    Current,
    Checking,
    Downloading,
}

#[derive(Default)]
struct Inner {
    stage: Stage,
    /// The newest version, if it is newer than this one.
    found: Option<Update>,
    /// Downloaded and checked. Kept until a newer one is completely here.
    ready: Option<(Update, Vec<u8>)>,
    done: u64,
    total: Option<u64>,
    message: Option<String>,
    checked_at: Option<u64>,
}

#[derive(Default)]
pub struct Updates(Mutex<Inner>);

impl Inner {
    /// The newest version is here and only waits for a restart.
    fn newest_ready(&self) -> bool {
        match (&self.ready, &self.found) {
            (Some((here, _)), Some(newest)) => here.version == newest.version,
            _ => false,
        }
    }
}

impl Updates {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn snapshot(&self) -> Value {
        let i = self.lock();
        let stage = match i.stage {
            Stage::Downloading => "downloading",
            _ if i.newest_ready() => "ready", // also while looking whether there is something newer still
            Stage::Checking => "checking",
            Stage::Current if i.found.is_some() => "available",
            Stage::Current => "current",
        };
        json!({
            "stage": stage, "version": i.found.as_ref().map(|u| &u.version), "notes": i.found.as_ref().and_then(|u| u.body.as_ref()),
            "doneBytes": i.done, "totalBytes": i.total, "message": i.message, "checkedAt": i.checked_at,
        })
    }
    pub fn ready(&self) -> bool {
        self.lock().ready.is_some()
    }
}

/// Looks for a new version; with automatic updates on, also gets it. `asked`: someone pressed the button and wants to
/// know when it doesn't work; otherwise we just try again later.
pub async fn check(app: &AppHandle, asked: bool) -> Result<(), String> {
    let found = look(app, Duration::from_secs(30)).await;
    if found.is_err() && asked {
        app.state::<Updates>().lock().message = Some("Couldn’t look for updates. Check your internet and try again.".into());
    }
    if found == Ok(true) && app.state::<Arc<Core>>().settings().auto_update {
        download(app).await?;
    }
    Ok(())
}

/// Asks what the newest version is. `true`: there is one to download.
async fn look(app: &AppHandle, patience: Duration) -> Result<bool, ()> {
    let state = app.state::<Updates>();
    {
        let mut i = state.lock();
        if !matches!(i.stage, Stage::Current) {
            return Ok(false);
        }
        (i.stage, i.message) = (Stage::Checking, None);
    }
    let result = async { app.updater_builder().timeout(patience).build()?.check().await }.await;
    let mut i = state.lock();
    i.stage = Stage::Current;
    match result {
        Ok(u) => {
            (i.checked_at, i.found) = (Some(now()), u);
            if i.found.is_none() {
                i.ready = None; // that version was taken back
            }
            Ok(i.found.is_some() && !i.newest_ready())
        }
        Err(e) => {
            log::warn!("update check: {e}");
            Err(())
        }
    }
}

async fn download(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<Updates>();
    let update = {
        let mut i = state.lock();
        if !matches!(i.stage, Stage::Current) || i.newest_ready() {
            return Ok(());
        }
        let Some(u) = i.found.clone() else { return Ok(()) };
        (i.stage, i.done, i.total, i.message) = (Stage::Downloading, 0, None, None);
        u
    };
    let result = update
        .download(
            |n, total| {
                let mut i = state.lock();
                (i.done, i.total) = (i.done + n as u64, total);
            },
            || {},
        )
        .await;
    let mut i = state.lock();
    i.stage = Stage::Current;
    match result {
        Ok(bytes) => {
            i.ready = Some((update, bytes));
            Ok(())
        }
        Err(e) => {
            log::warn!("update download: {e}");
            i.message = Some("The update didn’t download. Try again.".into());
            Err(i.message.clone().unwrap_or_default())
        }
    }
}

/// Puts the new version in place. Work that is running stops here and goes on in the new version.
pub async fn install(app: &AppHandle, restart: bool) -> Result<(), String> {
    let state = app.state::<Updates>();
    if restart {
        // Someone is waiting, so straight to the newest: one may have come out since the last look. Without internet the
        // one that is here will do.
        let _ = look(app, Duration::from_secs(8)).await;
        if let Err(e) = download(app).await {
            if !state.ready() {
                return Err(e);
            }
        }
    }
    let (update, bytes) = {
        let mut i = state.lock();
        if matches!(i.stage, Stage::Downloading) {
            return Err("The newest version is still downloading. Try again in a moment.".into());
        }
        let Some(ready) = i.ready.take() else {
            return Err(if i.found.is_some() { "The update isn’t ready yet." } else { "You already have the newest version." }.into());
        };
        ready
    };
    app.state::<Arc<Core>>().quit();
    // On Windows this ends the app and the installer takes over.
    if let Err(e) = update.clone().restart_after_install(restart).install(&bytes) {
        log::error!("update install: {e}");
        let mut i = state.lock();
        (i.ready, i.message) = (Some((update, bytes)), Some("The update couldn’t be installed. Download the app again from the website.".into()));
        drop(i);
        if restart {
            app.restart(); // the background work was stopped: come back whole, in the old version
        }
        return Err("The update couldn’t be installed.".into());
    }
    if restart {
        app.restart();
    }
    Ok(())
}

/// Closing the app is a good moment to update: nobody waits for it. (Linux packages ask for a password, so not there.)
pub fn install_on_exit(app: &AppHandle) {
    let auto = app.state::<Arc<Core>>().settings().auto_update;
    if auto && app.state::<Updates>().ready() && !matches!(bundle_type(), Some(BundleType::Deb | BundleType::Rpm)) {
        let _ = tauri::async_runtime::block_on(install(app, false));
    }
}

pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(8)); // let the window open first
        loop {
            let _ = tauri::async_runtime::block_on(check(&app, false));
            std::thread::sleep(EVERY);
        }
    });
}
