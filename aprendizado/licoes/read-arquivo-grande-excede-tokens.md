---
slug: read-arquivo-grande-excede-tokens
vezes: 2
ultima: 2026-12-11
---
## O que aconteceu
- 2026-12-10 18:10: `Read` em `C:\GitHub\terminal_ia_v2_cpu\.superpowers\review-2991bcb..f30d616.diff` falhou com "File content (34259 tokens) exceeds maximum allowed tokens (25000)".
- 2026-12-11 09:01: `Read` em `C:\GitHub\terminal_ia_v2_atalhos\.superpowers\review-a9800d8..2beb4e9.diff` falhou com o mesmo erro (29964 tokens).
- Nos dois casos o arquivo era um diff de revisão, lido inteiro, sem `offset` nem `limit`.

## Causa
O `Read` tem teto de 25000 tokens por chamada. Diffs de revisão de etapas grandes passam desse teto. A causa é ler o arquivo inteiro. Não há erro de caminho nem de permissão.

## O que fazer da próxima vez
- Antes de abrir um `.diff` ou relatório grande, pegue o tamanho com `wc -l` pelo Bash.
- Leia em partes com `Read` usando `offset` e `limit`, por exemplo 300 linhas por vez.
- Para achar um trecho, use `Grep` com `output_mode: "content"` e `-n` no arquivo, e leia só a região encontrada.
- Não repita o `Read` do arquivo inteiro depois do erro.
