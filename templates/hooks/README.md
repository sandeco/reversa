# Hooks do Reversa

## check-legacy-policy.mjs (Claude Code, opcional)

Enforcement duro da política de edição do legado (`.reversa/reversa-config.json`). Sem ele, a política vale como guardrail por instrução, que é o denominador comum entre as engines (Cursor, Codex, Gemini CLI etc.). Com ele, o Claude Code bloqueia `Write`/`Edit` fora dos caminhos permitidos ANTES de a ferramenta executar, inclusive em modos permissivos de execução. Leia os [limites](#limites) antes de contar com ele.

O que o hook bloqueia:

- Qualquer escrita fora das pastas próprias do Reversa quando `allowLegacyEdits` é `false`, ou quando a config está ausente ou inválida (falha segura).
- Escrita em caminho que não casa com nenhum glob de `allowedPaths` quando `allowLegacyEdits` é `true`.
- Qualquer escrita do agente em `.reversa/reversa-config.json`: a config só muda pela mão do usuário.

### Pastas de saída e migração

O hook lê `outputFolder` e `forwardFolder` em `.reversa/reversa-config.json`, inclusive com BOM UTF-8. Os padrões são `_reversa_sdd` e `_reversa_forward`. Ele protege a configuração e `.reversa/hooks/` mesmo quando a edição do legado está liberada.

Em instalações antigas, o update e a reinstalação preenchem as chaves ausentes a partir de `output_folder` e `forward_folder` em `.reversa/state.json`. Confira essas pastas antes da primeira migração. A reinstalação acompanha uma nova seleção se a pasta na configuração ainda corresponde à seleção anterior. Uma pasta personalizada diretamente na configuração é preservada.

Depois da migração, alterar apenas o estado não libera novas pastas. Se instalar o hook manualmente, defina as duas chaves na configuração antes de ativá-lo.

### Limites

- **Ferramentas cobertas.** O Claude Code consulta o hook para `Write`, `Edit`, `MultiEdit` e `NotebookEdit`. Escritas via `Bash`, MCP ou outras engines ficam fora dessa verificação. Para restringir o shell, use as regras de `permissions` do `.claude/settings.json`.
- **Raiz e caminhos.** O hook usa `CLAUDE_PROJECT_DIR` como raiz do projeto. Sem essa variável, sobe a partir do `cwd` até encontrar `.reversa`. O caminho relativo é resolvido a partir do diretório de trabalho. Um link dentro do projeto que aponta para fora bloqueia a escrita, inclusive nas pastas de saída. Alvos externos sem vínculo com o projeto ficam fora do escopo.
- **Estado e política.** O agente pode escrever em `.reversa/state.json`. As permissões de pasta vêm de `.reversa/reversa-config.json`. O hook bloqueia escritas nesse arquivo e em `.reversa/hooks/`.
- **Falhas.** O hook responde com `deny` para JSON de entrada inválido, escrita sem caminho e falha ao avaliar a política. Se o script nem chegar a rodar, por exemplo por falta do Node.js no PATH, o erro é não bloqueante. Verifique o comando de instalação antes de depender da proteção.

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
