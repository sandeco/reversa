import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { isInsideProject } from './paths.js';

// Arquivo de controle ilegível: avisa, marca exit 1 e devolve true (o comando
// deve parar sem alterar nada).
export function stopIfCorrupt(existing, chalk) {
  if (!existing.corrupt) return false;
  console.error(chalk.red(`  ${existing.corrupt} is corrupted: ${existing.reason}`));
  console.error('  Nothing was changed. Fix the file or restore it from version control and run the command again.\n');
  process.exitCode = 1;
  return true;
}

// Arquivos sem registro que diferem do pacote e por isso não foram atualizados
export function reportKept(writer, chalk) {
  const kept = [...new Set(writer.kept)];
  if (kept.length === 0) return;
  console.log(chalk.yellow(`\n  ${kept.length} existing file(s) differ from the package and have no Reversa record, so they were kept:`));
  kept.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
  console.log('  To get the package version, delete the file and run ' + chalk.bold('npx reversa install') + ' again.');
}

// Destinos de escrita que, por link simbólico ou junction, caem fora do projeto
export function findEscapingPaths(projectRoot, engines, agents) {
  const targets = new Set(['.reversa', '.gitignore']);
  for (const engine of engines) {
    if (engine.entryFile) targets.add(engine.entryFile);
    for (const dir of [engine.skillsDir, engine.universalSkillsDir]) {
      if (!dir) continue;
      targets.add(dir);
      for (const agent of agents) targets.add(`${dir}/${agent}`);
    }
  }
  const escaping = [...targets].filter(rel => !isInsideProject(projectRoot, rel));
  const walk = (rel) => {
    for (const entry of readdirSync(join(projectRoot, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        if (!isInsideProject(projectRoot, child)) escaping.push(child);
      } else if (entry.isDirectory()) walk(child);
    }
  };
  if (!escaping.includes('.reversa') && existsSync(join(projectRoot, '.reversa'))) walk('.reversa');
  return escaping;
}

export function stopIfEscaping(projectRoot, engines, agents, chalk) {
  const escaping = findEscapingPaths(projectRoot, engines, agents);
  if (escaping.length === 0) return false;
  console.error(chalk.red('\n  These paths are links to a location outside the project:'));
  escaping.forEach(p => console.error(chalk.red(`    !  ${p}`)));
  console.error('  Nothing was changed. Replace the links with real folders/files and run the command again.\n');
  process.exitCode = 1;
  return true;
}
