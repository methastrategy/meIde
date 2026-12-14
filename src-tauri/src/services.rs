use crate::project::{Project, command, error, find_program, root, scope, write_atomic};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Manager, State, ipc::Channel};

type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
pub struct Processes {
    lsp: HashMap<String, Arc<Mutex<Child>>>,
    task: Option<Arc<Mutex<Child>>>,
}

impl Processes {
    pub fn stop_all(&mut self) {
        for child in self
            .lsp
            .drain()
            .map(|(_, child)| child)
            .chain(self.task.take())
        {
            if let Ok(mut child) = child.lock() {
                let _ = child.kill();
            }
        }
    }
}

impl Drop for Processes {
    fn drop(&mut self) {
        self.stop_all();
    }
}

fn local_python(root: &Path) -> Option<PathBuf> {
    #[cfg(windows)]
    let path = root.join(".venv/Scripts/python.exe");
    #[cfg(not(windows))]
    let path = root.join(".venv/bin/python");
    // Invoking the symlink itself lets Python discover the virtual environment.
    path.is_file().then_some(path)
}

fn is_python_name(name: &str) -> bool {
    #[cfg(windows)]
    return name.eq_ignore_ascii_case("python.exe");
    #[cfg(not(windows))]
    return matches!(name, "python" | "python3")
        || name.strip_prefix("python3.").is_some_and(|minor| {
            !minor.is_empty() && minor.bytes().all(|byte| byte.is_ascii_digit())
        });
}

fn settings_file(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(error)?
        .join("python-interpreters.json"))
}

fn interpreters(app: &AppHandle) -> Result<HashMap<PathBuf, PathBuf>> {
    match fs::read(settings_file(app)?) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(error),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(error(e)),
    }
}

#[tauri::command]
pub fn select_python(app: AppHandle, project: State<'_, Project>, path: PathBuf) -> Result<()> {
    let root = root(&project, false)?;
    scope(&app, &path)?;
    if !path.is_absolute()
        || !path.is_file()
        || !path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(is_python_name)
    {
        return Err("Select an installed Python interpreter.".into());
    }
    let file = settings_file(&app)?;
    fs::create_dir_all(file.parent().ok_or("Invalid data path.")?).map_err(error)?;
    let mut interpreters = interpreters(&app)?;
    interpreters.insert(root, path);
    write_atomic(
        &file,
        &serde_json::to_vec(&interpreters).map_err(error)?,
        true,
    )
}

fn python(app: &AppHandle, root: &Path) -> Result<PathBuf> {
    if let Some(path) = interpreters(app)?.remove(root) {
        return if path.is_file() {
            Ok(path)
        } else {
            Err("The selected interpreter is missing. Pick a new Python interpreter.".into())
        };
    }
    #[cfg(windows)]
    let path_python = || find_program("python", root);
    #[cfg(not(windows))]
    let path_python = || find_program("python3", root).or_else(|| find_program("python", root));
    local_python(root)
        .or_else(path_python)
        .ok_or("Install Python or create .venv in this project.".into())
}

fn node(root: &Path) -> Result<PathBuf> {
    find_program("node", root).ok_or("Install Node.js and add it to PATH.".into())
}

#[cfg(windows)]
fn npm_command(root: &Path) -> Result<Command> {
    let node = node(root)?;
    let path = node
        .parent()
        .ok_or("Invalid Node path.")?
        .join("node_modules/npm/bin/npm-cli.js");
    if path.is_file() {
        let mut cmd = command(node, root);
        cmd.arg(path);
        Ok(cmd)
    } else {
        Err("npm was not found beside Node.js.".into())
    }
}

#[cfg(not(windows))]
fn npm_command(root: &Path) -> Result<Command> {
    let npm = find_program("npm", root).ok_or("Install npm and add it to PATH.")?;
    Ok(command(npm, root))
}

fn typescript_command(root: &Path) -> Result<Command> {
    let install = "Install typescript and typescript-language-server globally with npm.";
    #[cfg(windows)]
    let mut cmd = {
        let bin =
            crate::project::find_in_path("typescript-language-server.cmd", root).ok_or(install)?;
        let path = bin
            .parent()
            .ok_or("Invalid server path.")?
            .join("node_modules/typescript-language-server/lib/cli.mjs");
        if !path.is_file() {
            return Err("The TypeScript language server entry point is missing.".into());
        }
        let mut cmd = command(node(root)?, root);
        cmd.arg(path);
        cmd
    };
    #[cfg(not(windows))]
    let mut cmd = command(
        find_program("typescript-language-server", root).ok_or(install)?,
        root,
    );
    cmd.arg("--stdio");
    Ok(cmd)
}

