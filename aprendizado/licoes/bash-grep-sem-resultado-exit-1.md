---
slug: bash-grep-sem-resultado-exit-1
vezes: 23
ultima: 2026-12-16
---
## O que aconteceu
Em 2026-12-10, três comandos Bash encadeados (`;` e `|`) terminaram com `Exit code 1` depois de imprimir a saída esperada: 10:45 (`grep -n -i "evento" src/main/db.ts | head -20` seguido de outros comandos), 11:26 (`git diff src/renderer/app.css | grep "^-" | head -70; for c in ...`) e 14:00 (`sed -n '/ACOES/,/^\]/p' src/shared/atalhos.ts ...; for b in ...; echo ...`).
Repetiu às 15:36, 15:37 e 15:38, com `S=...; cat > ...; ...` ou `ls ...; ...`, sempre com a saída útil já impressa.
Em 17:35 e 17:42 o mesmo padrão voltou: um `cp ... && ... diff` terminou com `Exit code 1` e a saída mostrava a diferença pedida.
Em 18:52 um `ls -la run-*.log && for f in ...` terminou com `Exit code 1` depois de listar os logs e imprimir o conteúdo.
Em 2026-12-11 10:05 um `cd ... && ls; test -f CLAUDE.md && grep ...` terminou com `Exit code 1` depois de o `ls` listar a pasta; o `test -f` não achou CLAUDE.md (ausente na listagem), então o `&&` parou antes do grep.
Em 2026-12-15 18:22 um `cd ... && cat src/shared/git.ts; cat ...| head -30; grep -n "git" ...` terminou com `Exit code 2` depois de imprimir os arquivos (causa não registrada; o grep devolve 2 com caminho inexistente).
Em 2026-12-15 19:21 um `cd ...; sed -n 1,200p scripts/build.mjs | grep -n "export\|outdir..." | head -20; ls; ...` terminou com `Exit code 1` depois de imprimir as linhas pedidas (causa não registrada).
Em 2026-12-15 22:53 `bash ../../ferramentas/mapa-b/linhas.sh renderer/componentes/markdown-trechos.ts renderer/componentes` (em `.superpowers/worktrees/v2-mapa`) terminou com `Exit code 2` depois de imprimir as linhas por arquivo (causa não registrada).
Em 2026-12-16 01:23 e 01:29, `sed -i '...'` (em `.superpowers/worktrees/v2-mapa-telas` e `.superpowers/ferramentas/mapa-a`) terminou com `Exit code 1` e a saída já mostrava as linhas pedidas (causa não registrada).
Em 2026-12-16 03:11 um `cd ...v2-redesenho && S=... echo "-- anterior:"; grep ...` terminou com `Exit code 1` e a saída já trazia os resultados de testes de desempenho comparados (causa não registrada).
Em 2026-12-16 04:38, um `cd ...v2-mapa && git add src/renderer/arquivos/...` terminou com `Exit code 1` e a saída já trazia o resumo das mudanças (causa não registrada).
Em 2026-12-16 06:35, um `cd ...mapa-d2 && cut -c1-170 mut-servico-2.txt | grep -v "^$" | tail ...; W=...` terminou com `Exit code 2` e a saída já trazia o resultado das mutações (causa não registrada).
Em 2026-12-16 09:14, um `grep -rn` em `.superpowers/worktrees/v2-correcoes-b` terminou com `Exit code 1` e a saída já trazia as linhas achadas (causa não registrada).
Em 2026-12-16 09:37, um laço `for ... grep -q` esperando `fim-test.txt` terminou com `Exit code 1`; a saída mostrava `tests 1829`, `pass 1827`, `fail 1` (teste "PTY real: shim .cmd com aspas ou %"), e o exit 1 refletia o teste em falha.
Em 2026-12-16 10:10 a 10:17, quatro casos iguais (Get-CimInstance no PowerShell, `grep -n` em cadeia, e dois testes de queda de rede com `docker unpause`/`sed`) terminaram com `Exit code` 1 ou 2 e a saída esperada já impressa (causa não registrada).
Em 2026-12-16 13:27, um `stat -c ...` sobre vários arquivos do scratchpad (`lote-a/r2`) terminou com `Exit code 1` e a saída já listava as datas (causa não registrada; provavelmente algum glob sem arquivo).
Em 2026-12-16 17:34 e 17:35, `sleep 110; ...; grep -E "^==|^fim|codigo|falh|FALH" telas3.txt; cat mutj.txt ...` (scratchpad `et2`) terminou com `Exit code 1` e a saída já trazia os resultados das telas (causa não registrada).

## Causa
Causa não registrada no diário. O exit code de uma cadeia é o do último comando executado; `grep` sem correspondência e `diff` com diferenças também devolvem 1, mesmo com a saída útil impressa.

## O que fazer da próxima vez
Leia a saída antes de tratar `Exit code` (1 ou 2) como falha. Se o resultado esperado estiver nela, não refaça o comando inteiro. Para checar presença ou diferença, rode em separado e mostre o código, por exemplo `grep -c PADRAO arquivo; echo "exit=$?"`, e confira cada passo do encadeado.
