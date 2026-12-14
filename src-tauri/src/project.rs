use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    ffi::OsStr,
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};
use tauri::{AppHandle, Manager, State, ipc::Channel};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_fs::FsExt;

type Result<T> = std::result::Result<T, String>;
pub(crate) fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Default)]
pub struct Project {
    root: Mutex<Option<PathBuf>>,
    trusted: Mutex<Option<PathBuf>>,
    terminal: Mutex<Option<Terminal>>,
    search: AtomicU64,
    search_child: Mutex<Option<Arc<Mutex<std::process::Child>>>>,
    pub(crate) services: Mutex<crate::services::Processes>,
}

struct Terminal {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
}

impl Drop for Terminal {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}

pub(crate) fn scope(app: &AppHandle, path: &Path) -> Result<()> {
    if app.fs_scope().is_allowed(path) {
        Ok(())
    } else {
        Err("Path is outside the files selected in meIDE.".into())
    }
}

pub(crate) fn root(project: &Project, require_trust: bool) -> Result<PathBuf> {
    let path = project
        .root
        .lock()
        .map_err(error)?
        .clone()
        .ok_or("Open a project folder first.")?;
    if require_trust && project.trusted.lock().map_err(error)?.as_ref() != Some(&path) {
        return Err("Trust this project before starting a tool.".into());
    }
    Ok(path)
}

fn trust_file(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(error)?
        .join("trusted-folders.json"))
}

fn recent_file(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(error)?
        .join("recent-folders.json"))
}

