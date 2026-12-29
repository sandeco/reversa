import { existsSync } from 'fs';
import { join } from 'path';
import { readJsonSafe } from '../utils/json-safe.js';

// state.json que existe mas não pôde ser lido (ver checkExistingInstallation):
// o comando para com diagnóstico e código de saída 1, sem tocar no projeto.
export function reportInvalidState(existing, chalk) {
  console.log(chalk.red(`  .reversa/state.json exists but could not be read: ${existing.error}`));
  console.log('  Nothing was changed. Fix the JSON (for example, resolve git conflict markers)');
  console.log('  or restore the file from version control, then run the command again.\n');
  process.exitCode = 1;
}

export function checkExistingInstallation(projectRoot) {
  const statePath = join(projectRoot, '.reversa', 'state.json');

  if (!existsSync(statePath)) {
    return { installed: false };
  }

  try {
    const state = readJsonSafe(statePath);
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('expected a JSON object');
    return { installed: true, version: state.version ?? '?', state };
  } catch (err) {
    // Ilegível não é "não instalado": tratar assim levava o install a instalar do
    // zero por cima do projeto e o update/uninstall a dizer que não havia instalação.
    return { installed: false, invalid: true, error: err.message };
  }
}

export function checkFileConflict(filePath) {
  return existsSync(filePath);
}
