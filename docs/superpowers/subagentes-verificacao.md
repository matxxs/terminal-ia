# Verificação dos hooks do Claude Code para os painéis de subagente

Data: 2026-12-10. Claude Code 2.1.341, instalado como exe.

## 1. Hooks de `--settings` somam ou substituem os do usuário?

Resultado: MERGE

Como: `node scripts/verificar-hooks-claude.mjs` rodou o Claude real, sem login e sem nenhuma credencial
(todas as variáveis `ANTHROPIC*`, `CLAUDE*`, `AWS_*` e `GOOGLE_*` removidas do ambiente), com
`CLAUDE_CONFIG_DIR` numa pasta temporária (hook "usuario" no `settings.json` dela) e o hook "app" por
`--settings` num caminho com espaço, lançado pelo `@lydell/node-pty`. Sem credenciais o `claude -p` sai com
"Not logged in", mas dispara os hooks de sessão.
Eventos do hook "usuario": SessionStart, UserPromptSubmit, SessionEnd. Eventos do hook "app": SessionStart,
UserPromptSubmit, SessionEnd.
Eventos testados: SessionStart, UserPromptSubmit, SessionEnd.
Execuções pagas: 0. Custo: nenhum. O `~/.claude` real não foi lido nem escrito pela verificação.

Limite honesto: a soma foi medida em SessionStart, UserPromptSubmit e SessionEnd. SubagentStart e
SubagentStop só foram vistos disparando a partir de `--settings` (no spike anterior), sem hook de usuário
no mesmo evento. Por isso o checklist manual (Task 12) confirma que o SubagentStop do próprio hook do usuário
também continua disparando.

## 2. Argumentos até o Claude

Executável instalado (%USERPROFILE%\.local\bin\claude.exe): `--settings "<caminho com espaço>"` chegou: SIM
(o hook "app" disparou nos três eventos).
Shim .cmd: PASSA
Executável nativo: PASSA
(`test/argumentos-shim.test.ts`, via `@lydell/node-pty`.)

## 3. Fixtures

Fonte: spike de 2026-12-10. Geradas por `node scripts/fixtures-subagente.mjs …` (Task 1, Step 6).

Caminho escolhido: HOOKS
