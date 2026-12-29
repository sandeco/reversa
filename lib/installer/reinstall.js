// Reinstalação (`reversa install` sobre uma instalação existente): conteúdo
// atualizado de config.toml, state.json e _config/manifest.yaml a partir das
// novas respostas, sem perder o que o projeto já decidiu.

// ---------------------------------------------------------------------------
// config.toml: o instalador controla apenas algumas chaves. O resto do arquivo
// pertence ao projeto — em especial a seção [specs], preenchida pelo Reversa
// depois que o usuário escolhe a organização das specs, e o doc_level de
// [analysis]. Numa reinstalação só o valor de cada chave gerenciada é trocado
// no lugar; comentários, outras chaves e seções ficam intactos.
// ---------------------------------------------------------------------------

function installerConfigEntries(answers, version) {
  return [
    ['project', 'name', answers.project_name],
    ['project', 'version', version],
    ['user', 'name', answers.user_name],
    ['user', 'chat_language', answers.chat_language],
    ['user', 'doc_language', answers.doc_language],
    ['output', 'folder', answers.output_folder],
    ['agents', 'installed', answers.agents],
    ['engines', 'installed', answers.engines],
    ['analysis', 'answer_mode', answers.answer_mode],
  ];
}

// String básica TOML. Os escapes de JSON.stringify (\" \\ \n \t \uXXXX...)
// valem também em TOML, que além deles exige escapar o DEL (U+007F).
function tomlBasicString(value) {
  return JSON.stringify(String(value)).replace(/\x7f/g, '\\u007f');
}

function tomlValue(value) {
  if (!Array.isArray(value)) return tomlBasicString(value);
  if (value.length === 0) return '[]';
  return `[\n${value.map(v => `  ${tomlBasicString(v)}`).join(',\n')}\n]`;
}

// Aplica as respostas do install sobre o texto de um config.toml existente.
// Resposta indefinida mantém o valor gravado.
export function renderConfigToml(baseText, answers, version) {
  let text = baseText;
  for (const [section, key, value] of installerConfigEntries(answers, version)) {
    if (value === undefined) continue;
    text = setTomlValue(text, section, key, tomlValue(value));
  }
  return text;
}

// Substitui o valor de `key` em `[section]` preservando todo o resto do texto.
// Chave ausente é acrescentada ao fim da seção; seção ausente, ao fim do arquivo.
export function setTomlValue(text, section, key, rendered) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const value = rendered.replace(/\r?\n/g, eol);
  const { headers, entries } = tomlScan(text);

  // Inline tables are closed in TOML. Appending [section] would redeclare one.
  if (entries.some(e => e.section === '' && e.key === section && text[e.valueStart] === '{')) {
    console.warn(`  config.toml uses an inline table for ${section}. Update ${section}.${key} manually.`);
    return text;
  }

  const hit = entries.find(e => e.section === section && e.key === key);
  if (hit) return text.slice(0, hit.valueStart) + value + text.slice(hit.valueEnd);

  const last = entries.filter(e => e.section === section).at(-1);
  const header = headers.find(h => h.section === section);
  const target = last?.dotted ? section + '.' + key : key;
  const line = target + ' = ' + value;
  if (last || header) {
    const at = last ? tomlLineEnd(text, last.valueEnd) : header.end;
    return text.slice(0, at) + eol + line + text.slice(at);
  }
  const sep = text === '' || text.endsWith('\n') ? '' : eol;
  return `${text}${sep}${eol}[${section}]${eol}${line}${eol}`;
}

// Índice do terminador (\n ou \r\n) da linha que contém `pos`.
function tomlLineEnd(text, pos) {
  const k = text.indexOf('\n', pos);
  if (k === -1) return text.length;
  return k > 0 && text[k - 1] === '\r' ? k - 1 : k;
}

