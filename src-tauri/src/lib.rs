use tauri::Manager;

mod commands;
mod fsx;
mod logging;
mod model;
mod storage;
mod tray;

use storage::app_state::AppState;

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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let state = AppState::init(config_dir)?;
            let shared = state.shared();
            logging::init(app.handle(), shared)?;
            app.manage(state);
            if let Err(err) = tray::init(app.handle()) {
                log::warn!("tray icon could not be initialized: {err}");
            }
            log::info!(
                "Sujian {} started, config at {}",
                app.package_info().version,
                app.path().app_config_dir()?.display()
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_state_get,
            commands::workspace_open,
            commands::workspace_create,
            commands::workspace_recent_remove,
            commands::workspace_settings_update,
            commands::tree_read,
            commands::notebook_create,
            commands::section_create,
            commands::page_create,
            commands::page_read,
            commands::page_save,
            commands::page_tags_update,
            commands::history_list,
            commands::history_read,
            commands::history_snapshot_create,
            commands::history_restore,
            commands::trash_list,
            commands::trash_restore,
            commands::trash_purge,
            commands::trash_empty,
            commands::node_rename,
            commands::node_delete,
            commands::node_move,
            commands::page_move,
            commands::search,
            commands::index_rebuild,
            commands::index_status,
            commands::index_tags,
            commands::export_page,
            commands::image_save,
            commands::image_read,
            commands::mindmap_save,
            commands::mindmap_load,
            commands::mindmap_duplicate,
            commands::draw_save,
            commands::draw_load,
            commands::ink_save,
            commands::ink_load,
            commands::pdf_import,
            commands::pdf_read,
            commands::pdf_annotations_load,
            commands::pdf_annotations_save,
            commands::pdf_summary_export,
            commands::pdf_export,
            commands::app_settings_get,
            commands::app_settings_update,
            commands::app_info,
            commands::open_data_dir,
            commands::open_log_dir,
            commands::window_hide_to_tray,
            commands::window_show,
            commands::app_exit,
            commands::backup_export,
            commands::backup_restore,
            commands::page_export_html,
            commands::page_export_png,
            commands::asset_svg_read,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Sujian");
}
