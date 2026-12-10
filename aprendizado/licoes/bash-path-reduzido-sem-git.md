---
slug: bash-path-reduzido-sem-git
vezes: 6
ultima: 2026-12-10
---
## O que aconteceu
Em 2026-12-10, três comandos Bash falharam com `command not found` para `tail`, `grep` e `bash` (16:56, 16:57 e 17:04, em `aprendizado/diario/2026-12-10.md`). No item das 16:56 o comando havia feito `export PATH=` só com Node e Windows, e o `git` também deixou de ser achado no mesmo fluxo.

Em 2026-12-10, às 17:32, o mesmo comando PowerShell (`node --test test/cpu-leitor.test.ts` precedido de `$env:PATH = 'C:\Program Files\nodejs;C:\Windows\System32;C:\Windows'`) falhou duas vezes com `Exit code 1`, nos itens das 17:32 do diário. O texto da saída não foi registrado.

Em 2026-12-10, às 17:41, um comando PowerShell com `$env:PATH = "C:\Program Files\nodejs;C:\Windows\System32;C:\Windows"` solto terminou com `Exit code 1` e a saída registrada mostra `where exit=1`; a causa exata não aparece no item. Às 17:49, o mesmo padrão (`$env:PATH='C:\Program Files\nodejs;C:\Windows\System32;C:\Windows'` solto, seguido de um teste do medidor) terminou com `Exit code 1` e `AssertionError` de comparação de valores; a saída não mostra erro de PATH, então a causa não está registrada.

## Causa
O PATH foi sobrescrito e ficou sem `/usr/bin`, onde estão `bash`, `grep` e `tail`. No item das 16:57 e nos das 17:32 a causa não aparece no texto (causa não registrada); o padrão de PATH reduzido é o mesmo dos outros dois.

## O que fazer da próxima vez
- Para rodar um comando que precisa de PATH reduzido (ex.: `npm test`), mude o PATH só nesse comando, sem `export PATH=` solto na sessão.
- Chame `git` e `bash` antes ou fora desse comando, não dentro dele.
- No PowerShell, `$env:PATH = ...` solto na sessão tem o mesmo efeito; defina-o só dentro do comando que precisa.
- Se `grep`, `tail` ou `bash` não forem achados, confira o PATH com `echo $PATH` e restaure `/usr/bin` antes de repetir.
