# meIDE — Eclipse Theia Desktop Pilot (Stage 3)

White-label desktop IDE pilot for **meIDE** built on **Eclipse Theia `1.77.1`** (`EPL-2.0`) and **Electron `45.4.1`**, following [docs/adr-meide-theia.md](../docs/adr-meide-theia.md).

The pilot lives in its own directory inside the meIDE repository. Its build and dependencies are independent of the existing Tauri studio and Windows download channel.

## Commands

Run inside `theia-desktop/`:

```powershell
# 1. Install dependencies (isolated from root workspace)
npm ci

# 2. Download Open VSX built-in Git extensions into plugins/
npm run download:plugins

# 3. Build production frontend + Electron backend bundles
npm run build

# 4. Launch desktop application with Dark Gold theme & Open VSX plugins
npm run start
```

## Stage 2 Capabilities

- **Core Workbench:** Monaco editor, File Explorer (`navigator`), Outline, Workspace Search (`@theia/search-in-workspace`), Output, Markers, Preferences, Keymaps
- **Real PTY Terminal:** `@theia/terminal` + `@theia/process` (`node-pty` ConPTY prebuild) configured for Windows PowerShell
- **Source Control & Open VSX:** `@theia/scm`, `@theia/plugin-ext`, `@theia/plugin-ext-vscode`, `@theia/vsx-registry` + Open VSX `vscode.git` & `vscode.git-base` (`1.95.3`)
- **meCraft Dark Gold Sanctuary Theme:** Bundled local VS Code color theme in `builtin-plugins/mecraft-dark-gold-theme/` + Thai-ready monospace font stack (`Cascadia Code`, `JetBrains Mono`, `IBM Plex Sans Thai`, `Consolas`)


## Local chat

Start Ollama locally and install the pilot model:

```powershell
ollama pull qwen2.5-coder:0.5b
npm run start
```

The pilot points its default chat and orchestrator at the Ollama endpoint on `127.0.0.1:11434`. If Ollama or the model is unavailable, the launcher explains how to start it and still opens the workbench. Product telemetry defaults to `off`, and the pilot configures no telemetry sink. Open VSX remains available when you browse the extension registry.

## Optional OpenAI key

Use `npm run start -- -OpenAI` to opt in for that session. After confirming the prompt, enter your key using the masked input. In Theia, permit the environment key when prompted and explicitly select the OpenAI model you want to use. The default model stays on Ollama.

To reuse a key in a later opt-in session, add `-RememberKey`. Windows DPAPI protects the saved key for your Windows account. The pilot reads it only at an explicit OpenAI launch. To remove it, delete the pilot's `openai-key.dpapi` file under the `meIDE-pilot` folder in Local AppData. OpenAI handles the prompts and any editor context you choose to send, and usage may incur charges.
