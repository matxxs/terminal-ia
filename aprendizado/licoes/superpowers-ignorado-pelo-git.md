---
slug: superpowers-ignorado-pelo-git
vezes: 3
ultima: 2026-12-09
---
## O que aconteceu
Em `C:\GitHub\terminal_ia_v2`, comandos Bash que gravam relatórios em `.superpowers/sdd/2026-12-09-terminal-ia-v2-etapa-a/` (task-7-report.md às 17:50 e task-9-report.md às 18:26) terminaram com `Exit code 1`.
No caso das 17:50 a saída dizia: `The following paths are ignored by one of your .gitignore files: .superpowers` (dica `Use -f`).
No caso das 18:26 o trecho registrado mostra só avisos de CRLF; a causa exata não foi registrada, mas o comando tem o mesmo formato.
Às 22:10, em `C:\GitHub\terminal_ia_v2`, o `cat >` gravou `docs/superpowers/etapa-a-checklist.md` e o `git add` falhou com `Exit code 1`; a mensagem de ignorado também citou `.superpowers`.

## Causa
`.superpowers` está no `.gitignore`, então `git add` dessa pasta é recusado (confirmado só no caso das 17:50).

## O que fazer da próxima vez
Não rode `git add` em `.superpowers/` sem `-f`; escreva o relatório e adicione ao git só se o usuário quiser versioná-lo.
Se o `Exit code 1` vier com esse tipo de comando encadeado, separe a gravação do arquivo do `git add` para ver qual falhou.
