import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const [app, root, toolEnvironment] = process.argv.slice(2);
if (toolEnvironment) {
  const details = JSON.parse(await fs.readFile(toolEnvironment, 'utf8'));
  for (const [name, value] of Object.entries(details)) {
    if (value) process.env[name] = value;
  }
}
const port = 9247;
const url = 'http://127.0.0.1:' + port;
const ps = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
const run = promisify(execFile);
const env = {
  ...process.env,
  WEBVIEW2_USER_DATA_FOLDER: path.join(import.meta.dirname, 'test-webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port + ' --enable-logging'
};
const recentProjects = path.join(process.env.LOCALAPPDATA, 'com.mecraft.meide', 'recent-folders.json');
const trustedProjects = path.join(path.dirname(recentProjects), 'trusted-folders.json');
const projects = [
  { name: 'TypeScript', language: 'typescript', file: 'index.ts', call: [2,14], tasks: ['npm: start','npm: test'],
    files: {
      'package.json': JSON.stringify({name:'preview-smoke',type:'module',scripts:{start:'node index.ts',test:'node index.ts'}}),
      'tsconfig.json': JSON.stringify({compilerOptions:{strict:true},files:['index.ts']}),
      'index.ts': '\ufefffunction answer(): number { return 42; }\r\nconsole.log(answer());\r\n'
    }
  },
  { name: 'Python', language: 'python', file: 'test_value.py', call: [5,13], tasks: ['Run Python file','pytest'],
    files: { 'test_value.py': 'def answer():\n    return 42\n\ndef test_value():\n    assert answer() == 42\n\nprint(answer())\n' }
  },
  { name: 'Rust', language: 'rust', file: 'main.rs', call: [2,29], tasks: ['cargo run','cargo check','cargo test'],
    files: {
      'Cargo.toml': '[package]\nname = "preview_smoke"\nversion = "0.1.0"\nedition = "2024"\n',
      'src/main.rs': 'fn answer() -> u32 { 42 }\nfn main() { println!("{}", answer()); }\n#[test] fn test_answer() { assert_eq!(answer(), 42); }\n'
    }
  }
];
const git = (folder, ...args) => execFileSync('git.exe', ['-C', folder, ...args], { encoding: 'utf8' }).trim();

async function fixture(project) {
  const folder = path.join(root, project.name);
  for (const [name, content] of Object.entries({...project.files, '.gitignore':'target/\n.pytest_cache/\n__pycache__/\n'})) {
    const file = path.join(folder, name);
    await fs.mkdir(path.dirname(file), {recursive:true});
    await fs.writeFile(file, content);
  }
  git(folder, 'init');
  git(folder, 'config', 'user.name', 'meIDE validation');
  git(folder, 'config', 'user.email', 'meide-validation@example.invalid');
  git(folder, 'config', 'core.autocrlf', 'false');
  git(folder, 'add', '.');
  git(folder, 'commit', '-m', 'Fixture baseline');
  return folder;
}

let child;
let browser;
let page;
const button = name => page.getByRole('button', {name, exact:true});
const editor = () => page.locator('.cm-content[contenteditable=true]');
const fileButton = name => page.locator('#meide-workspace-files-list [data-open-id][title$="' + name + '"]');

async function launch() {
  child = spawn(app, [], {env, cwd:path.dirname(app), stdio:['ignore','inherit','inherit']});
  for (let trial = 0; trial < 260; trial++) {
    if (child.exitCode !== null) throw new Error('Application exited ' + child.exitCode);
    try {
      if ((await fetch(url + '/json/version', {signal:AbortSignal.timeout(1200)})).ok) {
        browser = await chromium.connectOverCDP(url, {timeout:3000});
        const context = browser.contexts()[0];
        page = context.pages()[0] ?? await context.waitForEvent('page', { timeout:15000 });
        await page.locator('#meide-btn-open-folder').waitFor({timeout:15000});
        page.setDefaultTimeout(30000);
        return;
      }
    } catch (error) {
      if (browser) throw error;
    }
    await delay(300);
  }
  const snapshot = await run(ps, ['-NoProfile','-Command',
    "Get-Process meide,msedgewebview2,explorer -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,SessionId,MainWindowTitle | Format-Table"]).catch(() => null);
  if (snapshot) console.log(snapshot.stdout);
  throw new Error('WebView2 did not start');
}

async function shutdown(crash = false) {
  if (!child || child.exitCode !== null) return;
  const exit = once(child, 'close');
  if (!crash && page) {
    const request = page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|close', {label:'main'})).catch(() => {});
    await Promise.race([exit, request, delay(2000)]);
  }
  if (child.exitCode === null) {
    await run('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']).catch(error => {
      if (child.exitCode === null) throw error;
    });
  }
  await exit;
  if (browser) await browser.close();
  browser = undefined;
  page = undefined;
  await delay(900);
}

