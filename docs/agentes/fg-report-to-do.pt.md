# Gantt do To-Do (fg-report-to-do)

**Comando:** `/fg-report-to-do`
**Fase:** Forward (depois do `/reversa-to-do`, antes do `/reversa-coding`)

---

## 📊 O mestre de obras com o cronograma na parede

O mestre de obras não refaz o projeto do arquiteto. Ele pega a lista de serviços, prega na parede em forma de gráfico e desenha setas mostrando o que precisa esperar o quê. De relance a equipe vê quais serviços correm lado a lado e qual sequência define a data de entrega. Se algo no projeto está errado, ele aponta, mas não muda por conta própria.

---

## O que faz

O `fg-report-to-do` converte o `actions.md` da feature ativa num gráfico de Gantt em HTML autocontido, com fases, dependências, caminho crítico, ações paralelas e condicionais. Ele só lê os artefatos da feature: não decompõe, não audita e não altera nenhuma ação.

A skill extrai as ações para um JSON temporário, valida e monta a página com um script Node.js que vem junto (`references/build-report.mjs`) sobre um modelo fixo (`references/template.html`). O modelo calcula a posição das barras, a folga e o caminho crítico a partir das dependências e durações. O JSON temporário fica fora do repositório e é apagado ao final.

Esta skill é do fork `@flaviogarrido/reversa` e não existe no pacote `reversa` original.

---

## Antes de rodar

| Precisa de | Se faltar |
|------------|-----------|
| `.reversa/active-requirements.json` com uma feature ativa | Para e aponta `/reversa-requirements` |
| `<feature-dir>/actions.md` | Para e aponta `/reversa-to-do` |
| Node.js (`node --version`) | Para e explica que a skill exige Node.js. Nunca monta o HTML à mão. |

---

## Como lê o actions.md

| No `actions.md` | No gráfico |
|-----------------|------------|
| ID da ação | Mantido como está, sem renumerar |
| Coluna "Dependências" (`-` = nenhuma) | Setas de dependência |
| `[//]` na coluna "Paralelismo" | Selo `//` na barra |
| Descrição com "Condicional", "plano B" ou "só se" | Barra tracejada, fora do caminho crítico, com a condição no tooltip |
| Status `[X]` | Barra esmaecida com ✓ e o KPI "concluídas" |
| Seção "Emendas" | Ações entram na fase indicada, ou numa fase final "Emendas" |

O `actions.md` não traz tempo, então cada ação recebe uma duração por regra fixa, para os gráficos serem comparáveis entre features: **1** para ação curta (um arquivo, mudança localizada, documento) e **2** para ação com risco, vários pontos no mesmo arquivo grande, ou spike. O eixo é esforço relativo, não data.

---

## Conferências

Antes de montar a página, a skill confere se toda dependência existe, se nenhuma ação depende de si mesma, se não há ciclo, se toda ação pertence a uma fase listada e se os totais batem com o resumo do `actions.md` (total de ações e total de `[//]`).

Se o problema estiver no JSON, ela corrige o JSON. Se estiver no próprio `actions.md`, ela **não** corrige o documento: gera o gráfico mesmo assim, lista as inconsistências no relatório final e recomenda `/reversa-audit`.

---

## O que a página mostra

- Cabeçalho com a feature e KPIs: ações, paralelas, etapas no caminho crítico, condicionais e, havendo, concluídas.
- Gantt com faixas por fase, linhas de grade por etapa, barras coloridas por fase, setas curvas de dependência e o marcador "Pronto".
- Caminho crítico em vermelho (barras e setas).
- Tooltip por barra (mouse ou Tab): arquivo alvo, fase, etapas, dependências e folga.
- Legenda e nota "Como ler". Os rótulos fixos ficam em português; os textos de dados seguem o idioma do chat.
- Tema claro e escuro conforme o sistema, sem depender de rede.

---

## O que ele produz

| Arquivo | Conteúdo |
|---------|----------|
| `<feature-dir>/todo-gantt.html` | Gráfico de Gantt autocontido das ações da feature |

É o único arquivo que a skill escreve. Se já existir, é sobrescrito, porque é um artefato derivado e pode ser regenerado. `requirements.md`, `roadmap.md` e `actions.md` nunca são alterados. O navegador só abre se você pedir.

O relatório final traz o caminho do arquivo, os totais (ações, `[//]`, condicionais, tamanho do caminho crítico), as inconsistências encontradas, se houver, e o próximo passo: `/reversa-audit` se houver inconsistência, senão `/reversa-coding`.

---

## Quando usar

Use depois do `/reversa-to-do`, quando quiser ver a ordem do trabalho, o que pode correr em paralelo e qual sequência de ações dita o ritmo antes de começar o `/reversa-coding`:

```
/fg-report-to-do
```

Para mudar uma ação, edite o `actions.md` à mão ou rode `/reversa-to-do` de novo, e depois rode `/fg-report-to-do` para regenerar o gráfico.
