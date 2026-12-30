//! New versions of the app itself. (The website inside it is always the newest.) Updates come from our GitHub releases
//! and are refused unless they carry our signature.
use crate::{core::Core, store::now};
use serde_json::{json, Value};
use std::{
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};
use tauri::{utils::config::BundleType, utils::platform::bundle_type, AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const EVERY: Duration = Duration::from_secs(6 * 3600);

#[derive(Default)]
enum Stage {
    #[default]
    Current,
    Checking,
    Downloading,
    Ready(Vec<u8>),
}

#[derive(Default)]
struct Inner {
    stage: Stage,
    found: Option<Update>,
    done: u64,
    total: Option<u64>,
    message: Option<String>,
    checked_at: Option<u64>,
}

#[derive(Default)]
pub struct Updates(Mutex<Inner>);

impl Updates {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn snapshot(&self) -> Value {
        let i = self.lock();
        let stage = match i.stage {
            Stage::Checking => "checking",
            Stage::Downloading => "downloading",
            Stage::Ready(_) => "ready",
            Stage::Current if i.found.is_some() => "available",
            Stage::Current => "current",
        };
        json!({
            "stage": stage, "version": i.found.as_ref().map(|u| &u.version), "notes": i.found.as_ref().and_then(|u| u.body.as_ref()),
            "doneBytes": i.done, "totalBytes": i.total, "message": i.message, "checkedAt": i.checked_at,
        })
    }
    pub fn ready(&self) -> bool {
        matches!(self.lock().stage, Stage::Ready(_))
    }
}

/// Looks for a new version; with automatic updates on, also gets it. `asked`: someone pressed the button and wants to
/// know when it doesn't work; otherwise we just try again later.
pub async fn check(app: &AppHandle, asked: bool) -> Result<(), String> {
    let state = app.state::<Updates>();
    {
        let mut i = state.lock();
        if !matches!(i.stage, Stage::Current) {
            return Ok(());
        }
        (i.stage, i.message) = (Stage::Checking, None);
    }
    let result = async { app.updater_builder().timeout(Duration::from_secs(30)).build()?.check().await }.await;
    let found = {
        let mut i = state.lock();
        i.stage = Stage::Current;
        match result {
            Ok(u) => {
                (i.checked_at, i.found) = (Some(now()), u);
                i.found.is_some()
            }
            Err(e) => {
                log::warn!("update check: {e}");
                i.message = asked.then(|| "Couldn’t look for updates. Check your internet and try again.".into());
                return Ok(());
            }
        }
    };
    if found && app.state::<Arc<Core>>().settings().auto_update {
        download(app).await?;
    }
    Ok(())
}

async fn download(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<Updates>();
    let update = {
        let mut i = state.lock();
        if !matches!(i.stage, Stage::Current) {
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
    match result {
        Ok(bytes) => {
            i.stage = Stage::Ready(bytes);
            Ok(())
        }
        Err(e) => {
            log::warn!("update download: {e}");
            i.stage = Stage::Current;
            i.message = Some("The update didn’t download. Try again.".into());
            Err(i.message.clone().unwrap_or_default())
        }
    }
}

/// Puts the new version in place. Work that is running stops here and goes on in the new version.
pub async fn install(app: &AppHandle, restart: bool) -> Result<(), String> {
    if !app.state::<Updates>().ready() {
        download(app).await?;
    }
    let state = app.state::<Updates>();
    let (update, bytes) = {
        let mut i = state.lock();
        let Some(update) = i.found.clone() else { return Err("You already have the newest version.".into()) };
        let Stage::Ready(bytes) = std::mem::take(&mut i.stage) else { return Err("The update isn’t ready yet.".into()) };
        (update, bytes)
    };
    app.state::<Arc<Core>>().quit();
    // On Windows this ends the app and the installer takes over.
    if let Err(e) = update.restart_after_install(restart).install(&bytes) {
        log::error!("update install: {e}");
        let mut i = state.lock();
        (i.stage, i.message) = (Stage::Ready(bytes), Some("The update couldn’t be installed. Download the app again from the website.".into()));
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
