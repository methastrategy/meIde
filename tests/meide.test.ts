import { describe, it, expect, vi } from 'vitest';
import { setupMockDom } from '../packages/studio-shell/tests/mock-dom';
import {
  MeIDEApp,
  getFileLanguage,
  getFileIcon,
  renderMarkdownHtml,
  sanitizeRenderedHtml,
  escapeHtml,
  type IdeFile,
} from '../src/main';

describe('meIDE Standalone AI IDE Engine Suite', () => {
  it('detects programming languages and icons with high fidelity', () => {
    expect(getFileLanguage('app.ts')).toBe('typescript');
    expect(getFileLanguage('component.tsx')).toBe('typescript');
    expect(getFileLanguage('index.js')).toBe('javascript');
    expect(getFileLanguage('README.md')).toBe('markdown');
    expect(getFileLanguage('config.json')).toBe('json');
    expect(getFileLanguage('main.rs')).toBe('rust');
    expect(getFileLanguage('script.py')).toBe('python');
    expect(getFileLanguage('data.txt')).toBe('plaintext');

    expect(getFileIcon('typescript', 'app.ts')).toBe('🔷');
    expect(getFileIcon('markdown', 'README.md')).toBe('📝');
    expect(getFileIcon('json', 'config.json')).toBe('📦');
    expect(getFileIcon('rust', 'main.rs')).toBe('🦀');
    expect(getFileIcon('python', 'script.py')).toBe('🐍');
    expect(getFileIcon('plaintext', 'doc.pdf')).toBe('📄');
    expect(getFileIcon('plaintext', 'photo.png')).toBe('🖼️');
  });

  it('renders mathematical equations and Markdown correctly', () => {
    const raw = '# Hello\n$$\\int_0^1 x dx = \\frac{1}{2}$$\nHere is $E=mc^2$ inline.';
    const html = renderMarkdownHtml(raw);
    expect(html).toContain('<h1');
    expect(html).toContain('ide-math-block');
    expect(html).toContain('ide-math-inline');
  });

  it('initializes default workspace files and memory execution state', () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    expect(app.ideFiles.length).toBeGreaterThanOrEqual(4);
    expect(app.ideFiles.some(f => f.name === 'welcome.md')).toBe(true);
    expect(app.ideFiles.some(f => f.name === 'scratchpad.ts')).toBe(true);
    expect(app.ideFiles.some(f => f.name === 'settings.json')).toBe(true);

    const titlebar = doc.querySelector('.meide-titlebar');
    expect(titlebar).not.toBeNull();
    expect(titlebar?.textContent).toContain('meIDE');
  });

  it('handles multi-tab switching, closing, and new file creation', () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    // New file
    const initCount = app.ideFiles.length;
    app.handleNewFile();
    expect(app.ideFiles.length).toBe(initCount + 1);
    expect(app.activeIdeFileId).toContain('file_');

    // Switch tab
    app.switchTab('scratchpad-ts');
    expect(app.activeIdeFileId).toBe('scratchpad-ts');

    // Close tab
    app.closeTab('scratchpad-ts');
    expect(app.openIdeFileIds.includes('scratchpad-ts')).toBe(false);
  });

  it('executes built-in terminal CLI commands', () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    app.handleTerminalCommand('help');
    expect(app.terminalHistory.some(l => l.includes('Available commands:'))).toBe(true);

    app.handleTerminalCommand('stats');
    expect(app.terminalHistory.some(l => l.includes('100% In-Device Memory Execution'))).toBe(true);

    app.handleTerminalCommand('echo test-message');
    expect(app.terminalHistory.some(l => l.includes('test-message'))).toBe(true);

    app.handleTerminalCommand('clear');
    expect(app.terminalHistory.length).toBe(0);
  });

  it('processes in-device RAM AI copilot prompts and audits', () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    app.handleAiPrompt('audit security');
    const lastMsg = app.aiMessages[app.aiMessages.length - 1];
    expect(lastMsg.text).toContain('Local Security Audit');
    expect(lastMsg.text).toContain('100% Client-Side RAM');

    app.handleAiPrompt('explain');
    const explainMsg = app.aiMessages[app.aiMessages.length - 1];
    expect(explainMsg.text).toContain('Analysis of');
  });

  it('supports real folder opening and updates workspace hierarchy', async () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    const mockFolderFiles: IdeFile[] = [
      {
        id: 'f1',
        name: 'index.ts',
        path: '/my-project/index.ts',
        language: 'typescript',
        content: 'console.log("hello");',
      },
      {
        id: 'f2',
        name: 'style.css',
        path: '/my-project/style.css',
        language: 'css',
        content: 'body { color: red; }',
      },
    ];

    const res = await app.handleOpenFolder('my-project', mockFolderFiles);
    expect(res).toBe(true);
    expect(app.openedFolderName).toBe('my-project');
    expect(app.ideFiles.length).toBe(2);
    expect(app.activeIdeFileId).toBe('f1');
    expect(app.terminalHistory.some(l => l.includes('Opened folder "my-project"'))).toBe(true);
  });

  it('handles direct file save (Ctrl+S) and dirty state clearing', async () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    let writtenData = '';
    const mockWritable = {
      write: async (data: string) => { writtenData = data; },
      close: async () => {},
    };

    const active = app.ideFiles.find(f => f.id === app.activeIdeFileId)!;
    active.content = 'New edited content';
    active.isDirty = true;
    active.fileHandle = {
      createWritable: async () => mockWritable,
    };

    const saved = await app.handleSaveActiveFile();
    expect(saved).toBe(true);
    expect(active.isDirty).toBe(false);
    expect(writtenData).toBe('New edited content');
    expect(app.terminalHistory.some(l => l.includes('Saved ' + active.name))).toBe(true);
  });

  it('handles context menu lifecycle and actions', () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    app.showContextMenu('welcome-md', 100, 200);
    expect(app.isContextMenuOpen).toBe(true);
    expect(app.contextMenuTargetId).toBe('welcome-md');
    expect(app.contextMenuPos).toEqual({ x: 100, y: 200 });

    app.closeContextMenu();
    expect(app.isContextMenuOpen).toBe(false);
    expect(app.contextMenuTargetId).toBeNull();
  });

  it('manages Steam-style startup auto-updater lifecycle', async () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);

    const splash = app.runSteamStartupUpdate({ speedMs: 5, force: true });
    expect(app.isSteamUpdating).toBe(true);
    expect(doc.body.innerHTML).toContain('meApps Steam-Class Engine');
    expect(doc.body.innerHTML).toContain('Updating meIDE');

    // Manually dismiss
    splash.dismiss();
    expect(app.isSteamUpdating).toBe(false);
  });

  it.each([['en', 'Forgot password?'], ['th', 'ลืมรหัสผ่าน?']] as const)('renders signup and password recovery links in %s', (lang, recoveryLabel) => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.lang = lang;
    app.mount(doc.getElementById('app')!);

    const dialog = doc.getElementById('meide-sign-in');
    expect(dialog?.tagName).toBe('DIALOG');
    expect(dialog?.hasAttribute('open')).toBe(false);
    expect(dialog?.querySelector('#meide-auth-email')?.getAttribute('type')).toBe('email');
    expect(dialog?.querySelector('#meide-auth-password')?.getAttribute('type')).toBe('password');
    expect(dialog?.querySelector('#meide-auth-show-password')?.querySelector('svg')).not.toBeNull();
    expect(dialog?.querySelector('#btn-close-auth-modal')?.querySelector('svg')).not.toBeNull();
    const signup = new URL(dialog?.querySelector('#modal-link-web-signup')?.getAttribute('href')?.replace('&amp;', '&'));
    expect(signup.toString()).toBe('https://meapps.vercel.app/auth?tab=signup&source=desktop');
    const recovery = dialog?.querySelector('#modal-link-web-recovery');
    expect(recovery?.getAttribute('href')?.replace('&amp;', '&')).toBe('https://meapps.vercel.app/auth?tab=recovery&source=desktop');
    expect(recovery?.textContent).toBe(recoveryLabel);
    expect(recovery?.getAttribute('target')).toBe('_blank');
    expect(doc.getElementById('modal-btn-auth-google')).toBeNull();
    expect(doc.getElementById('sync-import-drawer')).toBeNull();
    expect(doc.querySelector('.auth-trust-badges')).toBeNull();
  });

  it('routes desktop signup and password recovery to their own native commands', () => {
    const { doc, win } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    new MeIDEApp().mount(doc.getElementById('app')!);
    const invoke = vi.fn(async () => undefined);
    win.__TAURI_INTERNALS__ = { invoke };
    vi.stubGlobal('isTauri', true);
    try {
      const preventDefault = vi.fn();
      doc.getElementById('modal-link-web-signup').dispatchEvent({ type: 'click', preventDefault });
      doc.getElementById('modal-link-web-recovery').dispatchEvent({ type: 'click', preventDefault });
      expect(preventDefault).toHaveBeenCalledTimes(2);
      expect(invoke.mock.calls).toEqual([
        ['open_meapps_signup', {}, undefined],
        ['open_meapps_recovery', {}, undefined],
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ['invalid credentials', () => Response.json({ error_code: 'invalid_credentials' }, { status: 400 }), 'Invalid login credentials. Check your email and password.'],
    ['unconfirmed email', () => Response.json({ error_code: 'email_not_confirmed' }, { status: 422 }), 'Email not confirmed. Confirm your email on meApps Web, then try again.'],
    ['legacy msg', () => Response.json({ msg: 'Email not confirmed' }, { status: 400 }), 'Email not confirmed. Confirm your email on meApps Web, then try again.'],
    ['legacy error_description', () => Response.json({ error_description: 'Invalid login credentials' }, { status: 422 }), 'Invalid login credentials. Check your email and password.'],
    ['network failure', () => { throw new TypeError('Failed to fetch'); }, 'Could not reach meApps. Check your connection and try again.'],
    ['server failure', () => new Response(null, { status: 503 }), 'Could not reach meApps. Check your connection and try again.'],
  ])('shows the sign-in message for %s', async (_scenario, respond, message) => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
    try {
      doc.getElementById('meide-auth-email').value = 'account@example.invalid';
      doc.getElementById('meide-auth-password').value = 'test-only-placeholder';
      doc.getElementById('meide-auth-form').dispatchEvent({ type: 'submit', preventDefault() {} });

      await vi.waitFor(() => expect(doc.getElementById('meide-auth-error').textContent).toBe(message));
      expect(doc.getElementById('meide-auth-submit').disabled).toBe(false);
      expect(app.currentSession).toBeNull();
    } finally {
      fetch.mockRestore();
    }
  });

  it('continues as a guest and uses local workspace commands without a session', () => {
    const { doc } = setupMockDom();
    doc.body.innerHTML = '<div id="app"></div>';
    const app = new MeIDEApp();
    app.mount(doc.getElementById('app')!);
    const dialog = doc.getElementById('meide-sign-in');
    // Emulate the two native dialog lifecycle methods missing from the test DOM.
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent({ type: 'close' });
    };
    dialog.querySelector('form').reset = () => {};
    doc.getElementById('meide-btn-auth').focus = () => {};
    doc.getElementById('meide-btn-auth').click();
    expect(dialog.hasAttribute('open')).toBe(true);
    doc.getElementById('meide-continue-guest').click();
    expect(dialog.hasAttribute('open')).toBe(false);

    const initialFiles = app.ideFiles.length;
    app.handleNewFile();
    expect(app.ideFiles).toHaveLength(initialFiles + 1);
    app.handleTerminalCommand('ls');
    expect(app.terminalHistory.some(line => line.includes(app.ideFiles.at(-1)!.name))).toBe(true);
    expect(app.currentSession).toBeNull();
  });

  it('neutralizes Stored XSS vectors and sanitizes preview HTML', () => {
    // 1. Test raw script and unclosed script
    const maliciousRaw = '<script>alert(document.cookie)</script><script src="evil.js">';
    const clean1 = sanitizeRenderedHtml(maliciousRaw);
    expect(clean1).not.toContain('<script');
    expect(clean1).not.toContain('evil.js');

    // 2. Test inline event handlers and slash delimiters
    const maliciousEvent = '<img src="x" onerror="evil()" /><svg/onload="evil()" />';
    const clean2 = sanitizeRenderedHtml(maliciousEvent);
    expect(clean2).not.toContain('onerror=');
    expect(clean2).not.toContain('onload=');

    // 3. Test javascript: protocol in href and src
    const maliciousUri = '<a href="javascript:alert(1)">Click</a><iframe src="javascript:evil()"></iframe>';
    const clean3 = sanitizeRenderedHtml(maliciousUri);
    expect(clean3).not.toContain('javascript:');
    expect(clean3).not.toContain('<iframe');

    // 4. Test Markdown preview rendering with XSS payloads
    const mdXss = '# Hello\n[Malicious Link](javascript:alert("XSS"))\n<img src=x onerror=alert(1)>';
    const rendered = renderMarkdownHtml(mdXss);
    expect(rendered).toContain('Hello');
    expect(rendered).not.toContain('javascript:alert');
    expect(rendered).not.toContain('onerror=alert');
  });
});
