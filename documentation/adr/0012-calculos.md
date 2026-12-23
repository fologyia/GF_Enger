# ADR 0012 — Cálculos: contas rápidas de qualquer assunto

Estado: decidido e implementado em 22/12/2026.

## Contexto

O usuário quer deixar de abrir o Excel em boa parte das contas. O primeiro desenho era uma mesa de
orçamento e lista de material. Ele corrigiu o rumo: tem de ser "um objeto genérico para fazer contas
rápidas", de engenharia ou não, "aproveitando a matriz de cálculo" para ver os estudos. Depois pediu que a
conta se monte já na forma bonita, com a fração, o expoente e a raiz aparecendo enquanto se digita.

## Decisão

- **Um caderno tem contas e estudos.** À esquerda, uma conta por linha, com o resultado ao lado. À direita, os
  estudos: um resultado contra um ou dois dados, em matriz e em curva. Um clique no resultado monta o estudo
  com os dois dados que mais pesam nele; um clique numa célula leva o caderno para aqueles valores.
- **A conta é feita no navegador** (`frontend/src/lib/calculo/`), a cada tecla. O servidor só guarda o caderno
  (`app/modules/calculos/`), um arquivo por caderno em `data_dir/cadernos/<conta>/`. Não há tabela nova no banco.
- **O texto é a conta; a forma bonita é o desenho dele** (`bonita.ts`). Cada peça do desenho sabe de que letras
  veio. Quem digita é um campo de texto comum, invisível por cima: acento, colar e leitor de tela funcionam.
  Disso sai a regra principal: **digitar como no Excel dá a mesma conta do Excel**. `100/2*5` é 250, mesmo com
  a barra desenhada. Quem vai até uma parte da fração pelas setas, pelo clique ou pelos botões fica nela.
- **A linha se guarda numa escrita só** (ponto nos decimais, nomes de função em português) e aparece na língua
  da tela.
- **Unidade é opcional e conferida.** `3 m + 2 kg` é erro; `t × R$/kg` converte. Moeda acompanha o número e não
  se converte (decisão do usuário). Contagem (peças, meses) é só o nome ao lado do número.
- **Porcentagem como se fala:** `R$ 350 − 15%` tira 15%. Várias seguidas são todas do mesmo valor, para
  `Custo/(1 − 12% − 9% − 20%)` dar o preço certo; entre parênteses, uma depois da outra.
- **O estudo refaz a conta de verdade em cada célula**, sem aproximar. O caderno é montado uma vez e só o que
  depende dos dados que variam roda de novo (`variar`, em `caderno.ts`).

- **Tabela tem uma fórmula por coluna, com nome.** O valor digitado por cima vale, mas fica marcado. Trocar um nome
  atualiza quem o usa.
- **Entra e sai em Excel com fórmula.** Quem escreve e lê as fórmulas é o navegador, que tem o motor; o servidor só
  monta e abre o arquivo. Ao abrir, cada resultado é comparado com o que o Excel tinha guardado, e a tela mostra o que
  ficou diferente, o que entrou como valor e os erros que a planilha já trazia.

## Consequências

- Função nova: o nome em `funcoes.ts`, a conta em `prontas/` e um exemplo do Excel em `motor-de-calculo.test.ts`.
- Os testes comparam com duas planilhas calculadas pelo Excel e com os exemplos da ajuda da Microsoft.
- Uma tela pode usar a largura toda (`inteira`, em `registro.ts`), sem explorador nem abas.
- O caderno não é documento de projeto: não entra em revisão, memorial nem em Continuar.
