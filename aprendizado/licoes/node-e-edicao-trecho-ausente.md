---
slug: node-e-edicao-trecho-ausente
vezes: 6
ultima: 2026-12-11
---
## O que aconteceu
Edições de arquivo feitas por `node -e` com asserção do trecho a trocar falharam cinco vezes no diário de 2026-12-10 (17:35, 18:44, 18:55, 18:57 e 22:18), com exit 1: `nao achou: timeout`, `marcas`, `nao achei (ou repetido)`, `a` e `NAO ACHOU OU REPETIDO` (22:18, três arquivos de `terminal_ia_v2_subagentes`). Em 2026-12-11 10:08, um `node -` com heredoc em `terminal_ia_v2_versao` deu `NAO ACHOU (0)` em `test/temas-estado.test.ts`: o trecho não existia no arquivo. Em cada caso a asserção deu throw antes da troca, então o arquivo não foi alterado por aquele script.

## Causa
O trecho buscado não batia com o conteúdo do arquivo (ausente ou repetido). O diário não registra por que o texto não bateu.

## O que fazer da próxima vez
- Antes de trocar texto, leia o trecho com Read e faça a troca com Edit; o Edit exige Read prévio.
- Se a asserção falhar, não reexecute o mesmo script: confira a presença do trecho com `grep -c PADRAO arquivo; echo "exit=$?"`.
- Para script multilinha, grave-o com Write fora de `/tmp` e rode em comando separado (ver bash-spike-heredoc-exit-1).
