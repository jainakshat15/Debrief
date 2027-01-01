//! The window. It shows the live website, so the app looks and works exactly like it and is never behind; only what
//! a web page can't do (models, background work, updates) lives in the app itself.
use crate::{
    core::{Core, Recording},
    store::Settings,
    updates::{self, Updates},
};
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{
    webview::{DownloadEvent, NewWindowResponse, PageLoadEvent},
    AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_opener::OpenerExt;

const MAIN: &str = "main";

/// Windows: an app doesn't bounce at the end of a page, zoom with two fingers or go back on a swipe. Setting this
/// replaces wry's own arguments, so its three switched-off features are repeated here.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,ElasticOverscroll \
     --disable-pinch --overscroll-history-navigation=0";

/// The website. Only test builds (`--features dev-site`) can be pointed somewhere else.
pub fn site() -> String {
    #[cfg(feature = "dev-site")]
    if let Ok(url) = std::env::var("DEBRIEF_SITE") {
        return url;
    }
    "https://debrief.yourwingmanai.com".into()
}

/// The website's cookies, for the background work: the person signs in once, in the window.
pub fn cookies(app: &AppHandle) -> Option<String> {
    let url: Url = site().parse().ok()?;
    let list = app.get_webview_window(MAIN)?.cookies_for_url(url).ok()?;
    let header = list.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; ");
    header.contains("session_token=").then_some(header)
}

fn is_ours(url: &Url) -> bool {
    let site: Url = site().parse().expect("the site address is a constant");
    url.origin() == site.origin()
}

/// Test builds keep everything in their own folder (`DEBRIEF_DATA`), away from an installed app.
pub fn data_dir(app: &AppHandle) -> tauri::Result<std::path::PathBuf> {
    #[cfg(feature = "dev-site")]
    if let Ok(dir) = std::env::var("DEBRIEF_DATA") {
        return Ok(dir.into());
    }
    app.path().app_local_data_dir()
}

fn open_in_browser(app: &AppHandle, url: &str) {
    #[cfg(feature = "dev-site")]
    if let Ok(dir) = std::env::var("DEBRIEF_DATA") {
        let _ = std::fs::write(std::path::Path::new(&dir).join("opened.txt"), url); // tests read what would have opened
        return;
    }
    if let Err(e) = app.opener().open_url(url, None::<&str>) {
        log::warn!("can't open the browser: {e}");
    }
}

/// `true`: show it in the app. Everything that isn't Debrief opens in the browser.
fn stays_here(app: &AppHandle, url: &Url) -> bool {
    match url.scheme() {
        "http" | "https" if url.host_str() == Some("tauri.localhost") => true, // our start page on Windows
        "http" | "https" if is_ours(url) => {
            // Google refuses to ask for permission inside an app: the page that starts it opens in the browser.
            let google = url.path().starts_with("/api/drive/connect");
            if google {
                open_in_browser(app, &format!("{}/teach/recorder", site()));
            }
            !google
        }
        "http" | "https" | "mailto" | "tel" => {
            open_in_browser(app, url.as_str());
            false
        }
        "tauri" | "about" | "blob" | "data" => true,
        _ => false,
    }
}

pub fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let about = json!({ "version": app.package_info().version.to_string(), "os": std::env::consts::OS, "site": site() });
    let (nav, new, down) = (app.clone(), app.clone(), app.clone());
    let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Debrief")
        .data_directory(data_dir(app)?.join("web"))
        .inner_size(1280.0, 820.0)
        .min_inner_size(380.0, 560.0)
        .prevent_overflow() // small screens: never taller or wider than the free area
        .center()
        .zoom_hotkeys_enabled(true)
        .additional_browser_args(BROWSER_ARGS)
        .disable_drag_drop_handler() // the website has its own drag and drop
        .initialization_script(format!("window.debriefApp = Object.freeze({about});"))
        .on_navigation(move |url| stays_here(&nav, url))
        .on_new_window(move |url, _| {
            if is_ours(&url) && url.path().starts_with("/api/") {
                return NewWindowResponse::Allow; // a file from Debrief: it needs our sign-in
            }
            if is_ours(&url) {
                if let Some(w) = new.get_webview_window(MAIN) {
                    let _ = w.navigate(url);
                }
            } else {
                stays_here(&new, &url);
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, event| {
            if let DownloadEvent::Requested { destination, .. } = event {
                if !cfg!(windows) {
                    if let (Ok(dir), Some(name)) = (down.path().download_dir(), destination.file_name()) {
                        *destination = free_name(&dir.join(name));
                    }
                }
            }
            true
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished && is_ours(page.url()) {
                window.state::<Arc<Core>>().check_now(); // someone may have just signed in
            }
        })
        .build()?;
    window.set_focus()
}

/// "notes.pdf" → "notes (1).pdf" when it exists (browsers do this for us on Windows).
fn free_name(path: &std::path::Path) -> std::path::PathBuf {
    let (stem, ext) = (path.file_stem().unwrap_or_default().to_string_lossy(), path.extension().map(|e| e.to_string_lossy()));
    (0..1000)
        .map(|n| match (n, &ext) {
            (0, _) => path.to_path_buf(),
            (n, Some(e)) => path.with_file_name(format!("{stem} ({n}).{e}")),
            (n, None) => path.with_file_name(format!("{stem} ({n})")),
        })
        .find(|p| !p.exists())
        .unwrap_or_else(|| path.to_path_buf())
}

// ------------------------------------------------------------------------ what the website may ask for (see build.rs)

#[tauri::command(async)]
pub fn app_state(core: State<'_, Arc<Core>>, updates: State<'_, Updates>, app: AppHandle) -> Value {
    let mut s = core.snapshot();
    s["version"] = json!(app.package_info().version.to_string());
    s["os"] = json!(std::env::consts::OS);
    s["update"] = updates.snapshot();
    s["uninstall"] = json!(if itself().is_some() { "here" } else { "system" });
    s
}

#[tauri::command(async)]
pub fn model_action(core: State<'_, Arc<Core>>, id: String, action: String) -> Result<(), String> {
    core.model_action(&id, &action)
}

#[tauri::command(async)]
pub fn job_action(core: State<'_, Arc<Core>>, id: String, action: String) -> Result<(), String> {
    core.job_action(&id, &action)
}

#[tauri::command(async)]
pub fn ai_action(core: State<'_, Arc<Core>>, runtime: String, id: String, action: String) -> Result<(), String> {
    core.ai_action(&runtime, &id, &action)
}

#[tauri::command(async)]
pub fn ai_wake(core: State<'_, Arc<Core>>) {
    core.ai_wake();
}

#[tauri::command(async)]
pub fn transcribe(core: State<'_, Arc<Core>>, recording: Recording, user_id: Option<String>) -> Result<(), String> {
    // The id becomes a folder name.
    if !recording.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') || recording.id.is_empty() {
        return Err("Unknown recording".into());
    }
    core.transcribe(recording, user_id);
    Ok(())
}

#[tauri::command(async)]
pub fn check_recordings(core: State<'_, Arc<Core>>) {
    core.check_now();
}

#[tauri::command(async)]
pub fn set_settings(core: State<'_, Arc<Core>>, settings: Settings) -> Result<(), String> {
    if !["auto", "hi", "en"].contains(&settings.language.as_str()) {
        return Err("Unknown language".into());
    }
    core.set_settings(settings);
    Ok(())
}

#[tauri::command]
pub async fn update_action(app: AppHandle, action: String) -> Result<(), String> {
    match action.as_str() {
        "check" => updates::check(&app, true).await,
        "install" => updates::install(&app, true).await,
        _ => Err("Unknown action".into()),
    }
}

/// The app's own file or folder where no uninstaller exists: on a Mac, and the single-file version for Linux. Throwing
/// those away can't run anything, so the models would stay behind.
fn itself() -> Option<std::path::PathBuf> {
    if cfg!(target_os = "macos") {
        return bundle(&std::env::current_exe().ok()?);
    }
    std::env::var_os("APPIMAGE").filter(|_| cfg!(target_os = "linux")).map(Into::into)
}

/// `/Applications/Debrief.app/Contents/MacOS/debrief` → `/Applications/Debrief.app`
fn bundle(program: &std::path::Path) -> Option<std::path::PathBuf> {
    program.ancestors().find(|p| p.extension().is_some_and(|e| e == "app")).map(Into::into)
}

/// Removes the models and the app, and ends it.
#[tauri::command(async)]
pub fn uninstall(core: State<'_, Arc<Core>>, app: AppHandle) -> Result<(), String> {
    let me = itself().ok_or("Uninstall Debrief in your computer’s settings.")?;
    if let Err(e) = core.remove_downloads() {
        log::error!("uninstall: {e}");
        app.restart(); // the background work was stopped: come back whole
    }
    let gone = if me.is_dir() { std::fs::remove_dir_all(&me) } else { std::fs::remove_file(&me) };
    if let Err(e) = gone {
        // No right to delete it: show it, so only the app itself is left to throw away.
        log::warn!("uninstall: {e}");
        let _ = app.opener().reveal_item_in_dir(&me);
    }
    std::process::exit(0); // at once: the usual goodbye would install a waiting update
}

#[tauri::command(async)]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let url: Url = url.parse().map_err(|_| "Not a web address")?;
    if url.scheme() != "https" && !is_ours(&url) {
        return Err("Not a web address".into());
    }
    open_in_browser(&app, url.as_str());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_files_that_exist() {
        let dir = std::env::temp_dir().join(format!("debrief-names-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("notes.pdf");
        assert_eq!(free_name(&file), file);
        std::fs::write(&file, b"").unwrap();
        assert_eq!(free_name(&file), dir.join("notes (1).pdf"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn finds_the_mac_app() {
        let at = |p: &str| bundle(std::path::Path::new(p));
        assert_eq!(at("/Applications/Debrief.app/Contents/MacOS/debrief"), Some("/Applications/Debrief.app".into()));
        assert_eq!(at("/home/me/debrief/target/debug/debrief"), None);
    }

    #[test]
    fn knows_its_own_site() {
        assert!(is_ours(&"https://debrief.yourwingmanai.com/teach".parse().unwrap()));
        assert!(!is_ours(&"https://debrief.yourwingmanai.com.evil.test/".parse().unwrap()));
        assert!(!is_ours(&"http://debrief.yourwingmanai.com/".parse().unwrap()));
    }
}
