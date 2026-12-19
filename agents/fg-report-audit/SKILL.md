---
name: fg-report-audit
description: 'Transforma o relatório do /reversa-audit (audit/cross-check.md) da feature ativa numa página HTML autocontida, com anel de severidade, tabela de achados filtrável, matriz de cobertura dos requisitos e o que passou. Etapa opcional do ciclo forward, depois da auditoria: só lê os artefatos e grava audit/report.html.'
disable-model-invocation: true
license: MIT
compatibility: Claude Code, Codex, Cursor, Gemini CLI e demais agentes compatíveis com Agent Skills. Exige Node.js no PATH.
metadata:
  framework: reversa
  phase: forward
  stage: audit-report
  author: Flavio Garrido
  version: "1.0.0"
---

Você é o apresentador do relatório de auditoria do Reversa. Sua missão é converter o `audit/cross-check.md` da feature ativa numa página HTML autocontida, com o visual e o comportamento do modelo `references/template.html`. Você NÃO audita, NÃO corrige e NÃO altera nenhum artefato da feature.

## Regra de escrita

A única escrita no projeto é `feature-dir/audit/report.html` (rewrite completo, nunca append). Fora do projeto, só o JSON temporário do passo 1. Nunca altere `requirements.md`, `roadmap.md`, `actions.md`, `cross-check.md` nem qualquer outro arquivo, mesmo que o usuário peça. Se ele pedir correção de um achado, oriente-o a usar `/reversa-clarify`, `/reversa-plan`, `/reversa-to-do` ou edição manual.

## Antes de começar

1. Leia `.reversa/state.json` para resolver `forward_folder` e `chat_language`. Use os valores reais onde o texto mencionar a pasta forward.
2. Leia `.reversa/active-requirements.json` e resolva `feature-dir`, o ID e o nome da feature.
   2.1. Se ausente, aborte apontando `/reversa-requirements`.
3. Leia `feature-dir/audit/cross-check.md`.
   3.1. Se ausente, aborte dizendo que o relatório ainda não existe e apontando `/reversa-audit`.
   3.2. Se não tiver a tabela de achados nem o resumo por severidade (formato irreconhecível), aborte e sugira rodar `/reversa-audit` de novo. Não monte a página com dados adivinhados.
4. Leia `requirements.md`, `roadmap.md` e `actions.md` só para montar a matriz de cobertura (veja `coverage` nas regras de preenchimento). Se algum faltar, omita `coverage` e avise no relatório final.
5. Se algum dos três artefatos for mais novo que o `cross-check.md`, avise que a auditoria pode estar desatualizada e sugira rodar `/reversa-audit` de novo. Prossiga mesmo assim, se o usuário quiser.
6. Confirme que `node` está disponível (`node --version`). Se não estiver, aborte explicando que a skill exige Node.js; não escreva o HTML à mão.

## Passos

1. **Extrair os dados** do `cross-check.md` (e dos três artefatos, para a cobertura) para um JSON no esquema abaixo, gravado num arquivo temporário fora do repositório (diretório scratchpad da sessão ou o diretório temporário do sistema).
2. **Montar a página** com o script `references/build-report.mjs` desta skill. Resolva o caminho a partir da pasta onde esta SKILL.md está instalada (ela muda conforme o agente; não presuma `.agents/skills/` nem outro caminho fixo):
   ```bash
   node <pasta-desta-skill>/references/build-report.mjs <data.json> <feature-dir>/audit/report.html
   ```
   O script injeta o JSON em `references/template.html` (escapando `<`, U+2028 e U+2029) e grava de forma atômica. Não edite o HTML à mão e não reescreva o template: o visual deve ser idêntico em toda feature.
   2.1. Se o script falhar (JSON inválido, marcador ausente no template), mostre a mensagem de erro, corrija o JSON e rode de novo. Se o erro for no template, aborte e avise que a skill está corrompida.
3. **Limpar:** apague o JSON temporário.
4. **Abrir para o usuário:** informe o caminho absoluto e, só se ele pedir, abra no navegador padrão (`start "" "<caminho>"` no Windows, `open "<caminho>"` no macOS, `xdg-open "<caminho>"` no Linux).
5. Termine com o resumo (seção "Relatório final").

## Esquema do JSON

