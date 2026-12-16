---
slug: bash-spike-heredoc-exit-1
vezes: 32
ultima: 2026-12-16
---
## O que aconteceu
Em 2026-12-10, comandos Bash com `Exit code 1` misturavam `cd`, variáveis, `node` e heredoc `cat > arquivo <<'EOF'` numa mesma chamada: 09:07 e 09:08 (`scratchpad/spike-hooks`), 10:10 (`scratchpad/plano/t11.md`) e 10:13 (`scratchpad/rv`); em 12:52 (`terminal_ia_v2_titulo`) o harness recusou um heredoc longo com a mesma mensagem de 10:10; em 14:15 (`terminal_ia_v2_subagentes`, script Python em heredoc) e em 15:15 (`terminal_ia_v2_atalhos`, arquivo TypeScript em heredoc) a recusa se repetiu; em 15:56 (`scratchpad/chat`, arquivo `parte8.mts` em heredoc) a chamada saiu com `Exit code 2`, causa não registrada.
Em 10:45 e 10:55, chamadas encadeadas com `cd`, `grep`/`ls`, `;` e `| head` também saíram com `Exit code 1`; em 10:55 a primeira listagem apareceu e a segunda não, então a saída parcial enganava.
Em 11:15, dois comandos encadeados com `&&` e `;` (`ls`, `wc`, `sed -n`, `cat` em `scratchpad/grupos` e em `terminal_ia_v2_cpu`) saíram com `Exit code 2`; em 11:45, `wc -l` com `cat` e `tail` via `&&` e `;` (`scratchpad/atalhos`) saiu com `Exit code 1`.
Em 12:24, um comando Bash encadeado com `;` (`cd`, `rm -rf` com curinga em `Temp`, `cd`, `echo`) saiu com `Exit code 2`; a saída mostrou testes em falha e `EPERM` no PTY real, e a causa do `EPERM` não foi registrada.
Em 2026-12-15 21:04, `sed -n 55,121p mapa/medir.py && python - <<'EOF' ...` (leitura de `mapa/dados.js` em heredoc) saiu com `Exit code 1`, causa não registrada.
Em 2026-12-15 21:25, comando com `git config`, `cat .gitattributes` e um `for f in ...` em `.superpowers/worktrees/v2-mapa` saiu com `Exit code 1` e `eval: line 1: unexpected EOF while looking for matching ')'` (parêntese sem par no comando).
Em 2026-12-15 22:40, `cat > .../mapa-b/novo-sintaxe.txt <<'EOF'` seguido de `cp`, `node --test` e `grep -E "^(...` em `.superpowers/worktrees/v2-mapa` saiu com `Exit code 2` e `eval: line 27: syntax error near unexpected token '('`; o heredoc e os comandos seguintes iam na mesma chamada.
Em 2026-12-15 22:45, `python - <<'EOF'` editando `.superpowers/ferramentas/mapa-b/fria.mts` (`s.replace` de `AREAS.sintaxe!`) saiu com `Exit code 1` e só a saída de um grep de `fria.mts`; causa não registrada. Edite esse arquivo com Edit.
Em 2026-12-15 22:52, `cp` seguido de `node -e '...'` multilinha (editando `test/sintaxe.test.ts` em `.superpowers/worktrees/v2-mapa`) saiu com `Exit code 2` e `syntax error near unexpected token '('`; o script entre aspas simples com `(` e aspas internas quebrou o `eval` do Bash.
Em 2026-12-16 00:16, `node -e '...'` multilinha (lendo `sorteio.cj...` em `scratchpad/revisao-t5/meu`) saiu com `Exit code 2` e `unexpected EOF while looking for matching '"'`; aspas internas no script entre aspas simples.
Em 2026-12-16 01:28 e 01:32, `cat > mut-abertos.json <<'E'` (em `.superpowers/ferramentas/mapa-a`) e `cat > $T/teste-pty.py <<'E'` (em `.superpowers/worktrees/v2-mapa`), ambos com `cd` na mesma chamada, saíram com `Exit code 1`; no segundo a saída mostrou testes passando (21 pass, 0 fail), causa não registrada.
Em 2026-12-16 04:39, `cat > $SC/meu/mut5.mjs <<'EOF'` (em `scratchpad/revisao-t5`) seguido de execução na mesma chamada saiu com `Exit code 1`; a saída mostrou testes com `fail 1` e um erro em `mut5.mjs:15` (erro do próprio script, causa exata não registrada).
Em 2026-12-16 09:43, `cat > "$D/veloz.mjs" <<'EOF'` (em `scratchpad/loteb`) com a execução na mesma chamada saiu com `Exit code 1`; a saída trazia medianas de gravação (causa não registrada).
Em 2026-12-16 10:20 e 10:24, três chamadas com `Exit code 1` e saída aparentemente boa: `mkdir -p` e `cd` em `worktrees/v2-correcoes-b` com um script `.ts` (`t-queda3.ts`) na mesma chamada; `mkdir`, `cd` e `cp` de arquivos `e2e` para `scratchpad/lote-a/r1` com execução; e `cd` seguido de `python - <<'EOF'` editando `test/tela/rolagem.cjs`. Causa não registrada.
Em 2026-12-16 10:45, `cat > $R/rodada1.md <<'EOF'` (em `scratchpad/lote-a/r1`) com `R=` e outros comandos na mesma chamada saiu com `Exit code 1`; a saída trazia linhas de roteiros E2E, causa não registrada.
Em 2026-12-16 11:07, `ls -d $S && cat > ...` (heredoc, em `scratchpad/loteb` e `worktrees/v2-correcoes-b`) com a execução na mesma chamada saiu com `Exit code 2`; a saída trazia medições de CPU, causa não registrada.
Em 2026-12-16 12:00, `cat > nsis-sim.cjs <<'EOF'` (em `scratchpad/e2e`) com a execução na mesma chamada saiu com `Exit code 1`; a saída trazia contagens de quedas de um laço, causa não registrada.
Em 2026-12-16 12:22, `cd` e `rm -rf wer/b?` seguidos de `node - <<'EOF'` (em `scratchpad/e2e`) na mesma chamada saíram com `Exit code 1`; a saída mostrou rodadas com ícones e `quit em 3.7s`, causa não registrada.
Em 2026-12-16 12:43, `cd` em `worktrees/v2-clis`, `ls "$S" | head` e `cat >> "$S/e1.mjs" <<'EOF'` com a execução na mesma chamada saíram com `Exit code 1`; o erro apontou `e1.mjs:5` (`for (const [a, b] of pares)`, erro do próprio script, causa exata não registrada).

## Causa
Causa não registrada nos casos de 09:07, 09:08, 10:45, 10:55, 11:15 e 11:45: o diário guarda o comando sem quebras de linha e não mostra o erro completo.
Nos casos de 10:10 e 12:52, o erro registrado diz que o comando era longo demais para o shell do Windows de uma vez, e que também não cabe em pedaços.
No caso de 10:13, o stack aponta `ERR_HTTP_HEADERS_SENT` em `node:_http_server`: o script de servidor escreveu headers duas vezes.

## O que fazer da próxima vez
Ao rodar script multilinha ou comando longo pelo Bash, grave o arquivo com Write fora de `/tmp` e execute `node <arquivo>` em comando separado.
Confira o exit code de cada passo antes de ler a saída; não trate a saída de um comando com exit code diferente de 0 como resultado válido.
Vale também para comandos encadeados com `;` ou `|`: rode um `ls` por caminho ou use Glob para checar que cada pasta existe.
Se o erro vier do próprio script (como `ERR_HTTP_HEADERS_SENT`), corrija o script e rode de novo; não reescreva o heredoc às cegas.
