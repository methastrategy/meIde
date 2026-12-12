# meIDE

meIDE is a local code editor and project workspace for Windows.

Download [meIDE v1.1 Public Preview](https://github.com/methastrategy/meIde/releases/tag/v1.1) for Windows x64. The release includes the NSIS installer and its SHA-256 checksum.

See the [Windows Preview blueprint](docs/BLUEPRINT.md) for the development order and release criteria.

Open a folder to browse and edit its files immediately. Workspace Trust controls launching development tools. The tabbed editor supports syntax highlighting, undo, code folding, find and replace, a minimap, sticky Markdown headings, and a live Markdown preview.

On Windows, **Project Tools** groups project search, PowerShell, tasks, Git, and toolchain checks. The app uses tools installed on your machine. File editing and local recovery work without those tools.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl+Shift+O | Open a project folder |
| Ctrl+O | Open files |
| Ctrl+P | Find a file by name or path |
| Ctrl+Shift+P | Find a command or recent project |
| Ctrl+Shift+F | Search project contents |
| Ctrl+N | Create a file |
| Ctrl+S | Save the current file |
| Ctrl+Shift+S | Save As |
| Ctrl+B | Toggle Explorer |
| Ctrl+F | Find text in the editor |
| F12 | Go to a definition using the configured language server |

## Project setup

| Language | Set up once | In meIDE |
| --- | --- | --- |
| TypeScript | Install Node.js with npm and add both to PATH. Install `typescript` and `typescript-language-server` globally. | Open a folder with `package.json`. The Tasks tab lists npm scripts. |
| Python | Install Python or create a project `.venv`. In that environment run `python -m pip install "python-lsp-server[pyflakes]" pytest`. | Choose an interpreter in **Toolchain** or use the detected `.venv`. Open a Python file and choose **Run Python file** or **pytest** under Tasks. |
| Rust | Install Rust with rustup. Add `rust-analyzer` and `rust-src` to the active toolchain. | Open a Cargo project. Choose **cargo run**, **cargo check**, or **cargo test** under Tasks. |

Use **Start Language Services** from the command palette on an open source file. Install Git for Windows and add it to PATH to use the Git tab.

If the Windows GNU linker rejects a project path with non-ASCII characters, set Cargo's `CARGO_TARGET_DIR` to an ASCII-only directory. The project files can stay in their original folder.

The Windows app opens UTF-8 text files and writes edits back to the original path. Saving a new file opens the Windows Save dialog.

## Develop and build

Run these commands from this repository. Desktop builds use the Rust MSVC toolchain, Microsoft C++ Build Tools, and WebView2.

```powershell
npm ci
npm test
npm run dev
```

To run the desktop app during development or create a Windows setup executable:

```powershell
npm run desktop:dev
npm run desktop:build -- --bundles nsis
```

The installer is created in `src-tauri/target/release/bundle/nsis/`.

## License

[MIT](LICENSE) © Metha / methastrategy
