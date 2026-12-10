---
slug: bash-grep-sem-resultado-exit-1
vezes: 4
ultima: 2026-12-10
---
## O que aconteceu
Em 2026-12-10, três comandos Bash encadeados (`;` e `|`) terminaram com `Exit code 1` depois de imprimir a saída esperada: 10:45 (`grep -n -i "evento" src/main/db.ts | head -20` seguido de outros comandos), 11:26 (`git diff src/renderer/app.css | grep "^-" | head -70; for c in ...`) e 14:00 (`sed -n '/ACOES/,/^\]/p' src/shared/atalhos.ts ...; for b in ...; echo ...`).
Repetiu às 15:36, 15:37 e 15:38, com `S=...; cat > ...; ...` ou `ls ...; ...`, sempre com a saída útil já impressa.
Em 17:35 e 17:42 o mesmo padrão voltou: um `cp ... && ... diff` terminou com `Exit code 1` e a saída mostrava a diferença pedida.

## Causa
Causa não registrada no diário. O exit code de uma cadeia é o do último comando executado; `grep` sem correspondência e `diff` com diferenças também devolvem 1, mesmo com a saída útil impressa.

## O que fazer da próxima vez
Leia a saída antes de tratar `Exit code` (1 ou 2) como falha. Se o resultado esperado estiver nela, não refaça o comando inteiro. Para checar presença ou diferença, rode em separado e mostre o código, por exemplo `grep -c PADRAO arquivo; echo "exit=$?"`, e confira cada passo do encadeado.
