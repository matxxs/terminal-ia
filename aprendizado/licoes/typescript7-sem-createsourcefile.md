---
slug: typescript7-sem-createsourcefile
vezes: 1
ultima: 2026-12-15
---
## O que aconteceu
Em 2026-12-15 21:04, `node -e "const t=require('typescript');console.log(t.version, typeof t.createSourceFile)"` imprimiu `7.0.2 undefined` e a chamada saiu com `Exit code 1` (o diário mostra o comando seguido de `sed` em `mapa/medir.py`).

## Causa
O TypeScript 7 instalado no projeto não expõe `createSourceFile` em `require('typescript')`.

## O que fazer da próxima vez
Para ler o código TypeScript por script, não use `require('typescript').createSourceFile`. Use o exemplo `mapa/rotinas.mjs`, que importa a API síncrona `dist/api/sync/api.js` do pacote.
