---
slug: scratchpad-apagado-documento-perdido
vezes: 1
ultima: 2026-12-15
---
## O que aconteceu
Em 2026-12-15 14:23, um comando em Bash que lia e gravava no scratchpad (`AppData\Local\Temp\claude\s\...\scratchpad\replay-grade`) falhou com exit 1 e `Cannot find module` apontando para essa pasta. Segundo o usuário, uma limpeza do Temp apagou o scratchpad no meio do trabalho; documentos que só existiam lá (spec, plano) tiveram de ser refeitos a partir do histórico.

## Causa
O scratchpad fica em Temp e pode ser apagado por limpeza do sistema; o diário só mostra o erro de módulo ausente.

## O que fazer da próxima vez
- Documento que precisa durar (spec, plano, relatório) grave em pasta do projeto, como `.superpowers/documentos/`, e não só no scratchpad.
- Use o scratchpad apenas para temporários descartáveis.
- Se aparecer `No such file or directory` ou `Cannot find module` em caminho do scratchpad, confira se a pasta ainda existe antes de reexecutar.
