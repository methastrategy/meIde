/**
 * Customized ESBuild entrypoint for meIDE Desktop.
 * Marks optional `@vscode/windows-ca-certs` external when its native crypt32.node
 * binary (which requires VS Spectre-mitigated libs) is not installed locally;
 * `@vscode/proxy-agent` handles that optional import fallback at runtime.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserOptions, watch } from './gen-esbuild.browser.mjs';
import { nodeOptions } from './gen-esbuild.node.mjs';
import { electronOptions } from './gen-esbuild.electron.mjs';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const crypt32NodePath = path.join(
    __dirname,
    'node_modules',
    '@vscode',
    'windows-ca-certs',
    'build',
    'Release',
    'crypt32.node',
);

if (!fs.existsSync(crypt32NodePath)) {
    const optionalWinCaCertsPlugin = {
        name: 'mecraft-optional-win-ca-certs',
        setup(build) {
            build.onResolve({ filter: /^@vscode\/windows-ca-certs$/ }, () => ({
                path: '@vscode/windows-ca-certs',
                external: true,
            }));
        },
    };
    nodeOptions.plugins = [optionalWinCaCertsPlugin, ...(nodeOptions.plugins ?? [])];
}

const browserContext = await esbuild.context(browserOptions);
const nodeContext = await esbuild.context(nodeOptions);
const electronContext = await esbuild.context(electronOptions);

if (watch) {
    await Promise.all([
        browserContext.watch(),
        nodeContext.watch(),
        electronContext.watch(),
    ]);
} else {
    try {
        await browserContext.rebuild();
        await browserContext.dispose();
        await nodeContext.rebuild();
        await nodeContext.dispose();
        await electronContext.rebuild();
        await electronContext.dispose();
    } catch {
        process.exit(1);
    }
}
