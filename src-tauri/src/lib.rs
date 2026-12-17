mod project;
mod services;

#[tauri::command]
fn get_cli_file_path() -> Option<String> {
  std::env::args().skip(1).next()
}

#[tauri::command]
async fn open_meapps_signup() -> Result<(), String> {
  open_meapps_auth_page("https://meapps.vercel.app/auth?tab=signup&source=desktop").await
}

#[tauri::command]
async fn open_meapps_recovery() -> Result<(), String> {
  open_meapps_auth_page("https://meapps.vercel.app/auth?tab=recovery&source=desktop").await
}

async fn open_meapps_auth_page(url: &'static str) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || open::that_detached(url).map_err(project::error))
  .await
  .map_err(project::error)?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .manage(project::Project::default())
    .invoke_handler(tauri::generate_handler![
      get_cli_file_path, open_meapps_signup, open_meapps_recovery, project::save_document, project::set_project, project::trust_project,
      project::recent_projects, project::resume_project, project::load_project_session,
      project::save_project_session,
      project::cancel_search, project::search_project, project::start_terminal, project::terminal_input,
      project::terminal_resize, project::close_terminal, project::project_git,
      services::toolchain, services::select_python, services::project_scripts, services::run_project_task,
      services::start_language, services::language_message
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building meIDE application");
}