fn has_python_module(interpreter: &Path, module: &str) -> bool {
    let Some(bin) = interpreter.parent() else {
        return false;
    };
    #[cfg(windows)]
    return [
        bin.join("Lib/site-packages"),
        bin.join("../Lib/site-packages"),
    ]
    .iter()
    .any(|site| site.join(module).is_dir());
    #[cfg(not(windows))]
    return fs::read_dir(bin.join("../lib"))
        .into_iter()
        .flatten()
        .filter_map(std::result::Result::ok)
        .any(|entry| {
            entry.file_name().to_string_lossy().starts_with("python")
                && entry.path().join("site-packages").join(module).is_dir()
        });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Toolchain {
    node: Option<PathBuf>,
    npm: bool,
    typescript: bool,
    python: Option<PathBuf>,
    cargo: Option<PathBuf>,
    rust_analyzer: Option<PathBuf>,
    git: Option<PathBuf>,
    pylsp: bool,
    pytest: bool,
}

#[tauri::command]
pub fn toolchain(app: AppHandle, project: State<'_, Project>) -> Result<Toolchain> {
    let root = root(&project, false)?;
    let python = python(&app, &root).ok();
    let has_module = |name: &str| {
        python
            .as_deref()
            .is_some_and(|path| has_python_module(path, name))
    };
    let pylsp = has_module("pylsp");
    let pytest = has_module("pytest");
    Ok(Toolchain {
        node: node(&root).ok(),
        npm: npm_command(&root).is_ok(),
        typescript: typescript_command(&root).is_ok(),
        python,
        cargo: find_program("cargo", &root),
        pylsp,
        pytest,
        rust_analyzer: find_program("rust-analyzer", &root),
        git: find_program("git", &root),
    })
}

#[tauri::command]
pub fn project_scripts(project: State<'_, Project>) -> Result<Vec<String>> {
    let root = root(&project, false)?;
    let file = root.join("package.json");
    if !file.is_file() {
        return Ok(Vec::new());
    }
    let value: Value = serde_json::from_slice(&fs::read(file).map_err(error)?).map_err(error)?;
    Ok(value
        .get("scripts")
        .and_then(Value::as_object)
        .map(|object| object.keys().cloned().collect())
        .unwrap_or_default())
}

fn relay_output(
    stream: impl Read + Send + 'static,
    output: Channel<Value>,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        for line in BufReader::new(stream).split(b'\n') {
            let Ok(line) = line else {
                break;
            };
            if output
                .send(json!({"line": String::from_utf8_lossy(&line).trim_end_matches('\r')}))
                .is_err()
            {
                break;
            }
        }
    })
}

