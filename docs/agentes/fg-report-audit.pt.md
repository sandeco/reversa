# Audit Report (fg-report-audit)

**Comando:** `/fg-report-audit`
**Fase:** Forward (depois do `/reversa-audit`, antes do `/reversa-coding`)

---

## 📊 O designer que transforma o laudo do auditor num painel

O auditor entrega um laudo denso, cheio de tabelas. O designer não refaz a auditoria nem discute os achados: copia cada número com fidelidade e monta um painel que qualquer pessoa entende num relance. Se o laudo diz três achados, o painel mostra três. Se algo não bate, o designer corrige o painel, nunca o laudo.

---

## O que faz

O `fg-report-audit` lê o `audit/cross-check.md` que o `/reversa-audit` gravou para a feature ativa e o transforma numa página HTML autocontida. Ele também lê `requirements.md`, `roadmap.md` e `actions.md`, só para montar a matriz de cobertura dos requisitos.

Ele não audita, não corrige e não altera nenhum artefato da feature, nem que você peça. Para corrigir um achado, use `/reversa-clarify`, `/reversa-plan`, `/reversa-to-do` ou edite o arquivo à mão.

A página é montada pelo script da própria skill (`references/build-report.mjs`) a partir de um modelo fixo (`references/template.html`), por isso tem o mesmo visual em toda feature. Exige Node.js no PATH.

Esta skill é do fork `@flaviogarrido/reversa` e não existe no pacote `reversa` original.

---

## O que a página mostra

| Cartão | Conteúdo |
|--------|----------|
| Cabeçalho | ID e nome da feature, data da auditoria e um subtítulo curto |
| Achados por severidade | Anel com o total, barras de CRITICAL, HIGH, MEDIUM e LOW, e o veredito: `review` (laranja) se houver CRITICAL ou HIGH, senão `ok` (verde) |
| Achados | Chips de filtro (Todos, Critical, High, Medium, Low) e a tabela de achados com ID, severidade, descrição e onde está |
| Cobertura dos requisitos funcionais | Cada `RF-xx` contra as decisões `D-xx` do roadmap e as ações `Txxx`, com a situação |
| O que passou | Um cartão por eixo da auditoria com as verificações sem problema |

A página tem tema claro e escuro conforme o sistema e não depende de rede nem de fontes externas. Os rótulos fixos do modelo estão em português; os textos extraídos seguem o `chat_language` do `state.json`.

---

## Situação da cobertura

| Situação | Quando |
|----------|--------|
| `gap` | O requisito não tem decisão ou não tem ação |
| `warn` | Tem decisão e ação, mas um achado o cita (o ID do achado aparece) |
| `ok` | Tem decisão e ação, e nenhum achado |

A ordem de precedência é `gap`, depois `warn`, depois `ok`. A skill nunca inventa cobertura: se não achar o vínculo nos documentos, a situação é `gap`.

---

## Quando ela para ou avisa

| Situação | O que acontece |
|----------|----------------|
| Sem `.reversa/active-requirements.json` | Para e aponta o `/reversa-requirements` |
| Sem `audit/cross-check.md` | Para e aponta o `/reversa-audit` |
| `cross-check.md` sem a tabela de achados nem o resumo por severidade | Para e sugere rodar o `/reversa-audit` de novo; não monta a página com dados adivinhados |
| Falta `requirements.md`, `roadmap.md` ou `actions.md` | Deixa a matriz de cobertura de fora e avisa no relatório final |
| Algum artefato mais novo que o `cross-check.md` | Avisa que a auditoria pode estar desatualizada e sugere rodar o `/reversa-audit` de novo |
| Node.js indisponível | Para; não escreve o HTML à mão |

---

## O que ela produz

| Arquivo | Conteúdo |
|---------|----------|
| `<feature-dir>/audit/report.html` | Relatório visual autocontido da auditoria, reescrito por inteiro a cada execução |

É o único arquivo que a skill escreve no projeto. O JSON intermediário vai para uma pasta temporária fora do repositório e é apagado no fim. O relatório final no chat traz o caminho da página, a contagem por severidade (a mesma do `cross-check.md`), os avisos, se houver, e o próximo passo sugerido pela auditoria.

---

## Quando usar

Use logo depois do `/reversa-audit`, quando quiser revisar os achados, ou mostrá-los a alguém, numa página visual em vez do relatório em Markdown:

```
/fg-report-audit
```

Se você alterar `requirements.md`, `roadmap.md` ou `actions.md`, rode o `/reversa-audit` de novo antes de gerar uma nova página.
