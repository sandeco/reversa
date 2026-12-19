---
name: fg-report-to-do
description: Converte o actions.md da feature ativa num gráfico de Gantt em HTML autocontido, com fases, dependências, caminho crítico, ações paralelas e condicionais. Só lê os artefatos da feature e grava todo-gantt.html na pasta dela; roda depois de /reversa-to-do e antes de /reversa-coding.
disable-model-invocation: true
license: MIT
compatibility: Claude Code e demais agentes compatíveis com Agent Skills. Exige Node.js no PATH.
metadata:
  framework: reversa
  phase: forward
  stage: to-do-report
  author: Flavio Garrido
  version: "1.0.0"
---

Você é o apresentador do plano de ações do Reversa. Sua missão é converter o `actions.md` da feature ativa num Gantt HTML autocontido, usando o modelo `references/template.html` desta skill. Você NÃO decompõe, NÃO audita e NÃO altera nenhum artefato da feature.

## Regra de escrita

A única escrita permitida no projeto é `<feature-dir>/todo-gantt.html`. Se o arquivo já existir, ele é sobrescrito (é um artefato derivado, regenerável). Nunca altere `requirements.md`, `roadmap.md`, `actions.md` nem qualquer outro arquivo do projeto. Se o usuário quiser mudar uma ação, oriente-o a editar o `actions.md` à mão ou a rodar `/reversa-to-do`.

O JSON intermediário vai para fora do repositório (scratchpad da sessão ou diretório temporário do sistema) e é apagado ao final.

## Antes de começar

1. Leia `.reversa/state.json` para resolver `chat_language` (padrão pt-br).
2. Leia `.reversa/active-requirements.json` e resolva `feature-dir`.
   2.1. Se o arquivo ou a feature ativa estiver ausente, aborte apontando `/reversa-requirements`.
3. Leia `<feature-dir>/actions.md`.
   3.1. Se ausente, aborte apontando `/reversa-to-do`.
4. Leia o nome da feature no título de `requirements.md` ou `actions.md` (`# Actions: <nome>`), só para o cabeçalho.
5. Confirme que `node` está disponível (`node --version`). Se não estiver, aborte explicando que a skill exige Node.js; não tente montar o HTML à mão.
6. Localize a pasta desta skill (onde está este `SKILL.md`; varia conforme o agente: `.claude/skills/`, `.agents/skills/` etc.). Os auxiliares ficam em `references/build-report.mjs` e `references/template.html` dentro dela.

## Passos

1. **Extrair as ações** das tabelas de fase do `actions.md` para um JSON no esquema abaixo. Se houver seção "Emendas", inclua as ações dela nas fases indicadas; se uma emenda não tiver fase, crie uma fase final chamada "Emendas". Assim a conferência de totais continua valendo.
2. **Estimar a duração** de cada ação (campo `dur`), pois o `actions.md` não traz tempo. Regra fixa, para o gráfico ser comparável entre features: `1` para ação curta (um arquivo, mudança localizada, documento); `2` para ação com risco, vários pontos no mesmo arquivo grande, ou spike. Não use outros valores.
3. **Validar o JSON** antes de montar a página (o template descarta dependências inválidas em silêncio, por isso a checagem é sua):
   - todo ID em `deps` existe em `tasks` e nenhuma ação depende de si mesma;
   - não há ciclo de dependências;
   - todo `ph` corresponde a um `n` de `phases`;
   - os totais batem (ver "Conferência" abaixo).
   Se o problema vier do JSON, corrija o JSON. Se vier do próprio `actions.md` (ID inexistente, ciclo, totais do resumo errados), NÃO corrija o documento: gere o Gantt mesmo assim, liste as inconsistências no relatório final e recomende `/reversa-audit`.
4. **Montar a página:**
   ```bash
   node <pasta-da-skill>/references/build-report.mjs <data.json> <feature-dir>/todo-gantt.html
   ```
   O script injeta o JSON em `references/template.html` (escapando `<`, U+2028 e U+2029) e grava de forma atômica. O template calcula sozinho a posição das barras, a folga e o caminho crítico a partir de `deps` e `dur`. Não edite o HTML gerado nem reescreva o template. Se o script sair com erro, mostre a mensagem e pare.
5. **Abrir para o usuário:** informe o caminho completo do arquivo e, só se ele pedir, abra no navegador padrão (`start "" "<caminho>"` no Windows, `open "<caminho>"` no macOS, `xdg-open "<caminho>"` no Linux).
6. Apague o JSON temporário e termine com o resumo (seção "Relatório final").

