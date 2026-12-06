#!/usr/bin/env python3
"""
extract_modules.py — Produz modules.json para o Time Reversa Docs.

Esqueleto da Onda 1. Implementação completa na TASK-07.

Schema de saída: o JSON que este script grava (nodes de módulo) é a referência
que o Mapper segue quando roda sem Python.

Uso:
    python extract_modules.py --root . --out _reversa_docs/assets/data/modules.json
"""

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

LANG_BY_EXT = {
    ".py": "python",
    ".js": "js", ".mjs": "js", ".cjs": "js",
    ".ts": "ts", ".tsx": "ts",
    ".go": "go",
    ".java": "java",
}

IGNORED_DIRS = {".git", "node_modules", ".reversa", "_reversa_sdd",
                "dist", "build", "__pycache__", ".venv", "venv", ".tmp-mkdocs-site",
                # Pastas de engine onde o Reversa instala skills (não são código do projeto)
                ".claude", ".agents", ".kiro", ".cursor", ".windsurf", ".antigravity",
                ".opencode", ".hermes", ".cline", ".roo", ".amazonq"}


def is_ignored_dir(name: str) -> bool:
    # _reversa_sdd, _reversa_docs, _reversa_forward etc. (inclusive output_folder customizado com esse prefixo)
    return name in IGNORED_DIRS or name.startswith("_reversa_")


def count_loc(path: Path) -> int:
    try:
        with path.open(encoding="utf-8", errors="ignore") as f:
            return sum(1 for line in f if line.strip())
    except OSError:
        return 0


def walk_modules(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not is_ignored_dir(d)]
        for name in filenames:
            ext = Path(name).suffix.lower()
            if ext not in LANG_BY_EXT:
                continue
            abs_path = Path(dirpath) / name
            rel_path = str(abs_path.relative_to(root)).replace("\\", "/")
            yield {
                "id": rel_path,
                "name": Path(name).stem,
                "folder": str(Path(dirpath).relative_to(root)).replace("\\", "/") or ".",
                "loc": count_loc(abs_path),
                "language": LANG_BY_EXT[ext],
                # complexity e type ficam para a TASK-07 (precisam de AST por linguagem)
            }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=".", help="Raiz do projeto a analisar")
    parser.add_argument("--out", required=True, help="Caminho de saída do modules.json")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    modules = list(walk_modules(root))

    out = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "rootPath": str(root),
        "modules": modules,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK: {len(modules)} módulos em {out_path}")


if __name__ == "__main__":
    main()
