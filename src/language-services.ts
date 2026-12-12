import { Channel, invoke } from '@tauri-apps/api/core';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorState, Extension } from '@codemirror/state';
import { hoverTooltip } from '@codemirror/view';
import { setDiagnostics } from '@codemirror/lint';

type Point = { line: number; character: number };
type Range = { start: Point; end: Point };
type Location = { uri?: string; range?: Range; targetUri?: string; targetSelectionRange?: Range };
type Problem = { range: Range; message: string; severity?: number };
type LanguageFile = { diskPath?: string; language: string; content: string };
type Json = Record<string, unknown>;
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

function uri(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  if (parts[0] === '' && parts[1] === '') return 'file://' + parts.slice(2).map(encodeURIComponent).join('/');
  return 'file:///' + parts.map((part, index) => index === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part)).join('/');
}

function documentKey(target: string): string {
  try {
    const file = new URL(target);
    return (file.hostname + decodeURIComponent(file.pathname)).toLowerCase();
  } catch {
    return target.toLowerCase();
  }
}

function position(state: EditorState, offset: number): Point {
  const line = state.doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

function offset(state: EditorState, point: Point): number {
  const line = state.doc.line(Math.min(state.doc.lines, Math.max(1, point.line + 1)));
  return line.from + Math.min(line.length, Math.max(0, point.character));
}

class Client {
  readonly docs = new Map<string, number>();
  private count = 0;
  private pending = new Map<number, Pending>();
  private ordered = Promise.resolve();
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(readonly language: string, root: string, private readonly handleDiagnostics: (uri: string, problems: Problem[]) => void,
    private readonly failure: (reason: string) => void) {
    const output = new Channel<Json>();
    output.onmessage = message => this.handle(message);
    this.ready = invoke('start_language', { language, output }).then(async () => {
      await this.request('initialize', {
        processId: null, rootUri: uri(root), workspaceFolders: [{ uri: uri(root), name: root.split(/[\\/]/).at(-1) }],
        capabilities: { general: { positionEncodings: ['utf-16'] },
          textDocument: {
            publishDiagnostics: { versionSupport: true, relatedInformation: true },
            completion: { completionItem: { snippetSupport: false } },
            hover: { contentFormat: ['plaintext', 'markdown'] },
          } },
      });
      await this.send({ method: 'initialized', params: {} });
    });
  }

  private handle(message: Json): void {
    if (this.disposed) return;
    if (message.meideExit) {
      this.dispose();
      this.failure(this.language + ' language server exited. Check Toolchain and try again.');
      return;
    }
    if (typeof message.id === 'number' && !message.method) {
      const item = this.pending.get(message.id);
      if (!item) return;
      this.pending.delete(message.id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(JSON.stringify(message.error)));
      else item.resolve(message.result);
      return;
    }
    if (message.method === 'textDocument/publishDiagnostics') {
      const data = message.params as { uri: string; diagnostics: Problem[] };
      this.handleDiagnostics(data.uri, data.diagnostics);
    }
    if (message.method && message.id !== undefined) {
      if (message.method === 'workspace/configuration') {
        const params = message.params as { items?: unknown[] } | undefined;
        void this.send({ id: message.id, result: (params?.items ?? []).map(() => null) }).catch(() => {});
      } else if (message.method === 'client/registerCapability' || message.method === 'window/workDoneProgress/create') {
        void this.send({ id: message.id, result: null }).catch(() => {});
      } else {
        void this.send({ id: message.id, error: { code: -32601, message: 'Client method not supported' } }).catch(() => {});
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error('Language server closed'));
    }
    this.pending.clear();
  }

  send(message: Json): Promise<void> {
    const sent = this.ordered.then(() => {
      if (this.disposed) throw new Error('Language server closed');
      return invoke<void>('language_message', { language: this.language, message: { jsonrpc: '2.0', ...message } });
    });
    this.ordered = sent.catch(() => {});
    return sent;
  }

  request(method: string, params: Json): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++this.count;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Language server request timed out'));
      }, 8000);
      this.pending.set(id, { resolve, reject, timer });
      void this.send({ id, method, params }).catch(error => {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      });
    });
  }
}

export class LanguageServices {
  private readonly clients = new Map<string, Client>();
  private readonly problems = new Map<string, Problem[]>();
  private root?: string;

  constructor(private readonly status: (text: string) => void, private readonly changed: () => void) {}

  reset(root?: string): void {
    this.root = root;
    this.clients.forEach(client => client.dispose());
    this.clients.clear();
    this.problems.clear();
  }

