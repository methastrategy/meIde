You are executing **meIDE v1.2 Alignment & Cross-Platform Upgrade** strictly inside `d:\METHA\meRepos\MeAppsProject\meIde`.

## 1. Inspect First
Read `package.json`, `src/main.ts` (around auth modal & legacy strings), `src/styles.css` / `src/workbench.css`, `src-tauri/src/project.rs`, `src-tauri/src/services.rs`, and `tests/meide.test.ts` before making changes.

## 2. Scope of Work (3 Tracks)

### Track A — Auth Alignment (`meApps` Standard)
1. Replace legacy Google OAuth (`renderDesktopGoogleAuthModal`, `#modal-btn-auth-google`, `Google Verified OAuth`, mock `developer@mecraft.dev`, and any `handleGoogleAuth` Google login button) in `src/main.ts` with a **centered, Obsidian Brass Optional Email/Password Sign-In Modal**:
   - Sign-In-Only (Email/Gmail + Password inputs, password visibility toggle using an inline SVG eye icon — no raw emoji, Sign In submit button).
   - Top-right close button (`×` SVG) + backdrop-click + Escape (`cancel`) dismiss + `Continue as Guest` button (`ใช้งานต่อโดยไม่ต้องเข้าสู่ระบบ`).
   - Web Sign-Up redirect link (`#modal-link-web-signup`) pointing to `https://meapps.vercel.app/auth?tab=signup&source=desktop` (`Create account on meApps Web →` / `สมัครสมาชิกที่เว็บ meApps →`).
   - **Zero** Google OAuth buttons, **zero** trust-badge pills, **zero** web-sync-code drawers.
   - Ensure `meIDE` works 100% in Guest mode without signing in.
   - Center the modal cleanly inside the window (`position: fixed; inset: 0; margin: auto;`) with crisp Obsidian Brass styling in CSS (avoid inline `style="..."` clutter).

### Track B — Cross-Platform Rust Shell (`src-tauri`)
1. Audit `src-tauri/src/project.rs` (especially hardcoded `WindowsPowerShell\v1.0\powershell.exe` around lines 465–466) and `src-tauri/src/services.rs` for Windows-only assumptions.
2. Add clean `#[cfg(windows)]` / `#[cfg(not(windows))]` shell resolution (`powershell.exe` on Windows; `$SHELL` falling back to `/bin/zsh` on macOS or `/bin/bash` on Linux) and pure Rust unit tests in `src-tauri` covering shell path/program resolution.
3. Ensure `cargo test --manifest-path src-tauri/Cargo.toml` passes cleanly.

### Track C — Legacy Cleanup & Tests
1. Remove legacy `registry.mecrafts.dev` and `developer@mecraft.dev` strings from `src/main.ts`.
2. Update `tests/meide.test.ts` to verify:
   - No Google login button (`#modal-btn-auth-google`) exists.
   - Centered Sign-In-Only modal renders Email/Password inputs, close button, and web signup redirect to `meapps.vercel.app/auth?tab=signup`.
   - Guest mode works without signing in.

## 3. Verification Requirements (Run All Before Finishing)
Run and record exact output for:
1. `npm run typecheck`
2. `npm test`
3. `npm run build`
4. `cargo test --manifest-path src-tauri/Cargo.toml`
5. `git status -s`

Do NOT fabricate any passing output. Do NOT modify any repo outside `d:\METHA\meRepos\MeAppsProject\meIde`.

## 4. Mandatory Final Output Format (For AGY Handoff)
Your final response MUST end with these exact Markdown headings so AGY can parse and verify your work immediately:

```markdown
## STATUS
SUCCESS | PARTIAL | BLOCKED

## SUMMARY
Concise bullet points of what was implemented and fixed.

## FILES_CHANGED
List of created/modified files.

## VERIFICATION_LOG
Exact commands run and verbatim pass/fail counts.

## BLOCKERS
None (or exact error details).

## NEXT_STEP_FOR_AGY
Exact recommendation for AGY verification and release readiness.
```