// Os nomes gerenciados pelo instalador são identificadores ASCII simples.
// Não interprete um ponto dentro de uma chave entre aspas como separador.
function simpleKey(raw) {
  return /^(["']?)([\w-]+)\1$/.exec(raw)?.[2] ?? null;
}

// Cabeçalhos de seção e pares chave/valor do documento, com o intervalo de
// cada valor, sem se perder dentro de valores multilinha (arrays, strings).
function tomlScan(text) {
  const headers = [];
  const entries = [];
  let section = '';
  let i = 0;
  while (i < text.length) {
    let j = i;
    while (text[j] === ' ' || text[j] === '\t') j++;
    const end = tomlLineEnd(text, j);
    if (text[j] === '[') {
      const m = /^\[\[?\s*(.*?)\s*\]\]?/.exec(text.slice(j, end));
      section = m ? simpleKey(m[1]) : '';
      headers.push({ section, end });
    } else if (j < end && text[j] !== '#') {
      const eq = tomlKeyEnd(text, j, end);
      if (eq !== -1) {
        let v = eq + 1;
        while (text[v] === ' ' || text[v] === '\t') v++;
        const valueEnd = tomlValueEnd(text, v);
        const raw = text.slice(j, eq).trim();
        const parts = raw.split(/\s*\.\s*/);
        const dotted = section === '' && parts.length > 1 && simpleKey(parts[0]) !== null;
        entries.push({
          section: dotted ? simpleKey(parts[0]) : section,
          key: simpleKey(dotted ? parts.slice(1).join('.') : raw),
          dotted, valueStart: v, valueEnd,
        });
        j = valueEnd;
      }
    }
    const next = text.indexOf('\n', j);
    i = next === -1 ? text.length : next + 1;
  }
  return { headers, entries };
}

// Posição do `=` que separa chave e valor (ignorando chaves entre aspas).
function tomlKeyEnd(text, start, end) {
  for (let k = start; k < end; k++) {
    if (text[k] === '"' || text[k] === "'") {
      const close = text.indexOf(text[k], k + 1);
      if (close === -1 || close >= end) return -1;
      k = close;
    } else if (text[k] === '=') {
      return k;
    }
  }
  return -1;
}

// Fim (exclusivo) do valor que começa em `i`: strings básicas e literais
// (inclusive multilinha), arrays e inline tables aninhados (com comentários e
// quebras de linha) e valores simples, que vão até o comentário ou o fim da linha.
function tomlValueEnd(text, i) {
  const n = text.length;
  const multi = text.startsWith('"""', i) ? '"""' : text.startsWith("'''", i) ? "'''" : null;
  if (multi) {
    let j = i + 3;
    while (j < n && !text.startsWith(multi, j)) j += multi === '"""' && text[j] === '\\' ? 2 : 1;
    j = Math.min(j + 3, n);
    for (let extra = 0; extra < 2 && text[j] === multi[0]; extra++) j++;
    return j;
  }
  const quote = text[i];
  if (quote === '"' || quote === "'") {
    let j = i + 1;
    while (j < n && text[j] !== quote && text[j] !== '\n') j += quote === '"' && text[j] === '\\' ? 2 : 1;
    return text[j] === quote ? j + 1 : j;
  }
  if (quote === '[' || quote === '{') {
    let depth = 0;
    let j = i;
    while (j < n) {
      const c = text[j];
      if (c === '"' || c === "'") { j = tomlValueEnd(text, j); continue; }
      if (c === '#') { while (j < n && text[j] !== '\n') j++; continue; }
      if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
      j++;
      if (depth === 0) return j;
    }
    return n;
  }
  let j = i;
  while (j < n && text[j] !== '\n' && text[j] !== '#') j++;
  while (j > i && /\s/.test(text[j - 1])) j--;
  return j;
}

// ---------------------------------------------------------------------------
// state.json e _config/manifest.yaml
// ---------------------------------------------------------------------------

// Campos do state.json que o install pergunta (forward_folder não é perguntado:
// o install o herda do próprio state.json) e que a reinstalação atualiza. Todo
// o resto (phase, completed, checkpoints, doc_level, created_files...) é
// estado do projeto e é mantido.
const STATE_FIELDS_FROM_ANSWERS = [
  ['project', 'project_name'],
  ['user_name', 'user_name'],
  ['chat_language', 'chat_language'],
  ['doc_language', 'doc_language'],
  ['answer_mode', 'answer_mode'],
  ['output_folder', 'output_folder'],
  ['forward_folder', 'forward_folder'],
  ['engines', 'engines'],
  ['agents', 'agents'],
];

export function reinstallState(state, answers, version) {
  const next = { ...state, version };
  for (const [field, answer] of STATE_FIELDS_FROM_ANSWERS) {
    // JSON.stringify descarta undefined: atribuí-lo apagaria o valor gravado
    if (answers[answer] !== undefined) next[field] = answers[answer];
  }
  return next;
}

export function renderInstallManifest(answers, version, installDate, lastUpdated) {
  const list = (items) => (items ?? []).map(item => `  - ${item}`).join('\n');
  return `installation:\n  version: ${version}\n  installDate: ${installDate}\n  lastUpdated: ${lastUpdated}\n\nengines:\n${list(answers.engines)}\n\nagents:\n${list(answers.agents)}\n`;
}