  async start(file: LanguageFile): Promise<void> {
    if (!this.root || !file.diskPath) throw new Error('Open a file inside a project first.');
    const language = file.language === 'javascript' ? 'typescript' : file.language;
    if (!['typescript', 'python', 'rust'].includes(language)) throw new Error('Language server unavailable for this file.');
    const existing = this.clients.get(language);
    if (existing) {
      await existing.ready;
      this.sync(file, false);
      return;
    }
    const client = new Client(language, this.root,
      (target, problems) => {
        if (this.clients.get(language) !== client) return;
        this.problems.set(documentKey(target), problems);
        this.changed();
      },
      reason => {
        if (this.clients.get(language) !== client) return;
        this.clients.delete(language);
        this.status(reason);
      });
    this.clients.set(language, client);
    try {
      await client.ready;
      this.sync(file, false);
      this.status(language + ' language server ready.');
    } catch (error) {
      if (this.clients.get(language) === client) this.clients.delete(language);
      client.dispose();
      throw error;
    }
  }

  private client(file: LanguageFile): Client | undefined {
    return this.clients.get(file.language === 'javascript' ? 'typescript' : file.language);
  }

  sync(file: LanguageFile, modified: boolean): void {
    const client = this.client(file);
    if (!file.diskPath || !client) return;
    const target = uri(file.diskPath);
    void client.ready.then(() => {
      const version = client.docs.get(target);
      if (version === undefined) {
        client.docs.set(target, 1);
        return client.send({ method: 'textDocument/didOpen', params: {
          textDocument: { uri: target, languageId: file.language, version: 1, text: file.content },
        } });
      }
      if (modified) {
        client.docs.set(target, version + 1);
        return client.send({ method: 'textDocument/didChange', params: {
          textDocument: { uri: target, version: version + 1 }, contentChanges: [{ text: file.content }],
        } });
      }
    }).catch(() => {});
  }

  async locate(file: LanguageFile, state: EditorState, references = false): Promise<Location[]> {
    const client = this.client(file);
    if (!client || !file.diskPath) throw new Error('Start language services for this file first.');
    const params = { textDocument: { uri: uri(file.diskPath) }, position: position(state, state.selection.main.head) };
    const value = await client.request(references ? 'textDocument/references' : 'textDocument/definition',
      references ? { ...params, context: { includeDeclaration: true } } : params);
    return Array.isArray(value) ? value : value ? [value as Location] : [];
  }

  location(location: Location) {
    const target = location.targetUri ?? location.uri;
    const range = location.targetSelectionRange ?? location.range;
    if (!target || !range) return undefined;
    try {
      const parsed = new URL(target);
      if (parsed.protocol !== 'file:') return undefined;
      const path = decodeURIComponent(parsed.pathname);
      return { file: parsed.host ? '//' + parsed.host + path : path.replace(/^\/(?=[a-z]:)/i, ''), line: range.start.line + 1, column: range.start.character + 1 };
    } catch { return undefined; }
  }

  diagnostics(file: LanguageFile, state: EditorState) {
    const problems = file.diskPath ? this.problems.get(documentKey(uri(file.diskPath))) : undefined;
    return setDiagnostics(state, (problems ?? []).map(problem => ({
      from: offset(state, problem.range.start),
      to: offset(state, problem.range.end),
      message: problem.message,
      severity: problem.severity === 1 ? 'error' : problem.severity === 2 ? 'warning' : 'info',
    })));
  }

  extensions(file: LanguageFile): Extension {
    return hoverTooltip(async (view, pos) => {
      const client = this.client(file);
      if (!client || !file.diskPath) return null;
      const result = await client.request('textDocument/hover', {
        textDocument: { uri: uri(file.diskPath) }, position: position(view.state, pos),
      }).catch(() => null) as { contents?: unknown } | null;
      if (!result?.contents) return null;
      const values = Array.isArray(result.contents) ? result.contents : [result.contents];
      const text = values.map(value => typeof value === 'string' ? value : value?.value ?? '').join('\n');
      return { pos, create: () => {
        const dom = document.createElement('pre');
        dom.className = 'meide-language-hover';
        dom.textContent = text;
        return { dom };
      } };
    });
  }

  async complete(file: LanguageFile, context: CompletionContext): Promise<CompletionResult | null> {
    const prefix = context.matchBefore(/[\w$]+/);
    const client = this.client(file);
    if (!client || !file.diskPath || (!prefix && !context.explicit)) return null;
    const result = await client.request('textDocument/completion', {
      textDocument: { uri: uri(file.diskPath) }, position: position(context.state, context.pos),
    }).catch(() => null) as { items?: { label: string; insertText?: string; detail?: string; insertTextFormat?: number }[] } | null;
    const items = Array.isArray(result) ? result : result?.items ?? [];
    if (context.aborted) return null;
    return { from: prefix?.from ?? context.pos, options: items.slice(0, 200).map(item => ({
      label: item.label, detail: item.detail, apply: item.insertTextFormat === 2 ? item.label : item.insertText ?? item.label,
    })) };
  }
}
