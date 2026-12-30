# Hooks do Reversa

## check-legacy-policy.mjs (Claude Code, opcional)

Enforcement duro da política de edição do legado (`.reversa/reversa-config.json`). Sem ele, a política vale como guardrail por instrução, que é o denominador comum entre as engines (Cursor, Codex, Gemini CLI etc.). Com ele, o Claude Code bloqueia `Write`/`Edit` fora dos caminhos permitidos ANTES de a ferramenta executar, inclusive em modos permissivos de execução.

O que o hook bloqueia:

- Qualquer escrita fora das pastas próprias do Reversa quando `allowLegacyEdits` é `false`, ou quando a config está ausente ou inválida (falha segura).
- Escrita em caminho que não casa com nenhum glob de `allowedPaths` quando `allowLegacyEdits` é `true`.
- Qualquer escrita do agente nos arquivos que configuram o enforcement: `.reversa/reversa-config.json`, `.reversa/hooks/` e `.claude/settings.json` / `.claude/settings.local.json`. Esses arquivos só mudam pela mão do usuário.
- Escrita fora da raiz do projeto, exceto na pasta temporária do sistema e em `~/.claude`. Dentro de `~/.claude`, `settings.json` e `settings.local.json` também são bloqueados.
- Requisição malformada (sem ferramenta, sem caminho do arquivo ou com campos inválidos).

As pastas próprias do Reversa continuam sempre graváveis, independentemente da política. Se você escolheu uma pasta de specs ou forward diferente do padrão, ela fica registrada em `reversa-config.json` (`outputFolder` / `forwardFolder`), e é de lá que o hook a lê.

### Limites

- O hook cobre as ferramentas de edição de arquivo (`Write`, `Edit`, `MultiEdit`, `NotebookEdit`). Comandos de terminal (`Bash`) não passam por ele. Para fechar esse caminho, restrinja o Bash nas permissões do Claude Code (`permissions.deny` / `permissions.ask` no `.claude/settings.json`).
- É uma proteção contra escrita acidental, não um isolamento de segurança. Para isolamento real, rode o agente em container ou sandbox.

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
            "command": "node \"$CLAUDE_PROJECT_DIR/.reversa/hooks/check-legacy-policy.mjs\""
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
