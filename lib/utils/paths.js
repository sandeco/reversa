import { existsSync, realpathSync } from 'fs';
import { resolve, relative, isAbsolute, dirname } from 'path';

// Caminhos relativos ao projeto são guardados sempre com `/`, em qualquer SO,
// para que manifest e created_files gerados no Windows funcionem em macOS/Linux
// e vice-versa.
export function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

// Nome de pasta configurável pelo usuário (output_folder, forward_folder):
// relativo, não vazio, sem `.`/`..` como segmento e sem letra de drive.
export function isSafeFolderName(name) {
  if (typeof name !== 'string') return false;
  const n = toPosix(name).trim().replace(/\/+$/, '');
  if (!n || isAbsolute(n) || n.startsWith('/') || /^[A-Za-z]:/.test(n)) return false;
  return n.split('/').every(seg => seg !== '' && seg !== '.' && seg !== '..');
}

// Resolve o caminho físico do ancestral existente mais próximo e reanexa o
// resto, para que links simbólicos e junctions não escapem da contenção.
function physical(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    rest.unshift(cur.slice(parent.length).replace(/^[\\/]/, ''));
    cur = parent;
  }
  let real = cur;
  try { real = realpathSync.native(cur); } catch { /* mantém o lexical */ }
  return rest.length ? resolve(real, ...rest) : real;
}

// true quando `target` (absoluto ou relativo à raiz) fica estritamente dentro
// de `projectRoot`, inclusive depois de resolver links. A própria raiz não conta.
export function isInsideProject(projectRoot, target) {
  const root = physical(projectRoot);
  const abs = physical(isAbsolute(target) ? target : resolve(projectRoot, target));
  const rel = relative(root, abs);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}
