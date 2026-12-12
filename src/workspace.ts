import { basename, sep } from '@tauri-apps/api/path';
import { readDir, readFile } from '@tauri-apps/plugin-fs';

interface WorkspaceFile {
  name: string;
  relativePath: string;
  diskPath: string;
}

const generatedFolders = new Set(['.git', 'node_modules', 'target', 'dist', '.venv', '__pycache__', '.pytest_cache']);

export async function listWorkspace(
  directory: string,
  update?: (files: WorkspaceFile[]) => void,
  signal?: AbortSignal,
) {
  const files: WorkspaceFile[] = [];
  const skipped: string[] = [];
  const pending = [{ directory, relativePath: '' }];
  const separator = sep();
  while (pending.length) {
    if (signal?.aborted) break;
    const folder = pending.pop()!;
    const start = files.length;
    let entries;
    try {
      entries = await readDir(folder.directory);
    } catch (error) {
      if (!folder.relativePath) throw error;
      skipped.push(folder.relativePath);
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymlink) continue;
      const relativePath = folder.relativePath + entry.name;
      const diskPath = folder.directory.endsWith(separator)
        ? folder.directory + entry.name
        : folder.directory + separator + entry.name;
      if (entry.isDirectory && !generatedFolders.has(entry.name.toLowerCase())) {
        pending.push({ directory: diskPath, relativePath: relativePath + '/' });
      } else if (entry.isFile) {
        files.push({ name: entry.name, relativePath, diskPath });
      }
    }
    if (update && !signal?.aborted) update(files.slice(start));
  }
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true }));
  return { name: await basename(directory) || directory, files, skipped };
}

export function decodeWorkspaceText(bytes: Uint8Array): string {
  if (bytes.includes(0)) throw new Error('This file is not UTF-8 text.');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

export async function readWorkspaceText(path: string): Promise<string> {
  return decodeWorkspaceText(await readFile(path));
}
