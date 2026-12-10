# Medidor de consumo em cada pasta

Data: 2026-12-10. Aprovado pelo usuário no chat ("sim, pode construir o medidor").

Pedido: "nas pastas aumente a borda lateral, e essa borda vai indicar o nível de consumo de cada pasta, e no meio da borda
colocar o percentual, pois hoje em dia temos computadores que consomem muita RAM e CPU e precisamos de algo de fácil
identificação".

## O que o usuário vê

```
PROJETOS (PASTAS)
|▓▓▓▓▓▓|
|▓ 62% | aurora-studio          4     cheia e vermelha: pesado
|▓▓▓▓▓▓| RAM 3,4 GB

|      |
|  8%  | api-pedidos            1     quase vazia: leve
|▁▁▁▁▁▁| RAM 620 MB

|        site-novo              0     nada aberto: fica como hoje
-----------------------------------
Computador: CPU 71% · RAM 84%
```

1. **Borda-medidor:** na linha de cada pasta com terminal vivo, a borda da esquerda vira um bloco estreito que enche de baixo
   para cima conforme a CPU que os terminais dela usam, com o percentual no meio. Normal abaixo de 30%, atenção de 30% a 59%,
   alto a partir de 60%. A altura e o número dizem o nível também sem a cor.
2. **RAM embaixo do nome**, em MB ou GB, no formato do Brasil ("620 MB", "3,4 GB"). Atenção a partir de 25% da memória do
   computador, alto a partir de 50%.
3. **Pasta sem terminal vivo:** a linha fica como hoje.
4. **Linha "Computador"** no fim da lista de pastas: CPU e RAM do computador inteiro, para saber se o peso vem de outro programa.
5. **Detalhe por terminal:** passar o mouse ou pôr o foco no medidor mostra cada terminal da pasta, por exemplo "Claude - Login:
   48% · 2,1 GB". Leitor de tela ouve a pasta, a CPU com o nível e a RAM.
6. **Menu recolhido:** o medidor com o percentual fica no lugar do ícone; a RAM aparece só no detalhe.
7. **Caixinha:** a de hoje, em Configurações, passa a se chamar "Mostrar consumo de CPU e RAM", com a descrição "Aparece na
   barra de baixo e em cada pasta do menu." Desligada, nada disso aparece e nada é medido.

## Regras

- **O que conta:** cada terminal soma o próprio processo e todos os que ele abriu, como hoje na CPU. RAM é a memória
  privada em uso de cada processo, a mesma da coluna "Memória" do Gerenciador de Tarefas. O percentual é do computador
  inteiro: 100% são todos os núcleos ocupados.
- **De onde vem:** a mesma leitura que já mede a CPU a cada 3 s, sem programa novo nem consulta a mais por terminal. O total do
  computador também sai dela ou de uma chamada barata do Windows.
- **Números que não pulam:** o que aparece acompanha a média das últimas leituras, para dar para ler. O medidor anda suave e
  sem animação quando o Windows pede menos movimento.
- **Coerência:** a soma das pastas bate com o que a barra de baixo mostra para a pasta aberta.
- **Medição:** liga e desliga pelas regras de hoje (caixinha, janela visível, algum terminal vivo). Sem terminal vivo, a linha
  "Computador" fica parada no último valor ou some; nunca mostra um número velho como se fosse novo.
- **Lado a lado:** com dois projetos à vista, o menu mostra todos, e a barra de baixo segue a regra do lado em uso.
- A linha do menu não muda de altura enquanto mede, só quando a pasta ganha ou perde terminal vivo. Nada redimensiona os
  terminais.

## Pronto quando

1. Com terminais em duas pastas, uma ocupada e outra parada, dá para ver de relance qual pesa mais, em CPU e em RAM.
2. Com a caixinha desligada, o menu é o de hoje.
3. Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 12 temas
   (inclusive o número sobre a parte cheia e sobre a vazia), estado nunca só pela cor, `prefers-reduced-motion`, sem
   dependência nova.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
