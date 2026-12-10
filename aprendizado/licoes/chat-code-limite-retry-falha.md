---
slug: chat-code-limite-retry-falha
vezes: 1
ultima: 2026-12-10
---
## O que aconteceu
Em 2026-12-10, às 19:55, o teste `test/chat-code` falhou duas vezes com o mesmo registro (`Exit code 1`), na pasta `C:\GitHub\terminal_ia_v2_titulo`, rodado por PowerShell com `node --test --test-force-exit test/chat-code`. A falha afirma que o limite curto de tentativas deveria valer só para tentativas sem conexão, contadas desde a primeira tentativa sem conexão, e que deveria voltar ao limite do pedido inteiro quando o pedido avança.

## Causa
Causa não registrada. O diário mostra só o comportamento esperado e o teste que falhou; não traz o trecho de código nem a saída completa do erro.

## O que fazer da próxima vez
- Ao o teste `test/chat-code` falhar no limite curto de tentativas, confirme no código de `src/main/chat/` que só as tentativas sem conexão usam o limite curto; erro do servidor, login e queda seguem o limite do pedido inteiro.
- Antes de corrigir, leia a saída completa do teste (sem cortar a linha) e registre a causa na próxima entrada do diário.
- Reexecute o teste inteiro depois da correção, não só o caso que falhou.