#[tauri::command]
pub fn run_project_task(
    app: AppHandle,
    project: State<'_, Project>,
    task: String,
    argument: Option<String>,
    output: Channel<Value>,
) -> Result<()> {
    let directory = root(&project, true)?;
    let mut processes = project.services.lock().map_err(error)?;
    if processes.task.as_ref().is_some_and(|task| {
        task.lock()
            .ok()
            .is_some_and(|mut task| task.try_wait().ok().flatten().is_none())
    }) {
        return Err("A task is already running.".into());
    }
    let mut cmd = match task.as_str() {
        "npm" => {
            let argument = argument.ok_or("Choose an npm script.")?;
            let file = fs::read(directory.join("package.json")).map_err(error)?;
            let manifest: Value = serde_json::from_slice(&file).map_err(error)?;
            if !manifest
                .get("scripts")
                .and_then(|scripts| scripts.get(&argument))
                .is_some_and(Value::is_string)
            {
                return Err("Unknown npm script.".into());
            }
            let mut cmd = npm_command(&directory)?;
            cmd.args(["run", "--", &argument]);
            cmd
        }
        "python" | "pytest" => {
            let mut cmd = command(python(&app, &directory)?, &directory);
            if task == "pytest" {
                cmd.args(["-m", "pytest"]);
            } else {
                let file =
                    dunce::canonicalize(directory.join(argument.ok_or("Open a Python file.")?))
                        .map_err(error)?;
                if !file.starts_with(&directory)
                    || file.extension().and_then(|ext| ext.to_str()) != Some("py")
                {
                    return Err("Select a Python file in the project.".into());
                }
                cmd.arg(file);
            }
            cmd
        }
        "cargo-run" | "cargo-check" | "cargo-test" => {
            let mut cmd = command(
                find_program("cargo", &directory).ok_or("Install Rust with rustup.")?,
                &directory,
            );
            cmd.arg(task.trim_start_matches("cargo-"));
            cmd
        }
        _ => return Err("Unknown project task.".into()),
    };
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(error)?;
    let stdout = relay_output(
        child.stdout.take().ok_or("Task output unavailable.")?,
        output.clone(),
    );
    let stderr = relay_output(
        child
            .stderr
            .take()
            .ok_or("Task error output unavailable.")?,
        output.clone(),
    );
    let child = Arc::new(Mutex::new(child));
    processes.task = Some(child.clone());
    std::thread::spawn(move || {
        let code = loop {
            match child
                .lock()
                .ok()
                .and_then(|mut child| child.try_wait().ok())
            {
                Some(Some(status)) => break status.code(),
                Some(None) => std::thread::sleep(std::time::Duration::from_millis(35)),
                None => break None,
            }
        };
        let _ = stdout.join();
        let _ = stderr.join();
        let _ = output.send(json!({"exit": code}));
    });
    Ok(())
}

fn read_message(reader: &mut impl BufRead) -> std::io::Result<Option<Value>> {
    let mut length = None;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 {
            return Ok(None);
        }
        let line = line.trim_end();
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("Content-Length") {
                length = value.trim().parse::<usize>().ok();
            }
        }
    }
    let length = length
        .filter(|n| *n <= 16 * 1024 * 1024)
        .ok_or(std::io::ErrorKind::InvalidData)?;
    let mut bytes = vec![0; length];
    reader.read_exact(&mut bytes)?;
    serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
}

#[tauri::command]
pub fn start_language(
    app: AppHandle,
    project: State<'_, Project>,
    language: String,
    output: Channel<Value>,
) -> Result<()> {
    let directory = root(&project, true)?;
    let mut processes = project.services.lock().map_err(error)?;
    if let Some(previous) = processes.lsp.remove(&language) {
        if let Ok(mut child) = previous.lock() {
            let _ = child.kill();
        }
    }
    let mut cmd = match language.as_str() {
        "typescript" => typescript_command(&directory)?,
        "python" => {
            let mut cmd = command(python(&app, &directory)?, &directory);
            cmd.args(["-m", "pylsp"]);
            cmd
        }
        "rust" => command(
            find_program("rust-analyzer", &directory)
                .ok_or("Install rust-analyzer with rustup.")?,
            &directory,
        ),
        _ => return Err("No language server configured for this file.".into()),
    };
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(error)?;
    let stdout = child
        .stdout
        .take()
        .ok_or("Language server output unavailable.")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Language server error output unavailable.")?;
    let child = Arc::new(Mutex::new(child));
    processes.lsp.insert(language, child.clone());
    let log = output.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr)
            .lines()
            .map_while(std::io::Result::ok)
        {
            if log.send(json!({"meideLog": line})).is_err() {
                break;
            }
        }
    });
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        while let Ok(Some(message)) = read_message(&mut reader) {
            if output.send(message).is_err() {
                break;
            }
        }
        if let Ok(mut child) = child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = output.send(json!({"meideExit": true}));
    });
    Ok(())
}

#[tauri::command]
pub fn language_message(
    project: State<'_, Project>,
    language: String,
    message: Value,
) -> Result<()> {
    root(&project, true)?;
    let child = project
        .services
        .lock()
        .map_err(error)?
        .lsp
        .get(&language)
        .cloned()
        .ok_or("Language server is not running.")?;
    let bytes = serde_json::to_vec(&message).map_err(error)?;
    let mut child = child.lock().map_err(error)?;
    let writer = child
        .stdin
        .as_mut()
        .ok_or("Language server input is closed.")?;
    write!(writer, "Content-Length: {}\r\n\r\n", bytes.len()).map_err(error)?;
    writer
        .write_all(&bytes)
        .and_then(|_| writer.flush())
        .map_err(error)
}
