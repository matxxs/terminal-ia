---
slug: node-top-level-await-timeout
vezes: 3
ultima: 2026-12-11
---
## O que aconteceu
Em 2026-12-10, às 11:17, `node` rodou `scratchpad/cpu/proto.ts` a partir de `/c/GitHub/terminal_ia_v2_cpu` e falhou com `ERR_UNSUPPORTED_ESM_URL_SCHEME`, porque o import usava caminho `C:/...` sem `file://`.
Em 2026-12-10, às 17:28, o mesmo erro `ERR_UNSUPPORTED_ESM_URL_SCHEME` voltou em `/c/GitHub/terminal_ia_v2_cpu` (registro em `aprendizado/diario/2026-12-10.md`); o texto do item está truncado e não mostra o caminho exato do import.
Em 2026-12-11, às 10:11, o `node` de um script gravado em `scratchpad/versao/derivados.ts` a partir de `/c/GitHub/terminal_ia_v2_versao` falhou de novo com `ERR_UNSUPPORTED_ESM_URL_SCHEME` (`aprendizado/diario/2026-12-11.md`); o texto do item também está truncado e não mostra o import exato.
Às 11:18, depois de trocar o caminho por `file:///`, o script estourou o `timeout` (exit 124, sinal 143) com o aviso `Detected unsettled top-level await` na linha 19 (`await prox()`); a linha `pronto?` nunca apareceu.

## Causa
A promessa aguardada com `await` de topo nunca resolveu, então o processo ficou pendente até o timeout. O erro de URL do caminho cru foi um problema separado, do próprio import ESM.

## O que fazer da próxima vez
Ao rodar script ESM com `await` de topo pelo Bash, use `timeout` e confirme que a promessa aguardada termina (resolve ou rejeita) antes de rodar.
Se aparecer `Detected unsettled top-level await` com exit 124, corrija a promessa (evento, listener ou limite interno) em vez de só aumentar o `timeout`.
Para importar módulo no Windows, use URL `file:///` (por exemplo com `pathToFileURL` do `node:url`), não caminho `C:/` cru.
