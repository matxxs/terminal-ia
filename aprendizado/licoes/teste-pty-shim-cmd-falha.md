---
slug: teste-pty-shim-cmd-falha
vezes: 2
ultima: 2026-12-16
---
## O que aconteceu
Em 2026-12-16, a suíte `npm test` terminou com 1 falha nas duas rodadas registradas: às 09:37 (1829 testes, 1827 pass) e às 10:42 (1833 testes, 1831 pass, 1 skipped). Nas duas, o teste que falhou foi `PTY real: shim .cmd com aspas ou % no argumento abre sem extras e nada é executado pelo cmd`. O loop `for ... seq` que esperava `ℹ duration_ms` em `fim-test.txt` saiu com `Exit code 1`.

## Causa
Causa não registrada: o diário mostra só o nome do teste e a contagem, sem a mensagem do erro. O mesmo teste falhou em rodadas separadas, então não é acaso de uma rodada.

## O que fazer da próxima vez
Ao ver só esse teste falhar, não conte a suíte como verde nem repita a rodada às cegas. Leia a mensagem completa do teste em `fim-test.txt` e rode o teste sozinho para saber se a falha vem da mudança ou já existia. Diga ao usuário que ele falha.
