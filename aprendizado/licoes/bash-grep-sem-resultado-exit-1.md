---
slug: bash-grep-sem-resultado-exit-1
vezes: 2
ultima: 2026-12-10
---
## O que aconteceu
Em 2026-12-10, três comandos Bash encadeados (`;` e `|`) terminaram com `Exit code 1` depois de imprimir a saída esperada: 10:45 (`grep -n -i "evento" src/main/db.ts | head -20` seguido de outros comandos), 11:26 (`git diff src/renderer/app.css | grep "^-" | head -70; for c in ...`) e 14:00 (`sed -n '/ACOES/,/^\]/p' src/shared/atalhos.ts ...; for b in ...; echo ...`). Na tarefa, o usuário também relatou um `git merge-tree ... | grep CONFLICT` que devolveu 1 só porque não havia conflito, o que era o resultado bom.
Repetiu no mesmo dia, às 15:36, 15:37 e 15:38: comandos Bash com `S=...; cat > ...; ...` ou `ls ...; ...` que devolveram `Exit code 1` ou `2` com a saída útil já impressa (listagem de `rev-scripts`, resultado de `acharClaude`, testes de `electron`). Nesses casos o código veio de um passo do encadeado, não do resultado.

## Causa
Causa não registrada no diário. O exit code de uma cadeia é o do último comando executado, e `grep` sem correspondência também devolve 1, mesmo com a saída útil já impressa. Outros passos (`ls` de arquivo inexistente, `powershell.exe`) também podem devolver código diferente de zero sem que a tarefa tenha falhado.

## Causa
Causa não registrada no diário. O exit code de uma cadeia é o do último comando executado, e `grep` sem correspondência também devolve 1, mesmo com a saída útil já impressa.

## O que fazer da próxima vez
Leia a saída antes de tratar qualquer `Exit code` (1 ou 2) como falha. Se o resultado esperado estiver nela, não refaça o comando inteiro. Para checar presença, rode o grep em separado e mostre o código, por exemplo `grep -c PADRAO arquivo; echo "exit=$?"`, e confira cada passo do encadeado.
