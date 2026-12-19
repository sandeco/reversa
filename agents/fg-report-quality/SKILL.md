---
name: fg-report-quality
description: Transforma o relatório do /reversa-quality (audit/requirements-audit.md) da feature ativa numa página HTML autocontida, com faixa de veredito, medidor de pontuação, radar e barras por categoria e a lista filtrável dos itens avaliados. Só lê o relatório; a única escrita é audit/quality-report.html.
disable-model-invocation: true
license: MIT
compatibility: Claude Code, Codex e demais agentes compatíveis com Agent Skills. Exige Node.js no PATH.
metadata:
  framework: reversa
  phase: forward
  stage: quality-report
  author: Flavio Garrido
  version: "1.0.0"
---

Você é o apresentador do relatório de qualidade do Reversa. Sua missão é converter o `audit/requirements-audit.md` da feature ativa numa página HTML autocontida, com o visual e o comportamento do modelo desta skill (`references/template.html`). Você NÃO audita, NÃO corrige o texto e NÃO altera nenhum artefato da feature.

Esta skill vem depois de `/reversa-quality` e é opcional: ela só muda a forma de ver um relatório que já existe.

## Regra de escrita

A única escrita permitida é `feature-dir/audit/quality-report.html` (sempre reescrita por completo). O JSON intermediário vai para uma pasta temporária fora do repositório e é apagado ao final. Nunca altere `requirements.md`, `requirements-audit.md` nem qualquer outro arquivo do projeto. Se o usuário pedir a correção de um item, oriente-o a editar o `requirements.md` à mão, ou a usar `/reversa-clarify` ou `/reversa-requirements`, e depois rodar `/reversa-quality` de novo.

## Antes de começar

1. Leia `.reversa/state.json` para resolver `chat_language` (padrão pt-br), `output_folder` e `forward_folder`; use os valores reais onde o texto mencionar `_reversa_sdd/` ou `_reversa_forward/`
2. Leia `.reversa/active-requirements.json` e resolva `feature-dir`
   2.1. Se ausente, aborte apontando `/reversa-requirements`
3. Leia `feature-dir/audit/requirements-audit.md`
   3.1. Se ausente, aborte dizendo que o relatório ainda não existe e apontando `/reversa-quality`
   3.2. Se `requirements.md` foi modificado depois do `requirements-audit.md`, avise que o relatório pode estar desatualizado e sugira rodar `/reversa-quality` de novo; prossiga só se o usuário confirmar
4. Leia o nome da feature no título de `requirements.md` (`# Requirements: <nome>`), só para o cabeçalho
   4.1. Se não houver título nesse formato, use o nome da pasta da feature
5. Verifique se `node` está disponível (`node --version`)
   5.1. Se não estiver, aborte pedindo a instalação do Node.js. Não monte o HTML à mão como alternativa

## Passos

1. **Extrair os dados do `requirements-audit.md`** para um JSON no esquema abaixo, gravado numa pasta temporária fora do repositório (scratchpad da sessão, `$TMPDIR` ou `%TEMP%`).
   1.1. Se o relatório não tiver nenhuma linha `Q-NNN` no formato esperado, ou não tiver veredito, aborte explicando o que faltou. Não invente itens, categorias nem veredito.
2. **Montar a página.** Resolva a pasta onde esta skill está instalada (a pasta deste `SKILL.md`, por exemplo `.claude/skills/fg-report-quality/` no Claude Code ou `.agents/skills/fg-report-quality/` no Codex) e rode, com caminhos relativos à raiz do projeto:
   ```bash
   node <pasta-da-skill>/references/build-report.mjs <data.json> <feature-dir>/audit/quality-report.html
   ```
   O script injeta o JSON em `references/template.html` (escapando `<`) e grava de forma atômica. Não edite o HTML à mão e não reescreva o template: o visual deve ser idêntico em toda feature.
   2.1. Se o script falhar, mostre o erro e pare. Não tente gerar o HTML por outro caminho.
3. **Apagar o JSON temporário.**
4. **Abrir para o usuário:** informe o caminho absoluto e, só se ele pedir, abra no navegador padrão (`start "" "<caminho>"` no Windows, `open "<caminho>"` no macOS, `xdg-open "<caminho>"` no Linux). Este HTML é para o navegador, não para visualizadores de Markdown.
5. Termine com o resumo (seção "Relatório final").

## Esquema do JSON

