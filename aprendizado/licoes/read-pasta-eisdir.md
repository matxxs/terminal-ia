---
slug: read-pasta-eisdir
vezes: 1
ultima: 2026-12-11
---
## O que aconteceu
Em 2026-12-11 12:26, uma chamada de Read apontou para uma pasta (`scratchpad\git\shots`) e falhou com `EISDIR: illegal operation on a directory`.

## Causa
A ferramenta Read só lê arquivos. Uma pasta não é arquivo, então o sistema recusa a leitura.

## O que fazer da próxima vez
- Para listar o que há dentro de uma pasta, use Glob com um padrão como `pasta/*` ou `pasta/**/*`, não Read.
- Depois de listar, use Read no arquivo específico que interessa.