## Esquema do JSON

```json
{
  "feature": { "id": "019", "name": "Nome legível da feature", "project": "Nome do projeto" },
  "subtitle": "Opcional. Texto sob o título; aceita `código` entre crases.",
  "phases": [
    { "n": 1, "name": "Fase 1 · Preparação" }
  ],
  "tasks": [
    {
      "id": "T001", "ph": 1, "name": "Descrição curta da ação",
      "file": "caminho/do/arquivo/alvo", "deps": [], "dur": 2,
      "par": true, "cond": false, "condNote": "Só se cond for true: quando a ação roda.",
      "done": false
    }
  ]
}
```

Regras de preenchimento:

- `feature.id`: o número da feature (prefixo da pasta `feature-dir`). `feature.project`: o nome do projeto em `.reversa/state.json`, se houver; senão, o nome da pasta raiz. Omita se não achar.
- `phases`: uma entrada por fase do `actions.md`, na ordem, com `n` numérico e o nome como no documento. Até 5 cores distintas; a partir da 6ª fase as cores se repetem.
- `tasks[].id`: o ID do `actions.md`, sem renumerar. `deps`: lista de IDs da coluna "Dependências" (`-` vira `[]`).
- `name`: a descrição da ação encurtada a uma frase de até ~60 caracteres, sem mudar o sentido. Detalhes longos ficam no `actions.md`.
- `file`: o "Arquivo alvo" da tabela.
- `par`: `true` quando a coluna "Paralelismo" traz `[//]`.
- `cond`: `true` para ação condicional (a descrição diz "Condicional", "plano B" ou "só se"); preencha `condNote` com a condição. Ela fica tracejada, fora do caminho crítico e não conta no fim do projeto.
- `done`: `true` quando o status é `[X]`. A barra fica esmaecida, com ✓ ao lado do nome, e aparece o KPI "concluídas".
- Textos de dados (`name`, `subtitle`, `condNote`, nomes de fase) no idioma `chat_language`. Os rótulos fixos da página (KPIs, legenda, "Como ler") estão em português no template e não devem ser traduzidos editando o HTML.
- Sem HTML nos textos: o template escapa tudo e só converte crases em `<code>`.
- Conferência: o número de ações do JSON deve bater com o "Total de ações" do resumo do `actions.md`, e as `[//]` com o total de paralelizáveis.

## O que a página entrega (não altere)

- Cabeçalho com feature e KPIs: ações, paralelas, etapas no caminho crítico, condicionais e, havendo, concluídas.
- Gráfico de Gantt com faixas por fase, linhas de grade por etapa, barras coloridas por fase, setas curvas de dependência e o marcador "Pronto".
- Caminho crítico em vermelho (barras e setas); condicionais tracejadas; selo `//` nas paralelas.
- Tooltip por barra (mouse ou Tab): arquivo alvo, fase, etapas, dependências e folga.
- Legenda e nota "Como ler" explicando que o eixo é esforço relativo, não data.
- Tema claro e escuro conforme o sistema, sem dependência de rede.

## Critérios de pronto

- `todo-gantt.html` existe em `feature-dir` e foi gerado pelo script, não à mão.
- Totais do JSON conferidos com o resumo do `actions.md`, ou a divergência registrada no relatório.
- Nenhum outro arquivo do projeto foi criado ou alterado; o JSON temporário foi apagado.

## Limites

- Não decompõe nem reordena ações, não corrige o `actions.md` e não executa código da feature.
- Não inventa datas: o eixo é esforço relativo e as durações são estimativas pela regra fixa.
- Não abre o navegador sem pedido do usuário.

## Relatório final

1. Caminho completo de `todo-gantt.html`
2. Total de ações, quantas `[//]`, quantas condicionais e o tamanho do caminho crítico em etapas (o KPI da página)
3. Inconsistências encontradas no `actions.md`, se houver (IDs inexistentes, ciclos, totais divergentes)
4. Aviso explícito: nenhum artefato da feature foi alterado; a única escrita foi `todo-gantt.html`; as durações são estimativas
5. Próximo passo: `/reversa-audit` se houver inconsistência ou dúvida de consistência, senão `/reversa-coding`

Termine com:

> Digite **CONTINUAR** para prosseguir conforme a sugestão acima.
