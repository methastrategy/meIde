# meIDE — Eclipse Theia Desktop Pilot (Stage 1)

Minimal white-label desktop skeleton for **meIDE** built on **Eclipse Theia `1.77.1`** (`EPL-2.0`) and **Electron `45.4.1`**, following [docs/adr-meide-theia.md](../../../docs/adr-meide-theia.md).

This directory is intentionally isolated from the root npm workspaces (`apps/*`) during pilot stages so the main `meCraft` build and test suite stay fast and unaffected.

## Commands

Run inside `apps/meide/theia-desktop/`:

```powershell
# 1. Install dependencies (isolated from root workspace)
npm install --no-audit --no-fund

# 2. Build production frontend + Electron backend bundles
npm run build

# 3. Launch desktop application
npm run start
```

## Stage 1 Scope

- Minimal core workspace + Monaco editor + File Explorer (`navigator`) + Outline + Preferences + Keymaps + Messages/Markers
- White-label `meIDE` branding and dark sanctuary startup background (`#10151f`)
- Stage 2+ will add PTY Terminal, Git, Open VSX extensions, `Theia AI`, and Launcher packaging.
