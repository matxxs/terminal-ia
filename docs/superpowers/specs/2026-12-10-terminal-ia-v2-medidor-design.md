# Medidor de consumo em cada pasta

Data: 2026-12-10. Aprovado pelo usuário no chat ("sim, pode construir o medidor").

Pedido: "nas pastas aumente a borda lateral, e essa borda vai indicar o nível de consumo de cada pasta, e no meio da borda
colocar o percentual, pois hoje em dia temos computadores que consomem muita RAM e CPU e precisamos de algo de fácil
identificação".

## O que o usuário vê

Revisto em 2026-12-10, depois da primeira versão: o usuário achou "muito poluído" (caixinha com moldura, segunda linha com a
RAM, ícone de alerta e linha "Computador" no menu) e escolheu a "opção 1": faixa com o número dentro, uma linha por pasta.

```
PROJETOS (PASTAS)
 ▐62%▌ aurora-studio        4     faixa cheia até 62%, vermelha
 ▐ 8%▌ api-pedidos          1     quase vazia, cinza
  🗀   site-novo            0     sem terminal vivo: ícone de pasta, como hoje
 ▐37%▌ relatorios           2     amarela
```

1. **Faixa-medidor:** na linha de cada pasta com terminal vivo, uma faixa vertical fica no lugar do ícone da pasta, sem
   moldura, com a altura da linha. A parte cheia sobe de baixo para cima conforme a CPU que os terminais da pasta usam, e o
   percentual fica no meio da faixa. Cinza discreto abaixo de 30%, amarelo de 30% a 59%, vermelho a partir de 60%, em tons
   suaves. A altura da parte cheia e o número dizem o nível também sem a cor.
2. **Uma linha por pasta**, com a mesma altura de hoje: nada embaixo do nome, nenhum ícone de alerta.
3. **Pasta sem terminal vivo:** a linha fica como hoje.
4. **"Computador" na barra de baixo**, à direita: "Computador: CPU 71% · RAM 84%" (em janela estreita, "CPU 71% · RAM 84%"),
   para saber se o peso vem de outro programa. A lista de CPU por IA do projeto aberto, que a barra mostra hoje, vira a dica
   desse texto.
5. **Detalhe por terminal:** passar o mouse ou pôr o foco na faixa mostra a RAM da pasta e cada terminal dela, por exemplo
   "Claude - Login: 48% · 2,1 GB". RAM em MB ou GB no formato do Brasil ("620 MB", "3,4 GB"), com "alto" a partir de 50% da
   memória do computador e "atenção" a partir de 25%, só no texto. Leitor de tela ouve a pasta, a CPU com o nível e a RAM.
6. **Menu recolhido:** a faixa fica no lugar do ícone; se "100%" não couber, o "%" sai e o detalhe continua dizendo tudo.
7. **Duas caixinhas em Configurações** (pedido do usuário: "coloque via parâmetros também para aparecer essa CPU"), cada uma
   independente da outra:
   - "Mostrar consumo nas pastas do menu": a faixa e o detalhe de cada pasta.
   - "Mostrar consumo na barra de baixo": o "Computador" e a dica de CPU por IA (é a caixa de hoje, com outro nome).
   Quem já tinha marcado a caixa de hoje fica com as duas marcadas; quem não tinha, com as duas desmarcadas, como hoje.
   Com as duas desmarcadas, nada aparece e nada é medido; com uma só, mede e mostra só aquela parte. Ficam juntas, no
   mesmo lugar da caixa de hoje (que depois vai para "Parâmetros", quando Configurações ganhar o menu de dentro).

## Regras

- **O que conta:** cada terminal soma o próprio processo e todos os que ele abriu, como hoje na CPU. RAM é a memória
  privada em uso de cada processo, a mesma da coluna "Memória" do Gerenciador de Tarefas. O percentual é do computador
  inteiro: 100% são todos os núcleos ocupados.
- **De onde vem:** a mesma leitura que já mede a CPU a cada 3 s, sem programa novo nem consulta a mais por terminal. O total do
  computador também sai dela ou de uma chamada barata do Windows.
- **Números que não pulam:** o que aparece acompanha a média das últimas leituras, para dar para ler. O medidor anda suave e
  sem animação quando o Windows pede menos movimento.
- **Coerência:** a faixa da pasta aberta bate com a soma da dica de CPU por IA da barra de baixo.
- **Medição:** liga e desliga pelas regras de hoje (alguma das duas caixinhas marcada, janela visível, algum terminal vivo). Sem terminal vivo, o
  "Computador" da barra de baixo fica parado no último valor ou some; nunca mostra um número velho como se fosse novo.
- **Lado a lado:** com dois projetos à vista, o menu mostra todos, e a dica da barra de baixo segue a regra do lado em uso.
- A linha do menu nunca muda de altura por causa do medidor. Nada redimensiona os terminais.

## Pronto quando

1. Com terminais em duas pastas, uma ocupada e outra parada, dá para ver de relance qual pesa mais em CPU, e a RAM de cada
   uma aparece passando o mouse ou com o foco.
2. Com as duas caixinhas desmarcadas, o menu e a barra de baixo são os de hoje; com uma só, só aquela parte aparece.
3. Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 12 temas
   (inclusive o número sobre a parte cheia e sobre a vazia), estado nunca só pela cor, `prefers-reduced-motion`, sem
   dependência nova.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