fn recent(app: &AppHandle) -> Vec<PathBuf> {
    recent_file(app)
        .ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub fn recent_projects(app: AppHandle) -> Vec<PathBuf> {
    recent(&app)
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEntry {
    relative_path: String,
    draft_only: bool,
    active: bool,
    dirty: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    base_content: Option<String>,
}

fn session_file(app: &AppHandle, project: &Project, path: &Path) -> Result<PathBuf> {
    let root = root(project, false)?;
    if dunce::canonicalize(path).map_err(error)? != root {
        return Err("The active workspace changed.".into());
    }
    let id = Sha256::digest(root.to_string_lossy().as_bytes());
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(error)?
        .join("sessions")
        .join(format!("{id:x}.json")))
}

#[tauri::command]
pub async fn load_project_session(
    app: AppHandle,
    project: State<'_, Project>,
    path: PathBuf,
) -> Result<Option<Vec<SessionEntry>>> {
    let file = session_file(&app, &project, &path)?;
    tauri::async_runtime::spawn_blocking(move || match fs::read(file) {
        Ok(contents) => serde_json::from_slice(&contents).map(Some).map_err(error),
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(cause) => Err(error(cause)),
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub async fn save_project_session(
    app: AppHandle,
    project: State<'_, Project>,
    path: PathBuf,
    entries: Vec<SessionEntry>,
) -> Result<()> {
    let file = session_file(&app, &project, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(file.parent().ok_or("Invalid session path.")?).map_err(error)?;
        write_atomic(&file, &serde_json::to_vec(&entries).map_err(error)?, true)
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub fn resume_project(app: AppHandle, index: usize) -> Result<PathBuf> {
    let paths = recent(&app);
    let path = paths
        .get(index)
        .ok_or("That project is no longer recent.")?;
    let safe = dunce::canonicalize(path).map_err(error)?;
    if &safe != path || !safe.is_dir() {
        return Err("Select the folder again. Its location changed.".into());
    }
    app.fs_scope().allow_directory(&safe, true).map_err(error)?;
    Ok(safe)
}

fn trusted_folders(app: &AppHandle) -> Result<Vec<PathBuf>> {
    match fs::read(trust_file(app)?) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(error),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(error(e)),
    }
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8], overwrite: bool) -> Result<()> {
    let parent = path.parent().ok_or("Invalid target path.")?;
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(error)?;
    file.write_all(bytes).map_err(error)?;
    file.as_file().sync_all().map_err(error)?;
    if overwrite {
        file.persist(path).map_err(error)?;
    } else {
        file.persist_noclobber(path).map_err(error)?;
    }
    Ok(())
}

#[tauri::command]
pub fn save_document(
    app: AppHandle,
    path: PathBuf,
    expected: Option<String>,
    content: String,
) -> Result<bool> {
    scope(&app, &path)?;
    match (fs::read(&path), expected) {
        (Ok(previous), Some(expected)) if previous == expected.as_bytes() => {
            write_atomic(&path, content.as_bytes(), true)?;
            Ok(true)
        }
        (Err(e), None) if e.kind() == std::io::ErrorKind::NotFound => {
            write_atomic(&path, content.as_bytes(), false)?;
            Ok(true)
        }
        (Err(e), _) if e.kind() != std::io::ErrorKind::NotFound => Err(error(e)),
        _ => Ok(false),
    }
}

#[tauri::command]
pub fn set_project(
    app: AppHandle,
    project: State<'_, Project>,
    path: Option<PathBuf>,
) -> Result<bool> {
    let next = path
        .map(|path| {
            scope(&app, &path)?;
            let path = dunce::canonicalize(path).map_err(error)?;
            if path.is_dir() {
                Ok(path)
            } else {
                Err("Select a folder.".to_owned())
            }
        })
        .transpose()?;
    let trusted = next
        .as_ref()
        .is_some_and(|p| trusted_folders(&app).is_ok_and(|items| items.contains(p)));
    if let Some(path) = &next {
        let file = recent_file(&app)?;
        fs::create_dir_all(file.parent().ok_or("Invalid data path.")?).map_err(error)?;
        let mut paths = recent(&app);
        paths.retain(|item| item != path);
        paths.insert(0, path.clone());
        paths.truncate(12);
        write_atomic(&file, &serde_json::to_vec(&paths).map_err(error)?, true)?;
    }
    let mut current = project.root.lock().map_err(error)?;
    stop_search(&project);
    project.terminal.lock().map_err(error)?.take();
    project.services.lock().map_err(error)?.stop_all();
    *project.trusted.lock().map_err(error)? = next.clone().filter(|_| trusted);
    *current = next;
    Ok(trusted)
}

#[tauri::command]
pub async fn trust_project(app: AppHandle, project: State<'_, Project>) -> Result<bool> {
    let path = root(&project, false)?;
    if root(&project, true).is_ok() {
        return Ok(true);
    }
    let dialog_app = app.clone();
    let prompt = format!(
        "Allow meIDE to run development tools and project scripts in this folder?\n\n{}",
        path.display()
    );
    let accepted = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .message(prompt)
            .title("Trust workspace / เชื่อถือเวิร์กสเปซ")
            .buttons(MessageDialogButtons::OkCancel)
            .blocking_show()
    })
    .await
    .map_err(error)?;
    if !accepted {
        return Ok(false);
    }
    let current = project.root.lock().map_err(error)?;
    if current.as_ref() != Some(&path) {
        return Ok(false);
    }
    let file = trust_file(&app)?;
    fs::create_dir_all(file.parent().ok_or("Invalid data path.")?).map_err(error)?;
    let mut folders = trusted_folders(&app)?;
    if !folders.contains(&path) {
        folders.push(path.clone());
    }
    write_atomic(&file, &serde_json::to_vec(&folders).map_err(error)?, true)?;
    *project.trusted.lock().map_err(error)? = Some(path);
    Ok(true)
}

fn stop_search(project: &Project) -> u64 {
    let token = project.search.fetch_add(1, Ordering::SeqCst) + 1;
    if let Ok(mut current) = project.search_child.lock() {
        if let Some(child) = current.take() {
            if let Ok(mut child) = child.lock() {
                let _ = child.kill();
            }
        }
    }
    token
}

#[tauri::command]
pub fn cancel_search(project: State<'_, Project>) {
    stop_search(&project);
}

#[tauri::command]
pub async fn search_project(
    app: AppHandle,
    project: State<'_, Project>,
    query: String,
    results: Channel<String>,
) -> Result<()> {
    let root = root(&project, false)?;
    if query.is_empty() || query.contains(['\0', '\r', '\n']) {
        return Ok(());
    }
    let token = stop_search(&project);
    let resource = app
        .path()
        .resource_dir()
        .map_err(error)?
        .join("bin")
        .join(program_name("rg"));
    let program = if resource.is_file() {
        resource
    } else {
        find_program("rg", &root)
            .ok_or("ripgrep is unavailable. Install ripgrep and add it to PATH.")?
    };
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Project>();
        let mut child = command(program, &root)
            .args([
                "--no-config",
                "--no-require-git",
                "--json",
                "--fixed-strings",
                "--color=never",
                "--glob=!.git/**",
                "--glob=!node_modules/**",
                "--glob=!target/**",
                "--glob=!.venv/**",
                "--",
                &query,
                ".",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(error)?;
        let Some(stdout) = child.stdout.take() else {
            return Err("Search output unavailable.".into());
        };
        let child = Arc::new(Mutex::new(child));
        {
            let mut current = state.search_child.lock().map_err(error)?;
            if state.search.load(Ordering::SeqCst) == token {
                *current = Some(child.clone());
            } else {
                let mut child = child.lock().map_err(error)?;
                let _ = child.kill();
                let _ = child.wait();
                return Ok(());
            }
        }
        for (index, line) in BufReader::new(stdout).lines().enumerate() {
            if index >= 5000
                || state.search.load(Ordering::SeqCst) != token
                || line.is_err()
                || results.send(line.unwrap_or_default()).is_err()
            {
                let _ = child.lock().map_err(error)?.kill();
                break;
            }
        }
        let status = child.lock().map_err(error)?.wait().map_err(error)?;
        let mut current = state.search_child.lock().map_err(error)?;
        if current
            .as_ref()
            .is_some_and(|current| Arc::ptr_eq(current, &child))
        {
            current.take();
        }
        if state.search.load(Ordering::SeqCst) != token {
            return Ok(());
        }
        if status.success() || status.code() == Some(1) {
            Ok(())
        } else {
            Err(format!("ripgrep exited with {status}"))
        }
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::{program_name, write_atomic};
    use std::path::PathBuf;

    #[test]
    fn executable_name_uses_platform_suffix() {
        assert_eq!(
            program_name("git"),
            if cfg!(windows) { "git.exe" } else { "git" }
        );
    }

    #[cfg(windows)]
    #[test]
    fn powershell_prefers_the_windows_system_directory() {
        assert_eq!(
            super::windows_shell(Some(r"C:\Windows".as_ref())),
            Some(
                PathBuf::from(r"C:\Windows").join("System32/WindowsPowerShell/v1.0/powershell.exe")
            )
        );
        assert!(super::windows_shell(None).is_none());
        assert!(super::windows_shell(Some("relative".as_ref())).is_none());
    }

    #[cfg(not(windows))]
    #[test]
    fn unix_shell_uses_absolute_override_or_platform_default() {
        use super::{UNIX_DEFAULT_SHELL, unix_shell};

        assert_eq!(
            unix_shell(Some("/usr/local/bin/fish".as_ref())),
            PathBuf::from("/usr/local/bin/fish")
        );
        for unset in [None, Some("".as_ref()), Some("relative".as_ref())] {
            assert_eq!(
                unix_shell(unset),
                PathBuf::from(if cfg!(target_os = "macos") {
                    "/bin/zsh"
                } else {
                    "/bin/bash"
                })
            );
        }
        assert!(PathBuf::from(UNIX_DEFAULT_SHELL).is_absolute());
    }

    #[test]
    fn atomic_save_preserves_bytes_and_rejects_unexpected_existing_target() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("project file.ts");
        write_atomic(&file, b"base", false).unwrap();
        assert!(write_atomic(&file, b"must not overwrite", false).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"base");
        write_atomic(&file, b"\xef\xbb\xbfline\r\n", true).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"\xef\xbb\xbfline\r\n");
    }
}

pub(crate) fn command(program: impl AsRef<Path>, directory: &Path) -> Command {
    let mut cmd = Command::new(program.as_ref());
    cmd.current_dir(directory);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}

pub(crate) fn program_name(name: &str) -> String {
    format!("{name}{}", std::env::consts::EXE_SUFFIX)
}

pub(crate) fn find_program(name: &str, root: &Path) -> Option<PathBuf> {
    let name = program_name(name);
    find_in_path(&name, root)
}

pub(crate) fn find_in_path(name: &str, root: &Path) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter(|dir| dir.is_absolute())
        .filter_map(|dir| dunce::canonicalize(dir).ok())
        .filter(|dir| !dir.starts_with(root))
        .map(|dir| dir.join(name))
        // rustup and other executable shims use the invoked name to choose a tool.
        .find(|entry| {
            dunce::canonicalize(entry)
                .is_ok_and(|target| target.is_file() && !target.starts_with(root))
        })
}

#[cfg(windows)]
fn windows_shell(system_root: Option<&OsStr>) -> Option<PathBuf> {
    system_root
        .map(Path::new)
        .filter(|path| path.is_absolute())
        .map(|path| path.join("System32/WindowsPowerShell/v1.0/powershell.exe"))
}

#[cfg(not(windows))]
const UNIX_DEFAULT_SHELL: &str = if cfg!(target_os = "macos") {
    "/bin/zsh"
} else {
    "/bin/bash"
};

#[cfg(not(windows))]
fn unix_shell(shell: Option<&OsStr>) -> PathBuf {
    shell
        .map(Path::new)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(|| Path::new(UNIX_DEFAULT_SHELL))
        .to_owned()
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Output {
    Data { bytes: Vec<u8> },
    Exit { code: u32 },
}

#[tauri::command]
pub fn start_terminal(
    project: State<'_, Project>,
    rows: u16,
    cols: u16,
    output: Channel<Output>,
) -> Result<()> {
    let mut terminal = project.terminal.lock().map_err(error)?;
    if terminal.is_some() {
        return Err("A terminal is already running.".into());
    }
    // Keep the lock ordering consistent with set_project.
    drop(terminal);
    let current = project.root.lock().map_err(error)?;
    let directory = current.clone().ok_or("Open a project folder first.")?;
    if project.trusted.lock().map_err(error)?.as_ref() != Some(&directory) {
        return Err("Trust this project before starting a tool.".into());
    }
    terminal = project.terminal.lock().map_err(error)?;
    if terminal.is_some() {
        return Err("A terminal is already running.".into());
    }
    #[cfg(windows)]
    let shell = windows_shell(std::env::var_os("SystemRoot").as_deref())
        .filter(|path| path.is_file())
        .or_else(|| find_program("powershell", &directory))
        .ok_or("PowerShell was not found.")?;
    #[cfg(not(windows))]
    let shell = unix_shell(std::env::var_os("SHELL").as_deref());
    let pair = native_pty_system()
        .openpty(size(rows, cols))
        .map_err(error)?;
    let mut cmd = CommandBuilder::new(shell);
    cmd.cwd(directory);
    #[cfg(windows)]
    cmd.arg("-NoLogo");
    let mut child = pair.slave.spawn_command(cmd).map_err(error)?;
    drop(pair.slave);
    let killer = child.clone_killer();
    let writer = pair.master.take_writer().map_err(error)?;
    let mut reader = pair.master.try_clone_reader().map_err(error)?;
    *terminal = Some(Terminal {
        master: pair.master,
        writer,
        killer,
    });
    std::thread::spawn(move || {
        let mut buffer = [0; 8192];
        loop {
            match reader.read(&mut buffer) {
                Ok(n) if n > 0 => {
                    if output
                        .send(Output::Data {
                            bytes: buffer[..n].to_vec(),
                        })
                        .is_err()
                    {
                        break;
                    }
                }
                _ => break,
            }
        }
        let code = child.wait().map(|status| status.exit_code()).unwrap_or(1);
        let _ = output.send(Output::Exit { code });
    });
    Ok(())
}

fn size(rows: u16, cols: u16) -> PtySize {
    PtySize {
        rows: rows.clamp(2, 500),
        cols: cols.clamp(2, 500),
        pixel_width: 0,
        pixel_height: 0,
    }
}

#[tauri::command]
pub fn terminal_input(project: State<'_, Project>, data: String) -> Result<()> {
    let mut state = project.terminal.lock().map_err(error)?;
    state
        .as_mut()
        .ok_or("Terminal is closed.")?
        .writer
        .write_all(data.as_bytes())
        .map_err(error)
}

#[tauri::command]
pub fn terminal_resize(project: State<'_, Project>, rows: u16, cols: u16) -> Result<()> {
    project
        .terminal
        .lock()
        .map_err(error)?
        .as_ref()
        .ok_or("Terminal is closed.")?
        .master
        .resize(size(rows, cols))
        .map_err(error)
}

#[tauri::command]
pub fn close_terminal(project: State<'_, Project>) -> Result<()> {
    project.terminal.lock().map_err(error)?.take();
    Ok(())
}

#[tauri::command]
pub async fn project_git(
    app: AppHandle,
    project: State<'_, Project>,
    action: String,
    paths: Vec<String>,
    message: Option<String>,
) -> Result<String> {
    let directory = root(&project, true)?;
    tauri::async_runtime::spawn_blocking(move || {
        let executable =
            find_program("git", &directory).ok_or("Install Git and add it to PATH.")?;
        let mut cmd = command(executable, &directory);
        cmd.args([
            "--no-pager",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
        ]);
        for path in &paths {
            let candidate = directory.join(path);
            if Path::new(path)
                .components()
                .any(|c| !matches!(c, std::path::Component::Normal(_)))
                || !candidate.starts_with(&directory)
                || !app.fs_scope().is_allowed(&candidate)
            {
                return Err("Invalid Git path.".into());
            }
        }
        match action.as_str() {
            "status" => {
                cmd.args(["status", "--porcelain=v1", "-z", "-uall"]);
            }
            "diff" | "staged" => {
                cmd.args(["diff", "--no-ext-diff", "--no-textconv"]);
                if action == "staged" {
                    cmd.arg("--cached");
                }
                cmd.arg("--").args(paths);
            }
            "stage" if !paths.is_empty() => {
                cmd.args(["add", "--"]).args(paths);
            }
            "unstage" if !paths.is_empty() => {
                cmd.args(["restore", "--staged", "--"]).args(paths);
            }
            "commit" => {
                let message = message
                    .filter(|m| !m.trim().is_empty())
                    .ok_or("Enter a commit message.")?;
                cmd.args(["commit", "-m", &message]);
            }
            _ => return Err("Unsupported Git action.".into()),
        }
        let output = cmd
            .output()
            .map_err(|e| format!("Could not start Git. Install Git and add it to PATH. {e}"))?;
        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).into_owned())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
        }
    })
    .await
    .map_err(error)?
}