async function search(marker) {
  await page.keyboard.press('Control+Shift+f');
  const field = page.getByRole('searchbox', {name:'Search text in project'});
  await field.fill(marker);
  await field.press('Enter');
  await page.getByRole('button', {name:/return 42|u32 \{ 42/}).first().waitFor();
}

async function runTask(task) {
  await button(task).click();
  const log = page.getByRole('log');
  try {
    const exit = log.getByText(/^Exit: /);
    await exit.waitFor({timeout:90000});
    assert.equal(await exit.innerText(),'Exit: 0');
    if (task === 'cargo run') assert.match(await log.innerText(), /^42\s*$/m);
    if (task === 'cargo check') assert.match(await log.innerText(), /Finished .*profile/);
    if (task === 'cargo test') assert.match(await log.innerText(), /test result: ok\. 1 passed/);
  } catch (error) {
    console.log(task + ' output:', await log.innerText());
    console.log(task + ' status:', await page.locator('#meide-status').innerText());
    throw error;
  }
}

async function acceptance(project, folder) {
  const recent = await fs.readFile(recentProjects, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  await fs.mkdir(path.dirname(recentProjects), {recursive:true});
  if (!recent.includes(folder)) await fs.writeFile(recentProjects, JSON.stringify([...recent, folder]));
  await page.keyboard.press('Control+Shift+p');
  await button('Recent: ' + folder).click();
  try {
    await button('Trust workspace for tools').waitFor({timeout:5000});
  } catch (error) {
    console.log(await page.evaluate(() => ({status:document.querySelector('#meide-status')?.textContent, trust:document.querySelector('#meide-workspace-mode')?.textContent, buttons:[...document.querySelectorAll('[data-open-id]')].map(x=>x.textContent.trim()).slice(0,6)})));
    throw error;
  }
  if (project.language === 'rust') await page.locator('[data-folder-path="src/"]').click();
  await fileButton(project.file).click();
  await editor().waitFor();
  assert.equal(await editor().getAttribute('contenteditable'), 'true');
  await search(project.language === 'rust' ? 'u32 { 42' : 'return 42');
  console.log(project.name + ' opened for editing and search in an untrusted workspace.');
  // The guest receives only our test folders. Load their trusted state after
  // checking the untrusted workbench, without sending keystrokes to a native modal.
  const trusted = await fs.readFile(trustedProjects, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  await fs.writeFile(trustedProjects, JSON.stringify([...trusted,folder]));
  await shutdown();
  await launch();
  await button('Workspace trusted').waitFor();
  await editor().waitFor();

  if (project.language === 'rust') {
    const rust = await run('rust-analyzer.exe', ['--version'], {encoding:'utf8',timeout:20000});
    console.log('Rust analyzer in the desktop environment:', rust.stdout.trim());
    await button('Tasks').click();
    await runTask('cargo check');
    console.log('Rust cargo check passed before starting its language server');
  }
  const ready = page.getByText(project.language + ' language server ready.', {exact:true});
  for (let attempt = 0; attempt < 3; attempt++) {
    await editor().press('Control+Shift+p');
    await button('Start Language Services').click();
    try {
      await ready.waitFor({timeout:12000});
      break;
    } catch (error) {
      console.log(project.name + ' language server status:', await page.locator('#meide-status').innerText());
      if (attempt === 2) throw error;
    }
  }
  await editor().press('Control+Home');
  for (let row = 1; row < project.call[0]; row++) await editor().press('ArrowDown');
  await editor().press('Home');
  for (let col = 1; col < project.call[1]; col++) await editor().press('ArrowRight');
  const cursor = page.locator('#meide-cursor');
  for (let attempt = 0; attempt < 50 && !(await cursor.innerText()).startsWith('Ln 1,'); attempt++) {
    await editor().press('F12');
    await delay(1000);
  }
  assert.match(await cursor.innerText(), /^Ln 1,/);
  const syntaxError = { typescript:'\nconst diagnostic: number = "wrong";', python:'\nnot_a_defined_name;', rust:'\nfn broken(' }[project.language];
  await editor().press('Control+End');
  await page.keyboard.insertText(syntaxError);
  await page.locator('.cm-lintRange-error,.cm-lintPoint-error').first().waitFor({state:'attached'});
  await editor().press('Control+z');
  await editor().press('Control+End');
  const comment = project.language === 'python' ? '# preview acceptance' : '// preview acceptance';
  await page.keyboard.insertText('\n' + comment);
  await editor().getByText('preview acceptance', {exact:false}).waitFor();
  await editor().press('Control+s');
  await page.getByText('Saved ' + project.file, {exact:true}).waitFor();
  const file = path.join(folder, Object.keys(project.files).find(name => name.endsWith(project.file)));
  const contents = await fs.readFile(file, 'utf8');
  assert.ok(contents.includes(comment));
  if (project.language === 'typescript') {
    assert.equal(contents.charCodeAt(0), 0xfeff);
    assert.ok(!contents.replaceAll('\r\n','').includes('\n'));
  }

  await button('Tasks').click();
  for (const task of project.tasks) {
    await runTask(task);
    console.log(project.name + ' ' + task + ' passed');
  }
  await button('Git').click();
  await button('Load Git status').click();
  const row = page.locator('.meide-project-content div > div').filter({hasText:project.file}).filter({has: button('Stage')});
  await row.last().getByRole('button', {name:'Stage',exact:true}).click();
  const staged = page.locator('.meide-project-content div > div').filter({hasText:project.file}).filter({has:button('Staged diff')});
  await staged.last().getByRole('button', {name:'Staged diff',exact:true}).click();
  await page.locator('.meide-project-content pre').getByText(/preview acceptance/).waitFor();
  await page.getByRole('textbox', {name:'Commit message'}).fill('Commit from meIDE');
  await button('Commit staged changes').click();
  for (let retry = 0; retry < 20 && git(folder,'log','-1','--format=%s') !== 'Commit from meIDE'; retry++) await delay(250);
  assert.equal(git(folder,'log','-1','--format=%s'),'Commit from meIDE');
  await shutdown();
  await launch();
  await editor().getByText('preview acceptance', {exact:false}).waitFor();
  console.log(project.name + ' project completed and restored');
}

try {
  await launch();
  for (const project of projects) await acceptance(project, await fixture(project));
  const file = path.join(root,'Rust','src','main.rs');
  await fs.appendFile(file,'\n// external change');
  await editor().press('Control+End');
  await page.keyboard.insertText('\n// recover this draft');
  await editor().press('Control+s');
  await button('Reload disk version').waitFor();
  assert.match(await fs.readFile(file,'utf8'),/external change/);
  assert.doesNotMatch(await fs.readFile(file,'utf8'),/recover this draft/);
  const project = await fs.realpath(path.join(root, 'Rust'));
  const sessionId = createHash('sha256').update(project).digest('hex');
  const stored = path.join(process.env.LOCALAPPDATA,'com.mecraft.meide','sessions',sessionId + '.json');
  let draft = '';
  for (let retry = 0; retry < 40 && !draft.includes('recover this draft'); retry++) {
    draft = await fs.readFile(stored, 'utf8').catch(() => '');
    if (!draft.includes('recover this draft')) await delay(50);
  }
  assert.match(draft,/recover this draft/);
  await shutdown(true);
  await launch();
  await editor().getByText('recover this draft', {exact:false}).waitFor();
  console.log('External change remained on disk and unsaved edits were restored after stopping meIDE.');
} finally {
  await shutdown(true);
}
