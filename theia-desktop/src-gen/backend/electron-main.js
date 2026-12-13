// @ts-check

import '@theia/core/shared/reflect-metadata';
import { resolve } from 'path';
import { app } from 'electron';
import { performance } from 'perf_hooks';
const startupLog = (milestone) => console.debug(`Electron main: ${milestone} [${(performance.now() / 1000).toFixed(3)} s since electron main start]`);
startupLog('loading modules...');

// Workaround for https://github.com/electron/electron/issues/9225. Chrome has an issue where
// in certain locales (e.g. PL), image metrics are wrongly computed. We explicitly set the
// LC_NUMERIC to prevent this from happening (selects the numeric formatting category of the
// C locale, http://en.cppreference.com/w/cpp/locale/LC_categories).
if (process.env.LC_ALL) {
    process.env.LC_ALL = 'C';
}
process.env.LC_NUMERIC = 'C';

(async () => {
    // Useful for Electron/NW.js apps as GUI apps on macOS doesn't inherit the `$PATH` define
    // in your dotfiles (.bashrc/.bash_profile/.zshrc/etc).
    // https://github.com/electron/electron/issues/550#issuecomment-162037357
    // https://github.com/eclipse-theia/theia/pull/3534#issuecomment-439689082
    (await import('@theia/core/electron-shared/fix-path')).default();

    const theiaAppProjectPath = resolve(import.meta.dirname, '..', '..');
    process.env.THEIA_APP_PROJECT_PATH = theiaAppProjectPath;
    const { default: electronMainApplicationModule } = await import('@theia/core/lib/electron-main/electron-main-application-module');
    const { ElectronMainApplication, ElectronMainApplicationGlobals } = await import('@theia/core/lib/electron-main/electron-main-application');
    const { Container } = await import('@theia/core/shared/inversify');

    const config = {
    "applicationName": "meIDE",
    "defaultTheme": {
        "light": "light",
        "dark": "meCraft Dark Gold Sanctuary"
    },
    "defaultIconTheme": "theia-file-icons",
    "electron": {
        "windowOptions": {
            "title": "meIDE — meCraft AI IDE",
            "backgroundColor": "#10151f",
            "width": 1280,
            "height": 840
        },
        "showWindowEarly": true,
        "splashScreenOptions": {},
        "appUserModelId": "",
        "uriScheme": "theia"
    },
    "defaultLocale": "",
    "validatePreferencesSchema": true,
    "reloadOnReconnect": false,
    "uriScheme": "theia",
    "preferences": {
        "workbench.colorTheme": "meCraft Dark Gold Sanctuary",
        "editor.fontFamily": "'Cascadia Code', 'JetBrains Mono', 'IBM Plex Sans Thai', Consolas, monospace",
        "editor.fontSize": 14,
        "files.autoSave": "afterDelay",
        "terminal.integrated.shell.windows": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        "terminal.integrated.profiles.windows": {
            "PowerShell": {
                "path": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
            }
        }
    }
};
    const isSingleInstance = true;

    if (isSingleInstance && !app.requestSingleInstanceLock(process.argv)) {
        // There is another instance running, exit now. The other instance will request focus.
        app.quit();
        return;
    }

    const container = new Container();
    container.load(electronMainApplicationModule);
    container.bind(ElectronMainApplicationGlobals).toConstantValue({
        THEIA_APP_PROJECT_PATH: theiaAppProjectPath,
        THEIA_BACKEND_MAIN_PATH: resolve(import.meta.dirname, 'main.js'),
        THEIA_FRONTEND_HTML_PATH: resolve(import.meta.dirname, '..', '..', 'lib', 'frontend', 'index.html'),
        THEIA_SECONDARY_WINDOW_HTML_PATH: resolve(import.meta.dirname, '..', '..', 'lib', 'frontend', 'secondary-window.html')
    });
    startupLog('container created');

    function load(raw) {
        return Promise.resolve(raw.default).then(module =>
            container.load(module)
        );
    }

    async function start() {
        startupLog('resolving application');
        const application = container.get(ElectronMainApplication);
        startupLog('application resolved');
        await application.start(config);
    }

    try {
        await load(await import('@theia/filesystem/lib/electron-main/electron-main-module'));
        startupLog('modules loaded');
        await start();
    } catch (reason) {
        if (typeof reason !== 'number') {
            console.error('Failed to start the electron application.');
            if (reason) {
                console.error(reason);
            }
        }
        app.quit();
    };
})();
