# Hooks do Reversa

## check-legacy-policy.mjs (Claude Code, opcional)

Enforcement duro da política de edição do legado (`.reversa/reversa-config.json`). Sem ele, a política vale como guardrail por instrução, que é o denominador comum entre as engines (Cursor, Codex, Gemini CLI etc.). Com ele, o Claude Code bloqueia `Write`/`Edit` fora dos caminhos permitidos ANTES de a ferramenta executar, inclusive em modos permissivos de execução. Leia os [limites](#limites) antes de contar com ele.

O que o hook bloqueia:

- Qualquer escrita fora das pastas próprias do Reversa quando `allowLegacyEdits` é `false`, ou quando a config está ausente ou inválida (falha segura).
- Escrita em caminho que não casa com nenhum glob de `allowedPaths` quando `allowLegacyEdits` é `true`.
- Qualquer escrita do agente em `.reversa/reversa-config.json`: a config só muda pela mão do usuário.

As pastas próprias do Reversa continuam sempre graváveis, independentemente da política.

### Limites

O hook é um guardrail contra o agente confuso ou zeloso demais, não uma fronteira de segurança contra um agente hostil:

- **Só as ferramentas do matcher.** O Claude Code consulta o hook apenas para `Write`, `Edit`, `MultiEdit` e `NotebookEdit`. Escritas feitas pelo `Bash` (redirecionamento com `>`, `sed -i`, `mv`, `rm`, `git checkout` etc.), por ferramentas de MCP ou por outras engines não passam por ele. Para restringir o shell, use as regras de `permissions` do `.claude/settings.json`.
- **A raiz é o diretório corrente da sessão.** O hook julga os caminhos a partir do `cwd` que o Claude Code informa, e o comando abaixo é relativo. Abra o Claude Code na raiz do projeto. Se o diretório corrente for uma subpasta, o comando não encontra o script, ou tudo o que está fora da subpasta (inclusive `.reversa/reversa-config.json`) fica fora da jurisdição do hook e a escrita é liberada.
- **`.reversa/` inteira é gravável.** Isso inclui `.reversa/state.json`, de onde o hook lê `output_folder` e `forward_folder`, e o próprio `.reversa/hooks/check-legacy-policy.mjs`. Só `.reversa/reversa-config.json` é protegido. Revise as mudanças do agente nesses arquivos.
- **Só bloqueia quando decide bloquear.** O bloqueio acontece quando o hook responde com a decisão `deny`. Se o hook não roda ou termina com erro (Node.js fora do PATH, script não encontrado, exceção inesperada), o Claude Code trata a falha como erro não bloqueante e executa a ferramenta. A falha segura vale para a config ausente ou inválida. Um payload que o hook não consegue ler (JSON inválido na entrada) é liberado.

### Instalação (passo manual)

Adicione ao `.claude/settings.json` do projeto (crie o arquivo se não existir, ou mescle com o conteúdo atual):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit|MultiEdit|NotebookEdit",
        "hooks": [
          {
            "type": "command",
            "command": "node .reversa/hooks/check-legacy-policy.mjs"
          }
        ]
      }
    ]
  }
}
```

Requisito: Node.js 18+ disponível no PATH (o mesmo exigido pelo instalador do Reversa).

### Remoção

Remova o bloco acima do `.claude/settings.json`. O arquivo `.reversa/hooks/check-legacy-policy.mjs` pode ficar, ele só age quando referenciado pelo settings.