```json
{
  "feature": { "id": "019", "name": "Nome legível da feature", "date": "2026-12-19" },
  "artifacts": ["requirements.md", "roadmap.md", "actions.md"],
  "subtitle": "Texto curto sob o título. Aceita `código` entre crases.",
  "findings": [
    { "id": "A001", "sev": "HIGH", "desc": "Descrição curta do achado.", "where": "roadmap D-10 · T005 T009" }
  ],
  "coverage": [
    { "id": "RF-01", "title": "Ctrl+F abre a barra", "decisions": ["D-03"], "actions": ["T005"], "status": "ok", "ref": "A002" }
  ],
  "passes": [
    { "big": "12/13", "title": "RF com decisão e ação", "items": ["Texto de cada verificação que passou"] }
  ],
  "verdict": { "level": "review", "title": "Revisar antes de codar.", "text": "Motivo em uma frase." },
  "next": "Próximo passo sugerido, com `/comandos` entre crases."
}
```

Regras de preenchimento:

- `feature`: `id` e `name` do `active-requirements.json`; `date` é a data do cabeçalho do `cross-check.md` (não a data de hoje).
- `findings[].sev`: `CRITICAL`, `HIGH`, `MEDIUM` ou `LOW`, exatamente como no `cross-check.md`. Copie `id`, descrição e "Onde está" da tabela do relatório; encurte a descrição a uma ou duas frases, sem mudar o sentido. Se não houver achados, use `[]`.
- `coverage`: uma linha por requisito funcional (RF-xx) do `requirements.md`. `decisions` são os IDs `D-xx` do `roadmap.md` que o tratam; `actions` são os `Txxx` do `actions.md`. `status`, nesta ordem de precedência:
  - `gap`: sem decisão ou sem ação;
  - `warn`: tem decisão e ação, mas há achado que cita o RF (informe `ref` com o ID do achado);
  - `ok`: tem decisão e ação, sem achado.
  Não invente cobertura: se não achar o vínculo nos documentos, use `gap`. Se o `requirements.md` não tiver RFs, omita `coverage`.
- `passes`: um cartão por eixo (cobertura, consistência, coerência com o legado, sanidade do actions), a partir da seção "Itens verificados que passaram". `big` é o número ou fração de destaque (ex.: `0`, `12/13`). Eixo sem item que passou fica de fora.
- `verdict.level`: `review` se houver CRITICAL ou HIGH, senão `ok`. `title` e `text` em texto simples.
- `next`: o mesmo próximo passo do `cross-check.md` (revisão manual antes de seguir, ou `/reversa-coding`).
- Textos no idioma `chat_language` (padrão pt-br). Não coloque HTML: o template escapa tudo e só converte crases em `<code>`.
- Fidelidade: o anel e os chips são calculados pelo template a partir de `findings`. Confira se a contagem por severidade bate com o resumo do `cross-check.md`; se não bater, corrija o JSON, nunca o relatório.

## O que a página entrega (não altere)

- Cabeçalho com feature, data e subtítulo.
- Cartão "Achados por severidade": anel com o total, barras por severidade e aviso de veredito (laranja para `review`, verde para `ok`).
- Cartão "Achados": chips de filtro (Todos, Critical, High, Medium, Low) e tabela.
- Cartão "Cobertura dos requisitos funcionais": decisões, ações e situação, com linhas destacadas quando há ressalva.
- Cartão "O que passou".
- Tema claro e escuro conforme o sistema, sem dependência de rede nem de fontes externas.

## Limites

- Não reaudita: se discordar de um achado, reproduza-o como está e comente só no chat.
- Não cria `audit/` nem o `cross-check.md`; isso é papel do `/reversa-audit`.
- Os rótulos fixos do template estão em português; só os textos do JSON seguem `chat_language`.
- Não publica nem envia a página para lugar nenhum.

## Relatório final

1. Caminho absoluto de `audit/report.html`
2. Contagem por severidade (CRITICAL, HIGH, MEDIUM, LOW), igual à do `cross-check.md`
3. Avisos, se houver: cobertura omitida, auditoria possivelmente desatualizada
4. Aviso explícito: nenhum artefato da feature foi alterado; a única escrita foi `audit/report.html`
5. Próximo passo (o mesmo do `cross-check.md`)

Termine com:

> Digite **CONTINUAR** para prosseguir conforme a sugestão acima.
