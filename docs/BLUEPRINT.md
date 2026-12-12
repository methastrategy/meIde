# meIDE Windows Preview

The first public preview targets TypeScript, Python, and Rust on Windows x64. The core workflow covers editing, project search, language services, running tests, reviewing Git changes, and resuming a workspace. Tools are discovered on the machine. Debugging follows in the next preview. AI follows after the core workflow and remains optional.

## Starting point

The baseline is the working tree based on `e650fe2`. It includes the existing Tauri and CodeMirror workbench, native file dialogs, Markdown preview, and Windows NSIS build. The baseline Vitest suite had 12 passing tests. The preview retains that workbench.

## Implementation order

1. Make editing available immediately. Protect writes against external changes, retain unsaved drafts, restore recent sessions, and move folder enumeration off the open path.
2. Support command discovery and project search. Require an explicit workspace trust decision before launching project tools. Use a PTY for the terminal and show actual output and exit status for tasks. Use system Git to review, stage, unstage, and commit.
3. Detect installed Node.js, Python, Rust, and their language servers. Connect completion, hover, definition, references, and diagnostics. Discover npm scripts, run Python files and pytest, and expose Cargo run, check, and test.
4. Verify Windows 10 and 11 with real language fixtures, build the NSIS installer and checksum, then publish a GitHub prerelease. The following preview adds breakpoints, stepping, and variables through DAP. An optional AI integration follows.

## Release gates

- On Windows 10 and 11 x64, open a Git project in each language, navigate to a definition, edit, run, test, review a diff, commit, and restore the session.
- Exercise Unicode paths, BOM and CRLF preservation, blocked writes, external changes, crash recovery, missing tools and failed language servers. No known silent data loss or tool execution on opening an untrusted root.
- Measure the current build and VS Code on matching 1,000- and 20,000-file fixtures. Record cache state and toolchains, total process-tree memory, and P95 across 20 runs. Targets are two seconds to first edit in the small fixture and one second to first search result in the large fixture.
- After release, ask at least five Windows users to try their own projects. Target four independent workflow completions and three returning users within one week.

## Windows 10 candidate verification

The local smoke run used Windows 10 x64 build 19045 and an isolated Git fixture. It exercised immediate editing, Thai paths with spaces, UTF-8 BOM and CRLF writes, external-change detection, a replacement preview before writing, draft recovery after terminating the process, interactive PowerShell, Git stage/diff/commit, npm and pytest and Cargo tests, and definition jumps and in-editor diagnostics in each language.

A warm-cache search check timed input to the first visible match over 20 distinct literal queries. On the 20,000-file fixture, meIDE recorded a 251 ms P95 and VS Code with extensions disabled recorded a 2,352 ms P95 on the same host. On the 1,000-file fixture, meIDE recorded a 228 ms P95. These are search timings for the test fixtures.

The Windows 11 workflow, cold startup, process-tree memory measurement, and full release acceptance remain open. Use the GitHub workflow to build artifacts while those gates are open. The issue form and public feedback targets apply after publication.
