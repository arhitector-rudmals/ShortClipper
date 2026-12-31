mod commands;
mod config;
mod error;
mod media;

use commands::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::get_config,
            commands::save_config,
            commands::get_default_output_dir,
            commands::check_tools,
            commands::resolve_source,
            commands::download_source,
            commands::analyze_source,
            commands::plan_clips,
            commands::generate_subtitles,
            commands::subtitle_sample,
            commands::subtitle_cues,
            commands::render_clips,
            commands::cancel_render,
            commands::get_history,
            commands::clear_history,
            commands::copy_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
