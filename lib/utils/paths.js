import { existsSync, readlinkSync, realpathSync } from 'fs';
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

// Forma única de uma pasta digitada pelo usuário: `./specs/` e `specs` são a mesma
export function normalizeFolderName(name) {
  return toPosix(name).trim().replace(/^(\.\/+)+/, '').replace(/\/+$/, '');
}

// Resolve o caminho físico do ancestral existente mais próximo e reanexa o
// resto, para que links simbólicos e junctions não escapem da contenção.
// Link quebrado também é seguido: gravar nele criaria o arquivo no destino.
function physical(p, depth = 0) {
  if (depth > 40) throw new Error(`too many links: ${p}`);
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    let link = null;
    try { link = readlinkSync(cur); } catch { /* não é link */ }
    if (link !== null) return physical(resolve(physical(parent, depth + 1), link, ...rest), depth + 1);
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
  let root, abs;
  try {
    root = physical(projectRoot);
    abs = physical(isAbsolute(target) ? target : resolve(projectRoot, target));
  } catch { return false; }
  const rel = relative(root, abs);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}
