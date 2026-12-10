---
slug: git-exit-128-revisao-invalida
vezes: 1
ultima: 2026-12-10
---
## O que aconteceu
Em `C:\GitHub\terminal_ia_v2_atalhos`, dois comandos git no Bash falharam com `Exit code 128` no mesmo dia (diário 2026-12-10, 15:51 e 15:56).
- 15:56: `git rev-parse --short HEAD v2` com dois argumentos de revisão; o git respondeu `fatal: Needed a single revision`.
- 15:51: `git merge-tree --write` com `Exit code 128`; a causa não está registrada no diário.

## Causa
No primeiro caso, a causa está registrada: `rev-parse` recebeu `HEAD` e `v2` juntos, e o git aceita uma revisão por vez. No segundo, causa não registrada.

## O que fazer da próxima vez
- Em `Exit code 128`, leia a linha `fatal:` da saída antes de refazer o comando.
- Passe uma revisão por chamada e confirme que o ramo existe com `git branch --list v2` antes de usar `v2` em `git log` ou `git rev-parse`.
- Para `git merge-tree`, rode antes `git merge-base --is-ancestor` ou confira os commits com `git log --oneline -1 <ref>`, para ver se os refs existem.
- Não encadeie vários `git` com `&&` ou `;` numa só chamada: uma falha esconde a causa do passo seguinte.
