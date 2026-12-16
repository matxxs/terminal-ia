---
slug: bash-timeout-exit-124-e2e
vezes: 3
ultima: 2026-12-16
---
## O que aconteceu
Em 2026-12-16, às 12:54, um `grep -n` em `node_modules/@lydell/node-pty-win32-x64/lib`, a partir de `scratchpad/e2e`, terminou com `Exit code 124` (timeout), embora o trecho de código já tivesse sido impresso.
Às 13:06, um `node -` (heredoc) sobre `cenarios2.cjs` na mesma pasta `scratchpad/e2e` também deu `Exit code 124`; a saída mostra rodadas em que o app ficou preso (`código SIGTERM (preso, encerrado por mim)`).
Às 13:50, `timeout 170 node rodar.mjs 4` (em `scratchpad/lote-a/r2/filho`) deu `Exit code 124`; a saída já trazia os tempos de desmontagem (um caso chegou a 58482 ms) e do encerramento à força.

## Causa
Causa não registrada. O 124 é o limite de tempo do comando estourado; no segundo caso há processo do app que não saiu sozinho e precisou de SIGTERM.

## O que fazer da próxima vez
Com `Exit code 124` em Bash, leia a saída já impressa antes de repetir; não rode de novo igual.
Em rodadas e2e, confirme que o app encerrou (processos vivos) e dê ao script um limite interno que mate o processo preso, em vez de só aumentar o `timeout`.
Em `grep` sobre pasta grande, aponte o arquivo exato, não a pasta.
