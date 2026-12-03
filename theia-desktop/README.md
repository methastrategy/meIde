# meIDE — Eclipse Theia Desktop Pilot (Stage 2)

White-label desktop IDE pilot for **meIDE** built on **Eclipse Theia `1.77.1`** (`EPL-2.0`) and **Electron `45.4.1`**, following [docs/adr-meide-theia.md](../../../docs/adr-meide-theia.md).

This directory is intentionally isolated from the root npm workspaces (`apps/*`) during pilot stages so the main `meCraft` build and test suite stay fast and unaffected.

## Commands

Run inside `apps/meide/theia-desktop/`:

```powershell
# 1. Install dependencies (isolated from root workspace)
npm install --no-audit --no-fund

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
- **Stage 3+:** `Theia AI` local-first / BYOK integration and Launcher packaging.