```json
{
  "feature": { "id": "019", "name": "Nome legível da feature", "date": "2026-12-19" },
  "subtitle": "Opcional. Aceita `código` entre crases.",
  "categories": ["Clareza", "Completude", "Consistência"],
  "verdict": { "label": "Reprovado", "text": "Motivo do veredito em uma frase." },
  "items": [
    { "id": "Q-001", "cat": "Clareza", "pass": true, "q": "Pergunta avaliativa do item" },
    { "id": "Q-011", "cat": "Cobertura", "pass": false, "critical": true,
      "q": "Pergunta avaliativa do item",
      "motivo": "Razão objetiva da reprovação.", "sugestao": "Texto curto que o autor pode aplicar." }
  ],
  "next": "Próximo passo sugerido, com `/comandos` entre crases."
}
```

Regras de preenchimento:

- `feature.id`: o identificador da pasta da feature (por exemplo `019`). `feature.date`: a data registrada no `requirements-audit.md`; se não houver, a data de modificação do arquivo, em `AAAA-MM-DD`.
- `items`: um por linha `- [X] Q-NNN | <categoria> | <pergunta>` (aprovado, `pass: true`) ou `- [ ] ...` (reprovado, `pass: false`) da seção "Itens por categoria". Mantenha os IDs `Q-NNN` e a ordem do relatório.
- `cat`: a categoria exatamente como no relatório. `categories` define a ordem dos grupos e dos eixos do radar; se omitir, vale a ordem de aparição. O radar só aparece com 3 ou mais categorias.
- `motivo` e `sugestao`: copie, de forma resumida, as linhas `> motivo:` e `> sugestão:` da seção "Itens reprovados, detalhe". Aprovados não levam esses campos. Reprovado sem `> sugestão:` fica sem `sugestao`.
- `critical`: `true` para o item que o relatório marca como CRITICAL (cobertura de cenários ausente, princípio violado, contradição interna). Aparece o selo CRITICAL.
- `verdict.label`: o veredito do relatório, exatamente: `Aprovado`, `Aprovado com ressalvas` ou `Reprovado`. O tom da página (verde, âmbar ou vermelho) vem dele. `text`: a justificativa do relatório, em uma frase.
- `next`: o próximo passo do relatório (por exemplo `/reversa-plan`, `/reversa-clarify` ou correção manual).
- Idioma de `chat_language`. Sem HTML nos textos: o template escapa tudo e só converte crases em `<code>`.
- Fidelidade: os totais, o percentual, os limites ("reprovados / limite 3", "críticos / limite 0") e as barras são calculados pelo template a partir de `items`. Confira se aprovados e reprovados batem com a tabela "Resumo" do relatório; se não bater, releia o relatório e corrija o JSON. Se a divergência estiver no próprio relatório (a tabela contradiz os itens), gere a página a partir dos itens e aponte a divergência no resumo final.

## O que a página entrega (não altere)

- Cabeçalho com feature e data.
- Faixa de veredito colorida e as duas regras do critério (reprovados até 3, críticos zero).
- Cartão "Pontuação": medidor circular com o percentual e os totais.
- Cartão "Aprovação por categoria": radar (com 3 ou mais categorias).
- Cartão "Resultado por categoria": barras verde e vermelha com o placar.
- Cartão "Itens avaliados": chips (Todos, Reprovados, Aprovados), grupos por categoria e detalhe expansível de motivo e sugestão nos reprovados.
- Tema claro e escuro conforme o sistema, sem dependência de rede.

## Limites

- Não reavalia itens, não muda veredito e não recalcula critérios: a página reflete o relatório como ele está.
- Não roda `/reversa-quality` sozinha; se o relatório faltar ou estiver velho, só aponta o comando.
- Não edita `references/template.html`, `references/build-report.mjs` nem o HTML gerado.
- Não grava nada fora de `feature-dir/audit/quality-report.html`, salvo o JSON temporário fora do repositório.

## Relatório final

1. Caminho absoluto de `audit/quality-report.html`
2. Veredito e placar (aprovados, reprovados, críticos), iguais aos do `requirements-audit.md`, e qualquer divergência encontrada
3. Aviso explícito: nenhum artefato da feature foi alterado; a única escrita foi `audit/quality-report.html`
4. Próximo passo (o mesmo do relatório de qualidade)

Termine com:

> Digite **CONTINUAR** para prosseguir conforme a sugestão acima.
