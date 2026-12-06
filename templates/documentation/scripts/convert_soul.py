#!/usr/bin/env python3
"""
convert_soul.py: converte <output_folder>/soul.md em soul.json estruturado.

Esqueleto da Onda 1. Extração rica (entidades, decisões, sinônimos) na TASK-10.

Uso:
    python convert_soul.py --src <output_folder>/soul.md \
                           --out _reversa_docs/assets/data/soul.json
"""

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass


def split_sections(text: str):
    sections = {}
    current = None
    buffer = []
    for line in text.splitlines():
        heading = re.match(r"^##\s+(.+)$", line)
        if heading:
            if current:
                sections[current] = "\n".join(buffer).strip()
            current = heading.group(1).strip()
            buffer = []
        else:
            buffer.append(line)
    if current:
        sections[current] = "\n".join(buffer).strip()
    return sections


CONCEPT_RE = re.compile(r"^\s*(?:[-*+]\s+)?\*\*(.+?)\*\*\s*(?::|\s[-\u2013\u2014]\s)\s*(.+?)\s*$")


def extract_concepts(text: str) -> list:
    """Linhas `**Termo**: definição` ou `- **Termo** - definição` viram {term, definition}."""
    concepts, seen = [], set()
    for line in text.splitlines():
        m = CONCEPT_RE.match(line)
        if not m:
            continue
        term = m.group(1).strip().rstrip(":")
        key = term.lower()
        if term and key not in seen:
            seen.add(key)
            concepts.append({"term": term, "definition": m.group(2).strip()})
    return concepts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src", required=True, help="Caminho para <output_folder>/soul.md")
    parser.add_argument("--out", required=True, help="Caminho de saída do soul.json")
    args = parser.parse_args()

    src = Path(args.src)
    if not src.exists():
        print(f"AVISO: {src} não existe. Pulando geração de soul.json.")
        return

    text = src.read_text(encoding="utf-8-sig")
    sections = split_sections(text)

    out = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sections": sections,
        "concepts": extract_concepts(text),
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK: {len(sections)} seções em {out_path}")


if __name__ == "__main__":
    main()
