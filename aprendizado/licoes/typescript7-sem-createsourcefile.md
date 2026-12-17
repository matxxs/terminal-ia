---
slug: typescript7-sem-createsourcefile
vezes: 2
ultima: 2026-12-16
---
## O que aconteceu
Em 2026-12-15 21:04, `node -e "const t=require('typescript');console.log(t.version, typeof t.createSourceFile)"` imprimiu `7.0.2 undefined` e a chamada saiu com `Exit code 1` (o diário mostra o comando seguido de `sed` em `mapa/medir.py`).
Em 2026-12-16 04:49, um `literais.cjs` no scratchpad fez `require('C:/GitHub/terminal_ia/node_modules/typescript')` e falhou com `Cannot find module` (`Exit code 1`); causa não registrada (o pacote não estava nesse caminho).

## Causa
O TypeScript 7 instalado no projeto não expõe `createSourceFile` em `require('typescript')`.

## O que fazer da próxima vez
Para ler o código TypeScript por script, não use `require('typescript').createSourceFile`. Use o exemplo `mapa/rotinas.mjs`, que importa a API síncrona `dist/api/sync/api.js` do pacote.
