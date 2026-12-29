import { lstatSync } from 'node:fs';
import { join, win32 } from 'node:path';

// Accept a strict descendant only. Never follow a link or junction on the way.
export function projectPath(root, value) {
  if (typeof value !== 'string' || !value.trim() || win32.parse(value).root ||
      value.includes('\0') || value.includes(':')) return null;
  const parts = value.split(/[\\/]/).filter(part => part && part !== '.');
  if (!parts.length || parts.some(part => part === '..' || /^[. ]+$/.test(part))) return null;
  let path = root;
  try {
    for (const part of parts) {
      path = join(path, part);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return null;
    }
    return path;
  } catch {
    return null;
  }
}
