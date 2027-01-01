#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod core;
mod logs;
mod models;
mod net;
mod shell;
mod store;
mod updates;
mod worker;

use std::sync::Arc;
use tauri::{Manager, RunEvent};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--transcribe") {
        std::process::exit(worker::main(args.get(2).map_or("", String::as_str)));
    }

    if args.get(1).map(String::as_str) == Some("--engine") {
        std::process::exit(core::ai::keep_engine(&args[2..]));
    }

    let app = tauri::Builder::default()
        // A second start brings the open window forward: two apps would fight over the queue.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            shell::app_state,
            shell::model_action,
            shell::job_action,
            shell::ai_action,
            shell::ai_wake,
            shell::transcribe,
            shell::check_recordings,
            shell::set_settings,
            shell::update_action,
            shell::uninstall,
            shell::open_external,
        ])
        .setup(|app| {
            let dir = shell::data_dir(app.handle())?;
            std::fs::create_dir_all(&dir)?;
            logs::start(&dir);
            let handle = app.handle().clone();
            let core = core::Core::new(dir, shell::site(), Box::new(move || shell::cookies(&handle)))?;
            app.manage(core.clone());
            app.manage(updates::Updates::default());
            #[cfg(feature = "dev-site")]
            app.add_capability(
                tauri::ipc::CapabilityBuilder::new("dev-site").window("main").remote(format!("{}/*", shell::site())).permission("website"),
            )?;
            shell::open_window(app.handle())?;
            core.start();
            updates::start(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(e) => {
            log::error!("can't start: {e}");
            eprintln!("Debrief can't start: {e}");
            std::process::exit(1);
        }
    };
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Arc<core::Core>>().quit();
            updates::install_on_exit(app);
        }
    });
}
