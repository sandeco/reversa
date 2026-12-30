import { createHash } from 'crypto';
import { readFileSync, existsSync, writeFileSync, mkdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { readJsonSafe } from '../utils/json-safe.js';
import { toPosix } from '../utils/paths.js';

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
    if (hash) manifest[toPosix(relPath)] = hash;
  }
  return manifest;
}

export function saveManifest(projectRoot, manifest) {
  const manifestPath = join(projectRoot, '.reversa', '_config', 'files-manifest.json');
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

// Ausente = {} (nada é considerado rastreado). Ilegível = erro: tratar como vazio
// faria o Reversa sobrescrever ou apagar arquivos personalizados.
export function loadManifest(projectRoot) {
  const manifestPath = join(projectRoot, '.reversa', '_config', 'files-manifest.json');
  if (!existsSync(manifestPath)) return {};
  const raw = readJsonSafe(manifestPath);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a JSON object');
  // Chaves gravadas com `\` por versões antigas no Windows são normalizadas
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [toPosix(k), v]));
}

// Returns 'intact' | 'modified' | 'missing'
export function fileStatus(projectRoot, relPath, originalHash) {
  const absPath = join(projectRoot, relPath);
  if (!existsSync(absPath)) return 'missing';
  // Pasta no lugar do arquivo: hash nulo, conta como modificado pelo usuário
  return hashFile(absPath) === originalHash ? 'intact' : 'modified';
}

// Separa os arquivos do manifest por estado (usado por update e reinstalação)
export function classifyFiles(projectRoot, manifest) {
  const out = { modified: [], intact: [], missing: [] };
  for (const [relPath, hash] of Object.entries(manifest)) {
    out[fileStatus(projectRoot, relPath, hash)].push(relPath);
  }
  return {
    ...out,
    modifiedSet: new Set(out.modified),
    intactSet: new Set(out.intact),
    trackedSet: new Set(Object.keys(manifest)),
  };
}

// Kept for compatibility
export function hasFileBeenModified(filePath, originalHash) {
  const current = hashFile(filePath);
  if (!current) return false;
  return current !== originalHash;
}
