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

export function loadManifest(projectRoot) {
  const manifestPath = join(projectRoot, '.reversa', '_config', 'files-manifest.json');
  if (!existsSync(manifestPath)) return {};
  try {
    // Chaves gravadas com `\` por versões antigas no Windows são normalizadas
    const raw = readJsonSafe(manifestPath);
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [toPosix(k), v]));
  } catch {
    return {};
  }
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
