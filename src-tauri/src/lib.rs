use tauri::Manager;

#[cfg(test)]
#[allow(dead_code)]
mod commands;
#[cfg(test)]
mod fsx;
#[cfg(test)]
mod model;
#[cfg(test)]
mod storage;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .run(tauri::generate_context!())
        .expect("failed to run Sujian");
}
