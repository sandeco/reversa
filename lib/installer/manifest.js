import { createHash } from 'crypto';
import { readFileSync, existsSync, writeFileSync, mkdirSync, statSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { readJsonSafe } from '../utils/json-safe.js';

export function hashFile(filePath) {
  if (!existsSync(filePath)) return null;
  if (statSync(filePath).isDirectory()) return null;
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

// Accepts relative paths; stores them as relative keys in the manifest.
// Always use this signature — never pass absolute paths.
export function buildManifest(projectRoot, relPaths) {
  const manifest = {};
  for (const relPath of relPaths) {
    const absPath = join(projectRoot, relPath);
    const hash = hashFile(absPath);
    if (hash) manifest[relPath] = hash;
  }
  return manifest;
}

export function saveManifest(projectRoot, manifest) {
  const manifestPath = join(projectRoot, '.reversa', '_config', 'files-manifest.json');
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

export function loadManifest(projectRoot) {
  const manifestPath = join(projectRoot, '.reversa', '_config', 'files-manifest.json');
  if (!existsSync(manifestPath)) return {};
  try {
    return readJsonSafe(manifestPath);
  } catch {
    return {};
  }
}

// Distingue manifest ausente, inválido e válido (A1). Inválido: existe, mas não é
// um objeto JSON legível; update e reinstalação param em vez de tratá-lo como vazio.
export function readManifest(projectRoot) {
  const manifestPath = join(projectRoot, '.reversa', '_config', 'files-manifest.json');
  if (!existsSync(manifestPath)) return { status: 'absent', manifest: {} };
  try {
    const manifest = readJsonSafe(manifestPath);
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      throw new Error('expected a JSON object');
    }
    return { status: 'valid', manifest };
  } catch (err) {
    return { status: 'invalid', manifest: {}, error: err.message };
  }
}

export function reportInvalidManifest(read, chalk) {
  console.log(chalk.red(`  .reversa/_config/files-manifest.json exists but could not be read: ${read.error}`));
  console.log('  Without it Reversa cannot tell its files from yours, so nothing was changed.');
  console.log('  Fix the file (for example, resolve merge conflict markers) or restore it, then run the command again.\n');
  process.exitCode = 1;
}

// Arquivos nas pastas de skill (agentes x engines) que o manifest não registra:
// skill que já existia antes do Reversa, arquivo acrescentado pelo usuário ou
// registro perdido. Sem prova de que são do Reversa, a pasta não é substituída (A1).
// Retorna Map<pasta, arquivos[]> só com as pastas que têm algum.
export function untrackedSkillFiles(projectRoot, manifest, agents, engines) {
  const tracked = new Set(Object.keys(manifest).map(rel => rel.replace(/\\/g, '/')));
  const dirs = new Set();
  for (const agent of agents) {
    for (const engine of engines) {
      for (const skillsDir of [engine.skillsDir, engine.universalSkillsDir]) {
        if (skillsDir) dirs.add(join(skillsDir, agent).replace(/\\/g, '/'));
      }
    }
  }
  const found = new Map();
  for (const dir of dirs) {
    const files = [];
    const walk = (rel) => {
      let entries;
      try {
        entries = readdirSync(join(projectRoot, rel), { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const child = `${rel}/${entry.name}`;
        // Metadata and Python bytecode do not indicate a user-owned skill.
        // Keep checking cache directories for unrelated user files.
        if (entry.isFile() && (entry.name === '.DS_Store' ||
          (rel.endsWith('/__pycache__') && /\.py[co]$/.test(entry.name)))) continue;
        if (entry.isDirectory()) walk(child);
        else if (!tracked.has(child)) files.push(child);
      }
    };
    walk(dir);
    if (files.length > 0) found.set(dir, files);
  }
  return found;
}

// Returns 'intact' | 'modified' | 'missing'
export function fileStatus(projectRoot, relPath, originalHash) {
  const absPath = join(projectRoot, relPath);
  const current = hashFile(absPath);
  if (!current) return 'missing';
  return current === originalHash ? 'intact' : 'modified';
}

// Kept for compatibility
export function hasFileBeenModified(filePath, originalHash) {
  const current = hashFile(filePath);
  if (!current) return false;
  return current !== originalHash;
}
