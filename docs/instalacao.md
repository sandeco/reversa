# Installation

## Requirements

- **Node.js 18+** installed on your machine

If you don't have Node.js, install it at [nodejs.org](https://nodejs.org) and come back here.

---

## One command, that's all

In the root of the legacy project you want to analyze:

```bash
npx reversa install
```

The installer does all of this for you:

1. Detects the AI engines present in the environment (Claude Code, Codex, Cursor, Gemini CLI, Windsurf)
2. Installs all the agents bundled with the package, from all 11 Teams, including the translators (there is no team or agent selection)
3. Collects project name, language, and preferences
4. Copies agents to `.agents/skills/` and `.claude/skills/` (for Claude Code)
5. Creates the engine entry file (`CLAUDE.md`, `AGENTS.md`, etc.)
6. Creates the `.reversa/` structure with state, configuration, and plan
7. Generates the SHA-256 manifest for safe future updates

It's like `npm install`, but for your reverse engineering agent team.

---

## What gets created in the project

```
legacy-project/
├── .reversa/               ← analysis state, config, and context
├── .agents/skills/         ← universal agents (all engines)
├── .claude/skills/         ← mirror for Claude Code
├── CLAUDE.md               ← entry point for Claude Code (if detected)
├── AGENTS.md               ← entry point for Codex (if detected)
└── _reversa_sdd/           ← where specs will be generated (empty initially)
```

!!! note "Files that can change"
    The installer can update entry files and `.gitignore`. Reinstalling can replace skills and configuration files. Review the changes before committing.

---

## Backup before starting

!!! warning "Strong recommendation: make a backup"
    Before installing Reversa or starting the analysis, take the following precautions.

    1. Make sure all files are committed in Git
    2. Have the repository on GitHub, GitLab, or Bitbucket
    3. Make a local copy of the folder as extra safety: `cp -r my-project my-project-backup`

    Check your backup before restoring files.

---

## Adding another engine later

If you want to add support for another engine later (for example, you installed only for Claude Code and now want Codex too):

```bash
npx reversa add-engine
```

The installer detects what already exists and adds only what's missing.
