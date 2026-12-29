import { readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync, statSync, lstatSync, unlinkSync } from 'fs';
import { join, resolve, isAbsolute, relative, dirname, sep } from 'path';
import { execFileSync } from 'child_process';
import { tmpdir } from 'os';
import { readJsonSafe } from '../utils/json-safe.js';

const MMDC_TIMEOUT_MS = 60_000;

export default async function exportDiagrams(args) {
  const { default: chalk } = await import('chalk');
  const { default: ora } = await import('ora');

  const { format, customOutput } = parseExportArgs(args);

  if (!['svg', 'png'].includes(format)) {
    console.error(chalk.red(`\n  Invalid format: "${format}". Use --format=svg or --format=png\n`));
    process.exit(1);
  }

  const mmdc = findMmdc();
  if (!mmdc) {
    console.log(chalk.yellow('\n  @mermaid-js/mermaid-cli not found.'));
    console.log('  Install with: ' + chalk.bold('npm install -g @mermaid-js/mermaid-cli'));
    console.log('  Then run: ' + chalk.bold('npx reversa export-diagrams\n'));
    process.exit(1);
  }

  const statePath = join(process.cwd(), '.reversa', 'state.json');
  if (!existsSync(statePath)) {
    console.log(chalk.yellow('\n  Reversa is not installed in this directory.'));
    console.log('  Run ' + chalk.bold('npx reversa install') + ' to install.\n');
    return;
  }

  const state = readJsonSafe(statePath);
  const outputFolder = state.output_folder || '_reversa_sdd';
  let sddPath, diagramsDir;
  try {
    sddPath = resolveOutputDir(outputFolder);
    if (!existsSync(sddPath)) {
      console.log(chalk.yellow(`\n  Output folder not found: ${outputFolder}`));
      console.log('  Run the agents first to generate the artifacts.\n');
      return;
    }
    diagramsDir = resolveOutputDir(customOutput || join(sddPath, 'diagrams'));
    mkdirSync(diagramsDir, { recursive: true });
  } catch (err) {
    console.error(chalk.red(`\n  ${err.message}\n`));
    process.exit(1);
  }


  const spinner = ora(`Looking for diagrams in ${outputFolder}...`).start();
  const mdFiles = findMdFiles(sddPath);
  const blocks = [];

  for (const file of mdFiles) {
    let content;
    try {
      content = readFileSync(file, 'utf8');
    } catch (err) {
      console.warn(`Skipping ${file}: ${err.message}`);
      continue;
    }
    const found = extractMermaidBlocks(content);
    if (found.length > 0) {
      const rel = file.replace(sddPath, '').replace(/\\/g, '/').replace(/^\//, '');
      found.forEach((diagram, i) => blocks.push({ diagram, source: rel, index: i }));
    }
  }

  if (blocks.length === 0) {
    spinner.warn('No Mermaid diagrams found. Run the agents first.');
    console.log();
    return;
  }

  spinner.succeed(`${blocks.length} diagram(s) found.`);
  console.log();

  let success = 0;
  let failed = 0;

  for (const { diagram, source, index } of blocks) {
    const baseName = source
      .replace(/\.md$/, '')
      .replace(/\//g, '-')
      .replace(/[^a-zA-Z0-9-_]/g, '_');
    const countForSource = blocks.filter(b => b.source === source).length;
    const suffix = countForSource > 1 ? `-${index + 1}` : '';
    const outName = `${baseName}${suffix}.${format}`;
    const outPath = join(diagramsDir, outName);
    const tmpFile = join(tmpdir(), `reversa-${Date.now()}-${index}.mmd`);
    const spin = ora(`  Exporting ${outName}...`).start();

    try {
      writeFileSync(tmpFile, diagram, 'utf8');
      resolveOutputDir(outPath);
      runMmdc(mmdc, ['-i', tmpFile, '-o', outPath]);
      spin.succeed(chalk.hex('#ffa203')(`  ✓ ${outName}`));
      success++;
    } catch (err) {
      const detail = err.stderr?.toString().split('\n')[0] || err.message;
      spin.fail(chalk.red(`  ✗ ${outName}: ${detail}`));
      failed++;
    } finally {
      try { unlinkSync(tmpFile); } catch {}
    }
  }

  console.log();
  console.log(chalk.bold('  Export complete:'));
  console.log(`  ${chalk.hex('#ffa203')(success + ' exported')}${failed > 0 ? '  ' + chalk.red(failed + ' error(s)') : ''}`);
  console.log(`  Folder: ${chalk.cyan(diagramsDir)}\n`);
}

// --format=<svg|png> (padrão svg) e --output=<pasta>. O valor é tudo o que vem
// depois do primeiro "=", então --output=dir=1 aponta para a pasta "dir=1".
export function parseExportArgs(args) {
  const value = (flag) => args.find(a => a.startsWith(flag))?.slice(flag.length);
  return {
    format: value('--format=') || 'svg',
    customOutput: value('--output='),
  };
}

export function resolveOutputDir(customOutput, cwd = process.cwd()) {
  if (/[\n\r\0]/.test(customOutput)) {
    throw new Error('Invalid --output: contains control characters');
  }

  const target = isAbsolute(customOutput)
    ? resolve(customOutput)
    : resolve(cwd, customOutput);

  const rel = relative(cwd, target);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    throw new Error(`Invalid --output: path must stay inside the project (${target})`);
  }

  // Check existing ancestors too, including dangling links before mkdir.
  let current = process.cwd();
  for (const segment of rel.split(sep)) {
    current = join(current, segment);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) break;
    if (stat.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${current}`);
  }
  return target;
}

function runMmdc(mmdc, extraArgs) {
  let command = mmdc.command;
  let args = [...mmdc.prefixArgs, ...extraArgs];
  if (mmdc.shell) {
    // Com shell, o Node junta os argumentos sem escapá-los. Monta-se a linha do
    // cmd.exe com cada argumento entre aspas (protege espaços e & | < > ^);
    // % e " não têm escape seguro nessa linha, então são recusados.
    const unsafe = [command, ...args].find(a => /["%\r\n]/.test(a));
    if (unsafe !== undefined) {
      throw new Error(`cannot pass ${unsafe} safely to ${mmdc.command}; install @mermaid-js/mermaid-cli in the project`);
    }
    command = [command, ...args].map(a => `"${a}"`).join(' ');
    args = [];
  }
  execFileSync(command, args, {
    stdio: 'pipe',
    shell: mmdc.shell,
    timeout: MMDC_TIMEOUT_MS,
    cwd: process.cwd(),
    windowsHide: true,
  });
}

// No Windows, o npm instala o mmdc como um shim .cmd, que só roda pelo cmd.exe.
// Em vez do shim, roda-se com o próprio Node o JS do mermaid-cli que ele chama:
// sem shell, cada caminho chega inteiro ao mmdc, com espaço, & ou ^.
function fromWindowsShim(shimPath) {
  const js = resolveShimTarget(shimPath);
  if (js) return { command: process.execPath, prefixArgs: [js], shell: false };
  return { command: shimPath, prefixArgs: [], shell: true };
}

function resolveShimTarget(shimPath) {
  const dir = dirname(shimPath);
  const npmGlobal = join(dir, 'node_modules', '@mermaid-js', 'mermaid-cli', 'src', 'cli.js');
  if (existsSync(npmGlobal)) return npmGlobal;
  try {
    // Shims do cmd-shim (npm, pnpm, yarn): "%dp0%\<caminho do JS>" ou "%~dp0\<...>"
    const match = /"%~?dp0%?\\([^"%]+\.[cm]?js)"/i.exec(readFileSync(shimPath, 'utf8'));
    const target = match && join(dir, ...match[1].split('\\'));
    if (target && existsSync(target)) return target;
  } catch {}
  return null;
}

function findMmdc() {
  const localJs = join(process.cwd(), 'node_modules', '@mermaid-js', 'mermaid-cli', 'src', 'cli.js');
  if (existsSync(localJs)) {
    return { command: process.execPath, prefixArgs: [localJs], shell: false };
  }

  const localBin = join(process.cwd(), 'node_modules', '.bin', 'mmdc');
  if (process.platform === 'win32') {
    const localCmd = localBin + '.cmd';
    if (existsSync(localCmd)) {
      return fromWindowsShim(localCmd);
    }
  }
  if (existsSync(localBin)) {
    return { command: localBin, prefixArgs: [], shell: false };
  }

  try {
    const finder = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(finder, ['mmdc'], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim().split(/\r?\n/)[0];
    if (out && existsSync(out)) {
      if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(out)) return fromWindowsShim(out);
      return { command: out, prefixArgs: [], shell: false };
    }
  } catch {}

  return null;
}

function findMdFiles(dir) {
  const results = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    console.warn(`Skipping ${dir}: ${err.message}`);
    return results;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...findMdFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.md')) results.push(full);
  }
  return results;
}

export function extractMermaidBlocks(content) {
  const regex = /```mermaid\r?\n([\s\S]*?)```/g;
  const blocks = [];
  let match;
  while ((match = regex.exec(content)) !== null) {
    blocks.push(match[1].trim());
  }
  return blocks;
}
