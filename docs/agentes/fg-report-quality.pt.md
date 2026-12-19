# Quality Report (fg-report-quality)

**Comando:** `/fg-report-quality`
**Fase:** Forward (depois do `/reversa-quality`, opcional)

---

## 📊 O analista que transforma a planilha em painel

A auditoria já foi feita e os números estão num relatório de texto comprido. O analista não refaz a auditoria nem muda um número: pega os mesmos resultados e os organiza numa página com uma faixa colorida, um medidor de pontuação e gráficos, para que qualquer pessoa veja em segundos como a feature está e o que reprovou.

---

## O que faz

O `fg-report-quality` transforma o relatório do `/reversa-quality` da feature ativa (`audit/requirements-audit.md`) numa página HTML autocontida. Ele só muda a forma de ver um relatório que já existe: não audita, não muda o veredito e não corrige o texto.

A skill lê o relatório, extrai os itens avaliados (`Q-NNN`), as categorias, o veredito e o próximo passo para um JSON temporário fora do repositório e roda o script `references/build-report.mjs`, que injeta esse JSON no modelo fixo da skill (`references/template.html`). O visual é o mesmo em toda feature. O JSON temporário é apagado ao final.

Esta skill é do fork `@flaviogarrido/reversa` e não existe no pacote `reversa` original.

---

## Antes de começar

| Verificação | Se falhar |
|-------------|-----------|
| `.reversa/active-requirements.json` aponta uma feature ativa | Aborta e aponta `/reversa-requirements` |
| `audit/requirements-audit.md` existe na pasta da feature | Aborta e aponta `/reversa-quality` |
| `requirements.md` não é mais novo que o `requirements-audit.md` | Avisa que o relatório pode estar desatualizado e só segue com sua confirmação |
| O relatório tem itens `Q-NNN` e veredito | Aborta explicando o que faltou. Nunca inventa itens, categorias nem veredito. |
| `node` está disponível | Aborta pedindo a instalação do Node.js. Não monta o HTML à mão como alternativa. |

---

## O que a página mostra

| Seção | Conteúdo |
|-------|----------|
| Cabeçalho | Nome da feature e data |
| Faixa de veredito | `Aprovado` (verde), `Aprovado com ressalvas` (âmbar) ou `Reprovado` (vermelho), o motivo e as duas regras do critério: até 3 reprovados, zero críticos |
| Pontuação | Medidor circular com o percentual e os totais |
| Aprovação por categoria | Gráfico de radar (só com 3 ou mais categorias) |
| Resultado por categoria | Barras verde e vermelha com o placar de cada categoria |
| Itens avaliados | Chips de filtro (Todos, Reprovados, Aprovados), grupos por categoria, selo `CRITICAL` e detalhe expansível de motivo e sugestão nos reprovados |

O tema claro e escuro acompanha o sistema, e a página não depende de rede.

Totais, percentual e barras são calculados a partir dos itens. A skill confere se aprovados e reprovados batem com a tabela de resumo do relatório; se o próprio relatório se contradiz, a página segue os itens e a divergência é apontada no resumo final.

---

## O que ele produz

| Arquivo | Conteúdo |
|---------|----------|
| `<feature-dir>/audit/quality-report.html` | Página visual e autocontida do relatório de qualidade, reescrita por completo a cada execução |

É o único arquivo que a skill escreve. `requirements.md`, `requirements-audit.md` e todos os outros arquivos do projeto ficam intactos. Para corrigir um item reprovado, edite o `requirements.md` à mão ou use `/reversa-clarify` ou `/reversa-requirements` e depois rode `/reversa-quality` de novo.

No fim, a skill mostra o caminho absoluto da página, o veredito e o placar (aprovados, reprovados, críticos), confirma que nenhum artefato da feature foi alterado e repete o próximo passo do relatório de qualidade. Ela só abre a página no navegador se você pedir.

---

## Quando usar

Use depois do `/reversa-quality`, quando quiser revisar o resultado de forma visual ou compartilhá-lo com alguém que não vai ler o relatório em Markdown:

```
/fg-report-quality
```

Se você alterar o `requirements.md` e rodar o `/reversa-quality` de novo, rode o `/fg-report-quality` outra vez para atualizar a página.
