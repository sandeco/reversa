#!/usr/bin/env python3
"""
extract_deps.py — Produz deps.json para o Time Reversa Docs.

Extrai dependências por imports estáticos simples entre os módulos listados em
modules.json e detecta ciclos. Cobertura:
- Python: `import x` e `from x import y` (absolutos e relativos), via ast.
- JS/TS: `import ... from '...'`, `export ... from '...'`, `import('...')` e
  `require('...')`, resolvendo só especificadores relativos (`./`, `../`).
- Go e Java: ficam sem arestas (apenas nodes).

Schema de saída: o JSON que este script grava (nodes, edges, cycles) é a referência
que o Mapper segue quando roda sem Python.

Uso:
    python extract_deps.py --modules _reversa_docs/assets/data/modules.json \
                           --out _reversa_docs/assets/data/deps.json
"""

import argparse
import ast
import json
import posixpath
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

JS_IMPORT_RE = re.compile(
    r"""(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\n]+)['"]""")
JS_EXTS = ["", ".ts", ".tsx", ".js", ".mjs", ".cjs",
           "/index.ts", "/index.tsx", "/index.js", "/index.mjs", "/index.cjs"]
MAX_CYCLES = 100


SOURCE_ROOTS = {"src", "lib", "app", "source", "python"}


def suffix_index(ids):
    # "src/pkg/a.py" fica acessível por "src/pkg/a.py" e "pkg/a.py" (só pastas-fonte
    # conhecidas são descartadas). Caminho ambíguo entre dois arquivos é ignorado,
    # para não inventar aresta (ex.: `import json` com um fixtures/json.py no projeto).
    idx, ambiguous = {}, set()
    for i in ids:
        parts = i.split("/")
        keys = {i}
        if len(parts) > 1 and parts[0] in SOURCE_ROOTS:
            keys.add("/".join(parts[1:]))
        for key in keys:
            if key in idx and idx[key] != i:
                ambiguous.add(key)
            idx.setdefault(key, i)
    for key in ambiguous:
        del idx[key]
    return idx


def python_targets(mod_id, text, ids):
    try:
        tree = ast.parse(text)
    except (SyntaxError, ValueError):
        return []
    pkg = posixpath.dirname(mod_id)
    names = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names += [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ""
            if node.level:
                parts = pkg.split("/") if pkg else []
                parts = parts[:len(parts) - (node.level - 1)] if node.level > 1 else parts
                prefix = ".".join(parts)
                base = ".".join(p for p in (prefix, base) if p)
            names.append(base)
            names += [f"{base}.{a.name}" if base else a.name for a in node.names]
    found = []
    for name in names:
        rel = name.replace(".", "/")
        for cand in (f"{rel}.py", f"{rel}/__init__.py"):
            hit = ids.get(cand)
            if hit and hit != mod_id:
                found.append(hit)
                break
    return found


def js_targets(mod_id, text, ids):
    found = []
    for spec in JS_IMPORT_RE.findall(text):
        if not spec.startswith("."):
            continue
        base = posixpath.normpath(posixpath.join(posixpath.dirname(mod_id), spec))
        stem = re.sub(r"\.(js|mjs|cjs|jsx)$", "", base)  # import './a.js' pode apontar para a.ts
        for cand in [base + e for e in JS_EXTS] + [stem + e for e in JS_EXTS]:
            if cand in ids and cand != mod_id:
                found.append(cand)
                break
    return found


def find_cycles(adj):
    cycles, seen = [], set()
    state = {}  # 1 = na pilha, 2 = concluído
    for start in adj:
        if start in state:
            continue
        stack, path = [(start, iter(adj[start]))], [start]
        state[start] = 1
        while stack and len(cycles) < MAX_CYCLES:
            node, it = stack[-1]
            nxt = next(it, None)
            if nxt is None:
                stack.pop()
                path.pop()
                state[node] = 2
            elif state.get(nxt) == 1:
                cyc = path[path.index(nxt):]
                key = frozenset(cyc)
                if key not in seen:
                    seen.add(key)
                    cycles.append(cyc + [nxt])
            elif nxt not in state:
                state[nxt] = 1
                stack.append((nxt, iter(adj.get(nxt, ()))))
                path.append(nxt)
    return cycles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modules", required=True,
                        help="Caminho para modules.json gerado por extract_modules.py")
    parser.add_argument("--out", required=True, help="Caminho de saída do deps.json")
    args = parser.parse_args()

    try:
        modules_data = json.loads(Path(args.modules).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"[ERRO] Não foi possível ler {args.modules}: {exc}", file=sys.stderr)
        sys.exit(1)
    modules = modules_data.get("modules", [])
    root = Path(modules_data.get("rootPath", "."))
    ids = {m["id"] for m in modules}
    nodes = [{"id": m["id"]} for m in modules]

    py_idx = suffix_index({i for i in ids if i.endswith(".py")})
    weights = Counter()
    for m in modules:
        lang = m.get("language")
        if lang not in ("python", "js", "ts"):
            continue
        try:
            text = (root / m["id"]).read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        targets = python_targets(m["id"], text, py_idx) if lang == "python" else js_targets(m["id"], text, ids)
        for t in targets:
            weights[(m["id"], t)] += 1

    edges = [{"source": s, "target": t, "weight": w, "type": "import"}
             for (s, t), w in sorted(weights.items())]
    adj = {}
    for s, t in weights:
        adj.setdefault(s, []).append(t)
    cycles = find_cycles(adj)

    out = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "nodes": nodes,
        "edges": edges,
        "cycles": cycles,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK: {len(nodes)} nodes, {len(edges)} edges, {len(cycles)} ciclos em {out_path}")


if __name__ == "__main__":
    main()
