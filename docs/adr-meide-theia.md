# ADR-001: Adopt Eclipse Theia + Theia AI as the Foundation for meIDE

- **Status:** Accepted (Stage 1 Pilot)
- **Date:** 2026-12-03
- **Scope:** `apps/meide` / `apps/meide/theia-desktop`
- **License:** Eclipse Public License 2.0 (`EPL-2.0`) for upstream `@theia/*` packages; `MIT` for meCraft shell & custom branding extensions

---

## 1. Context & Current State

The current `apps/meide` implementation (`src/main.ts` ~63 KB single-file prototype + `src/styles.css` + a 24-line Tauri CLI argument helper) is a lightweight UI shell without a real Language Server Protocol (`LSP`) client, real PTY terminal, debugger (`DAP`), extension host, or production AI agent harness.

Building a production-grade AI IDE from scratch inside `apps/meide/src/main.ts` is prohibitively expensive and cannot match mature ecosystem capabilities (multi-language IntelliSense, VS Code extension compatibility, workspace symbol indexing, diff/merge editors).

We therefore adopt the same proven engine-composition strategy used in `meSheet` (GridCraft): select a vetted, commercially safe open-source IDE foundation that aligns with `meCraft`'s privacy-first, local-first, white-label requirements.

---

## 2. Decision

We adopt **Eclipse Theia (`1.77.1`) + Theia AI** as the official engine foundation for `meIDE`.

### Key Architectural Commitments
1. **Composition, Not Upstream Forking:** `meIDE` consumes version-pinned `@theia/*` packages via npm dependencies and layers custom `meCraft` branding, Thai UX, Dark Gold Sanctuary theming, and local AI workflows via modular Theia extensions — avoiding continuous upstream merge/rebase overhead.
2. **White-Label & Commercial Freedom (`EPL-2.0`):** Governed by the vendor-neutral Eclipse Foundation. `EPL-2.0` allows shipping white-labeled desktop/web distributions (`meIDE`) while keeping custom meCraft extensions modular.
3. **Open VSX Extension Ecosystem:** Connects to Open VSX (`open-vsx.org`) instead of Microsoft's proprietary Visual Studio Marketplace (which legally restricts non-Microsoft forks/distributions).
4. **Local-First AI (`Theia AI`):** Supports local LLMs (Ollama / llama.cpp / LM Studio) and Bring-Your-Own-Key (BYOK) endpoints with zero forced cloud telemetry.
5. **Monorepo Isolation During Pilot:** `apps/meide/theia-desktop/` is kept isolated outside root `"workspaces": ["apps/*"]` during pilot stages so `npm run build:all`, `typecheck`, and `vitest run` in the main `meCraft` monorepo stay fast and unaffected.

---

## 3. Alternatives Considered & Rejected

| Candidate | Reason Rejected |
| :--- | :--- |
| **VS Code Binary / Cursor / Windsurf / Antigravity IDE** | Proprietary binaries and terms of use prohibit redistribution, rebranding, or forking. |
| **Code-OSS / VSCodium** | Requires maintaining a direct source/patch fork across monthly upstream releases (as illustrated by Void IDE being archived under fork maintenance burden). |
| **Zed (`zed-industries/zed`)** | Strong native Rust performance (`GPUI`), but `GPL-3.0` / `AGPL-3.0` copyleft applies to the editor core, lacks web target parity, and does not natively run VS Code extensions. |
| **Lapce** | Permissive `Apache-2.0`, but plugin/debugger/AI ecosystem is not yet mature enough for a general-purpose AI IDE. |

---

## 4. Pilot Roadmap (4 Stages)

| Stage | Objective | Exit Criteria |
| :--- | :--- | :--- |
| **Stage 1: Minimal White-Label Desktop Skeleton** | Verify `@theia/*` (`1.77.1`) + Electron (`45.4.1`) builds and launches cleanly on Windows x64 inside `apps/meide/theia-desktop/`. | Production bundle builds cleanly (`lib/frontend/bundle.js`, `lib/backend/electron-main.js`) and smoke-launches without fatal errors. |
| **Stage 2: Core Dev Experience** | Enable real PTY Terminal (PowerShell), Git integration, Open VSX extension host, and meCraft Dark Gold Sanctuary theme + Thai typography. | Open `meCraft` workspace, run terminal commands, and install an Open VSX extension. |
| **Stage 3: `Theia AI` Local-First Integration** | Enable `@theia/ai-*` packages configured for local Ollama / OpenAI-compatible / Gemini BYOK with zero telemetry. | Run in-editor code explanation/edits via local LLM or BYOK without external telemetry. |
| **Stage 4: Lightweight Packaging & Launcher Integration** | Optimize bundle size (trim unused extensions, separate optional toolchains), generate SHA-256 artifacts, and wire into `meCraft Launcher` and `downloads.html`. | Installable and launchable from `meCraft Launcher` with recorded startup & RAM benchmarks. |
