import { existsSync } from 'fs';
import { join } from 'path';
import { readJsonSafe } from '../utils/json-safe.js';
import { loadManifest } from './manifest.js';

// installed: false  → não há state.json
// corrupt: caminho  → arquivo de controle ilegível; o comando deve parar
export function checkExistingInstallation(projectRoot) {
  const statePath = join(projectRoot, '.reversa', 'state.json');

  if (!existsSync(statePath)) {
    return { installed: false };
  }

  let state;
  try {
    state = readJsonSafe(statePath);
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('not a JSON object');
    for (const key of ['engines', 'agents', 'created_files']) {
      if (state[key] != null && !Array.isArray(state[key])) throw new Error(`"${key}" is not a list`);
    }
  } catch (err) {
    return { installed: false, corrupt: '.reversa/state.json', reason: err.message };
  }

  try {
    return { installed: true, version: state.version ?? '?', state, manifest: loadManifest(projectRoot) };
  } catch (err) {
    return { installed: false, corrupt: '.reversa/_config/files-manifest.json', reason: err.message };
  }
}

export function checkFileConflict(filePath) {
  return existsSync(filePath);
}
