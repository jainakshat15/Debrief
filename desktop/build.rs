fn main() {
    // The only things a web page can ask of the app. Permissions are made from this list (`allow-app-state`, …).
    const COMMANDS: &[&str] = &[
        "app_state",
        "model_action",
        "job_action",
        "ai_action",
        "ai_wake",
        "transcribe",
        "check_recordings",
        "set_settings",
        "update_action",
        "uninstall",
        "open_external",
    ];
    let app = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("the app's configuration is valid");
}
