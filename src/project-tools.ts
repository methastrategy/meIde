import { Channel, invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

interface SearchMatch {
  path: { text?: string }; lines: { text?: string }; line_number: number;
}

interface Toolchain {
  node?: string; npm: boolean; typescript: boolean; python?: string;
  cargo?: string; rustAnalyzer?: string; git?: string; pylsp: boolean; pytest: boolean;
}

type Destination = (file: string, line?: number, column?: number) => Promise<void>;
type Replacement = { path: string; before: string; after: string };
type ToolTab = 'Search' | 'Terminal' | 'Tasks' | 'Git' | 'Toolchain';

export class ProjectTools {
  readonly element = document.createElement('section');
  private readonly actions = document.createElement('div');
  private readonly body = document.createElement('div');
  private terminal?: Terminal;
  private terminalView?: HTMLElement;
  private taskOutput?: HTMLElement;
  private projectGeneration = 0;
  private observer?: ResizeObserver;
  private searchGeneration = 0;
  private generation = 0;
  private activeTab: ToolTab = 'Search';

  constructor(
    private readonly open: Destination,
    private readonly activePath: () => string | undefined,
    private readonly trust: () => Promise<boolean>,
    private readonly replacement: (paths: string[], query: string, value: string) => Promise<Replacement[]>,
    private readonly applyReplacement: (changes: Replacement[]) => Promise<string>,
  ) {
    this.element.className = 'meide-project-tools';
    this.actions.className = 'meide-project-actions';
    this.body.className = 'meide-project-content';
    this.element.append(this.actions, this.body);
    for (const tab of ['Search', 'Terminal', 'Tasks', 'Git', 'Toolchain'] as const) {
      this.button(this.actions, tab, () => this.show(tab));
    }
    this.show('Search');
  }

  reset(): void {
    ++this.projectGeneration;
    ++this.searchGeneration;
    this.stopTerminal();
    this.taskOutput = undefined;
    this.show('Search');
  }

  private button(parent: HTMLElement, name: string, onClick: () => void | Promise<void>): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.onclick = () => Promise.resolve().then(onClick).catch(error => this.line(String(error)));
    parent.append(button);
    return button;
  }

  private line(value: string, parent: HTMLElement = this.body): HTMLElement {
    const line = document.createElement('div');
    line.textContent = value;
    parent.append(line);
    return line;
  }

  show(tab: ToolTab): void {
    ++this.generation;
    ++this.searchGeneration;
    void invoke('cancel_search').catch(() => {});
    this.activeTab = tab;
    this.actions.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.textContent === tab)));
    this.body.replaceChildren();
    if (tab === 'Search') this.search();
    if (tab === 'Terminal') {
      if (this.terminalView) this.body.append(this.terminalView);
      else this.button(this.body, 'Start PowerShell', () => this.startTerminal());
    }
    if (tab === 'Tasks') void this.tasks().catch(error => this.line(String(error)));
    if (tab === 'Git') this.button(this.body, 'Load Git status', () => this.git());
    if (tab === 'Toolchain') void this.tools().catch(error => this.line(String(error)));
  }

  focusSearch(): void {
    this.show('Search');
    this.body.querySelector('input')?.focus();
  }

  showLocations(locations: { file: string; line: number; column: number }[]): void {
    this.show('Search');
    this.body.replaceChildren();
    this.line('Code locations');
    for (const { file, line, column } of locations) {
      this.button(this.body, file + ':' + line + ':' + column, () => this.open(file, line, column));
    }
  }

  showConflict(disk: string | undefined, draft: string, reload: () => Promise<void>, saveAs: () => Promise<void>): void {
    this.show('Search');
    this.body.replaceChildren();
    this.line('The file on disk differs from the version you opened.');
    if (disk !== undefined) this.button(this.body, 'Reload disk version', reload);
    this.button(this.body, 'Save draft as…', saveAs);
    const comparison = document.createElement('div');
    comparison.className = 'meide-comparison';
    for (const [label, value] of [['Disk', disk ?? 'Unavailable'], ['Draft', draft]]) {
      const column = document.createElement('div');
      this.line(label, column);
      const pre = document.createElement('pre');
      pre.textContent = value;
      column.append(pre);
      comparison.append(column);
    }
    this.body.append(comparison);
  }

  private search(): void {
    const controls = document.createElement('div');
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Search text in project';
    input.setAttribute('aria-label', 'Search text in project');
    const rows = document.createElement('div');
    const replacement = document.createElement('input');
    replacement.placeholder = 'Replacement text';
    replacement.setAttribute('aria-label', 'Replacement text');
    const paths = new Set<string>();
    let completedQuery = '';
    let canReplace = false;
    const search = async () => {
      const query = input.value;
      if (!query.trim()) return;
      const id = ++this.searchGeneration;
      completedQuery = '';
      canReplace = false;
      paths.clear();
      rows.replaceChildren();
      const output = new Channel<string>();
      let count = 0;
      output.onmessage = raw => {
        if (id !== this.searchGeneration) return;
        const { type, data } = JSON.parse(raw) as { type: string; data: SearchMatch };
        if (type !== 'match' || !data.path.text || count >= 500) return;
        count++;
        const file = data.path.text.replace(/^[.][\\/]/, '');
        paths.add(file);
        this.button(rows, file + ':' + data.line_number + '  ' + (data.lines.text ?? '').trim(), () => this.open(file, data.line_number));
      };
      try {
        await invoke('search_project', { query, results: output });
        if (id === this.searchGeneration && count < 500) {
          completedQuery = query;
          canReplace = count > 0;
        }
        if (id === this.searchGeneration && count === 0) this.line('No matches.', rows);
        if (id === this.searchGeneration && count >= 500) this.line('Showing the first 500 matches. Narrow your search for more detail.', rows);
      } catch (error) {
        if (id === this.searchGeneration) this.line(String(error), rows);
      }
    };
    input.onkeydown = event => { if (event.key === 'Enter') void search(); };
    controls.append(input);
    this.button(controls, 'Search', search);
    this.button(controls, 'Cancel', async () => {
      this.searchGeneration++;
      canReplace = false;
      await invoke('cancel_search');
    });
    controls.append(replacement);
    this.button(controls, 'Preview replacement', async () => {
      if (!canReplace || input.value !== completedQuery) {
        this.line('Run a search with fewer than 500 matches before previewing a replacement.', rows);
        return;
      }
      const changes = await this.replacement([...paths], completedQuery, replacement.value);
      rows.replaceChildren();
      if (!changes.length) { this.line('No files to change.', rows); return; }
      const apply = this.button(rows, 'Apply ' + changes.length + ' file changes', async () => {
        apply.disabled = true;
        this.line(await this.applyReplacement(changes), rows);
      });
      for (const change of changes) {
        const details = document.createElement('details');
        const title = document.createElement('summary');
        title.textContent = change.path;
        const diff = document.createElement('pre');
        const before = change.before.split(/\r?\n/);
        const after = change.after.split(/\r?\n/);
        diff.textContent = before.flatMap((line, index) => line === after[index] ? [] :
          ['Line ' + (index + 1), '− ' + line, '+ ' + (after[index] ?? '')]).join('\n');
        details.open = changes.length === 1;
        details.append(title, diff);
        rows.append(details);
      }
    });
    this.body.append(controls, rows);
  }

  private async startTerminal(): Promise<void> {
    const generation = this.generation;
    if (!await this.trust() || generation !== this.generation) return;
    this.stopTerminal();
    this.body.replaceChildren();
    const controls = document.createElement('div');
    const host = document.createElement('div');
    const view = document.createElement('div');
    view.className = 'meide-terminal-view';
    host.className = 'meide-pty-host';
    this.button(controls, 'Stop PowerShell', () => { this.stopTerminal(); this.show('Terminal'); });
    view.append(controls, host);
    this.terminalView = view;
    this.body.append(view);
    const terminal = new Terminal({ theme: { background: '#11252c' }, fontSize: 12, scrollback: 3000 });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    fit.fit();
    this.terminal = terminal;
    const output = new Channel<{ type: 'data' | 'exit'; bytes?: number[]; code?: number }>();
    let running = false;
    output.onmessage = message => {
      if (this.terminal !== terminal) return;
      if (message.type === 'data' && message.bytes) terminal.write(Uint8Array.from(message.bytes));
      if (message.type === 'exit') {
        running = false;
        terminal.writeln('\r\nPowerShell exited (' + message.code + ').');
      }
    };
    terminal.onData(data => { if (running) void invoke('terminal_input', { data }).catch(error => terminal.write(String(error))); });
    this.observer = new ResizeObserver(() => {
      if (host.offsetWidth) fit.fit();
      if (running) void invoke('terminal_resize', { rows: terminal.rows, cols: terminal.cols }).catch(() => {});
    });
    this.observer.observe(host);
    try {
      await invoke('start_terminal', { rows: terminal.rows, cols: terminal.cols, output });
      running = true;
      terminal.focus();
    } catch (error) {
      this.stopTerminal();
      host.replaceChildren();
      this.line(String(error), host);
      this.button(controls, 'Try again', () => this.startTerminal());
    }
  }

  private stopTerminal(): void {
    if (!this.terminal) return;
    this.observer?.disconnect();
    this.terminal.dispose();
    this.terminal = undefined;
    this.terminalView = undefined;
    void invoke('close_terminal').catch(() => {});
  }

  private async tasks(): Promise<void> {
    const generation = this.generation;
    const scripts = await invoke<string[]>('project_scripts').catch(() => []);
    if (generation !== this.generation) return;
    const controls = document.createElement('div');
    const output = this.taskOutput ??= document.createElement('div');
    output.setAttribute('role', 'log');
    this.body.append(controls, output);
    const run = (task: string, argument?: string) => async () => {
      if (!await this.trust() || generation !== this.generation) return;
      output.replaceChildren();
      const projectGeneration = this.projectGeneration;
      const channel = new Channel<{ line?: string; exit?: number | null }>();
      channel.onmessage = message => {
        if (projectGeneration !== this.projectGeneration) return;
        if (message.line !== undefined) {
          const match = /^\s*(?:-->\s*)?((?:[a-z]:)?[^:\r\n]+\.(?:ts|tsx|js|py|rs))(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))/i.exec(message.line);
          if (match) this.button(output, message.line, () => this.open(match[1], +(match[2] ?? match[4]), +(match[3] ?? match[5] ?? 1)));
          else this.line(message.line, output);
          if (output.childElementCount > 3000) output.firstElementChild?.remove();
        }
        if ('exit' in message) this.line('Exit: ' + (message.exit ?? 'terminated'), output);
      };
      await invoke('run_project_task', { task, argument, output: channel });
    };
    for (const script of scripts) this.button(controls, 'npm: ' + script, run('npm', script));
    this.button(controls, 'Run Python file', () => run('python', this.activePath())());
    this.button(controls, 'pytest', run('pytest'));
    for (const task of ['run', 'check', 'test']) this.button(controls, 'cargo ' + task, run('cargo-' + task));
  }

  private async git(): Promise<void> {
    const generation = this.generation;
    if (!await this.trust() || generation !== this.generation) return;
    const git = (action: string, paths: string[] = [], message?: string) => invoke<string>('project_git', { action, paths, message });
    const status = await git('status');
    if (generation !== this.generation) return;
    this.body.replaceChildren();
    const controls = document.createElement('div');
    const rows = document.createElement('div');
    const diff = document.createElement('pre');
    const input = document.createElement('input');
    input.placeholder = 'Commit message';
    input.setAttribute('aria-label', 'Commit message');
    controls.append(input);
    this.button(controls, 'Commit staged changes', async () => {
      if (!input.value.trim()) return;
      await git('commit', [], input.value.trim());
      await this.git();
    });
    this.button(controls, 'Refresh', () => this.git());
    this.body.append(controls, rows, diff);
    const entries = status.split('\0').filter(Boolean);
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      const code = entry.slice(0, 2);
      const path = entry.slice(3);
      const previous = /[RC]/.test(code) ? entries[++index] : undefined;
      const paths = previous ? [path, previous] : [path];
      const row = this.line(code + ' ' + path, rows);
      this.button(row, 'Diff', async () => { diff.textContent = await git('diff', paths) || 'No unstaged diff.'; });
      if (code[0] !== ' ' && code[0] !== '?') {
        this.button(row, 'Staged diff', async () => { diff.textContent = await git('staged', paths); });
        this.button(row, 'Unstage', async () => { await git('unstage', paths); await this.git(); });
      }
      if (code[1] !== ' ') this.button(row, 'Stage', async () => { await git('stage', paths); await this.git(); });
    }
    if (!entries.length) this.line('Working tree is clean.', rows);
  }

  private async tools(): Promise<void> {
    const generation = this.generation;
    const tools = await invoke<Toolchain>('toolchain');
    if (generation !== this.generation) return;
    this.body.replaceChildren();
    this.button(this.body, 'Check again', () => this.tools());
    this.button(this.body, 'Choose Python interpreter…', async () => {
      const path = await openDialog({ title: 'Select python.exe', filters: [{ name: 'Python', extensions: ['exe'] }] });
      if (path) { await invoke('select_python', { path }); await this.tools(); }
    });
    this.line('Node.js: ' + (tools.node ?? 'Install Node.js and add it to PATH.'));
    this.line('npm: ' + (tools.npm ? 'Detected' : 'Install npm with Node.js.'));
    this.line('TypeScript LSP: ' + (tools.typescript ? 'Detected' : 'npm install -g typescript typescript-language-server'));
    this.line('Python: ' + (tools.python ?? 'Install Python and add it to PATH.'));
    this.line('Python LSP: ' + (tools.pylsp ? 'Detected' : 'Install python-lsp-server in the selected environment.'));
    this.line('pytest: ' + (tools.pytest ? 'Detected' : 'Install pytest in the selected environment.'));
    this.line('Cargo: ' + (tools.cargo ?? 'Install Rust using rustup.'));
    this.line('Rust analyzer: ' + (tools.rustAnalyzer ?? 'rustup component add rust-analyzer'));
    this.line('Git: ' + (tools.git ?? 'Install Git for Windows and add it to PATH.'));
  }
}
