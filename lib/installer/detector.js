import { existsSync } from 'fs';
import { join } from 'path';
import { execFileSync } from 'child_process';

export const ENGINES = [
  {
    id: 'claude-code',
    usesSlashCommands: true,
    name: 'Claude Code',
    star: true,
    entryFile: 'CLAUDE.md',
    entryTemplate: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'codex',
    usesSlashCommands: false,
    name: 'Codex',
    star: true,
    entryFile: 'AGENTS.md',
    entryTemplate: 'AGENTS.md',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'cursor',
    usesSlashCommands: true,
    name: 'Cursor',
    star: true,
    entryFile: '.cursorrules',
    entryTemplate: 'cursorrules',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'gemini-cli',
    usesSlashCommands: true,
    name: 'Gemini CLI',
    star: false,
    entryFile: 'GEMINI.md',
    entryTemplate: 'GEMINI.md',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'windsurf',
    usesSlashCommands: true,
    name: 'Windsurf',
    star: false,
    entryFile: '.windsurfrules',
    entryTemplate: 'windsurf',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'antigravity',
    usesSlashCommands: true,
    name: 'Antigravity',
    star: false,
    entryFile: 'AGENTS.md',
    entryTemplate: 'AGENTS.md',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'kiro',
    usesSlashCommands: true,
    name: 'Kiro',
    star: false,
    entryFile: null,
    entryTemplate: null,
    skillsDir: '.kiro/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'opencode',
    usesSlashCommands: false,
    name: 'Opencode',
    star: false,
    entryFile: 'AGENTS.md',
    entryTemplate: 'AGENTS.md',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'hermes',
    usesSlashCommands: false,
    name: 'Hermes',
    star: false,
    entryFile: 'AGENTS.md',
    entryTemplate: 'AGENTS.md',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'cline',
    usesSlashCommands: true,
    name: 'Cline',
    star: false,
    entryFile: '.clinerules',
    entryTemplate: 'clinerules',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'roo-code',
    usesSlashCommands: true,
    name: 'Roo Code',
    star: false,
    entryFile: '.roorules',
    entryTemplate: 'roorules',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'github-copilot',
    usesSlashCommands: true,
    name: 'GitHub Copilot',
    star: false,
    entryFile: '.github/copilot-instructions.md',
    entryTemplate: 'copilot-instructions',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'aider',
    usesSlashCommands: false,
    name: 'Aider',
    star: false,
    entryFile: 'CONVENTIONS.md',
    entryTemplate: 'CONVENTIONS.md',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
  {
    id: 'amazon-q',
    usesSlashCommands: true,
    name: 'Amazon Q Developer',
    star: false,
    entryFile: '.amazonq/rules/reversa.md',
    entryTemplate: 'amazonq',
    skillsDir: '.agents/skills',
    universalSkillsDir: '.agents/skills',
  },
];

function commandExists(cmd) {
  if (!/^[a-zA-Z0-9_-]+$/.test(cmd)) return false;
  try {
    const finder = process.platform === 'win32' ? 'where' : 'which';
    execFileSync(finder, [cmd], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

export function detectEngines(projectRoot) {
  const detectors = {
    'claude-code': (r) => existsSync(join(r, '.claude')) || commandExists('claude'),
    'codex':       (r) => existsSync(join(r, 'AGENTS.md')) || commandExists('codex'),
    'cursor':      (r) => existsSync(join(r, '.cursor')) || existsSync(join(r, '.cursorrules')),
    'gemini-cli':  (r) => existsSync(join(r, 'GEMINI.md')) || commandExists('gemini'),
    'windsurf':    (r) => existsSync(join(r, '.windsurf')) || existsSync(join(r, '.windsurfrules')),
    'antigravity':    (r) => existsSync(join(r, '.antigravity')) || commandExists('agy'),
    'kiro':           (r) => existsSync(join(r, '.kiro')) || commandExists('kiro'),
    'opencode':       (r) => existsSync(join(r, '.opencode')) || commandExists('opencode'),
    'hermes':         (r) => existsSync(join(r, '.hermes')) || commandExists('hermes'),
    'cline':          (r) => existsSync(join(r, '.clinerules')) || existsSync(join(r, '.cline')),
    'roo-code':       (r) => existsSync(join(r, '.roorules')) || existsSync(join(r, '.roo')),
    'github-copilot': (r) => existsSync(join(r, '.github', 'copilot-instructions.md')),
    'aider':          (r) => existsSync(join(r, '.aider.conf.yml')) || commandExists('aider'),
    'amazon-q':       (r) => existsSync(join(r, '.amazonq')) || commandExists('q'),
  };

  return ENGINES.map(engine => ({
    ...engine,
    detected: detectors[engine.id]?.(projectRoot) ?? false,
  }));
}
