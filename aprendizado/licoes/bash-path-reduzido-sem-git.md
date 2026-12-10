---
slug: bash-path-reduzido-sem-git
vezes: 3
ultima: 2026-12-10
---
## O que aconteceu
Em 2026-12-10, três comandos Bash falharam com `command not found` para `tail`, `grep` e `bash` (16:56, 16:57 e 17:04, em `aprendizado/diario/2026-12-10.md`). No item das 16:56 o comando havia feito `export PATH=` só com Node e Windows, e o `git` também deixou de ser achado no mesmo fluxo.

## Causa
O PATH foi sobrescrito e ficou sem `/usr/bin`, onde estão `bash`, `grep` e `tail`. No item das 16:57 a causa não aparece no texto; o padrão é o mesmo dos outros dois.

## O que fazer da próxima vez
- Para rodar um comando que precisa de PATH reduzido (ex.: `npm test`), mude o PATH só nesse comando, sem `export PATH=` solto na sessão.
- Chame `git` e `bash` antes ou fora desse comando, não dentro dele.
- Se `grep`, `tail` ou `bash` não forem achados, confira o PATH com `echo $PATH` e restaure `/usr/bin` antes de repetir.
