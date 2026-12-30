# Prova 3: tamanho, tempo e memória

30/12/2026. **Começada, sem conclusão.** O PC estava em uso, com 2,4 GB de memória livre, então só rodaram modelos pequenos, com teto de
1,6 GB e 25 s.

Peça: o suporte da prova 2, em tetraedros de 10 nós. CalculiX 2.24, com 8 núcleos permitidos.

| Equações | Solucionador | Tempo | Pico de memória | Terminou |
|---|---|---|---|---|
| 54 mil | SPOOLES (direto) | 2,7 s | 1,3 GB | Sim |
| 54 mil | Iterativo, Cholesky incompleto | 8,2 s | 1,2 GB | Sim |
| 54 mil | Iterativo, escala da diagonal | 14,3 s | 1,2 GB | Sim |
| 138 mil | Iterativo, Cholesky incompleto | mais de 25 s | 1,5 GB até parar | Não |
| 138 mil | Iterativo, escala da diagonal | mais de 25 s | 1,5 GB até parar | Não |

- Os três chegaram ao mesmo resultado em 54 mil equações, com diferença de 0,01 % na maior tensão.
- Neste tamanho, o iterativo do CalculiX é de 3 a 5 vezes mais lento e quase não economiza memória. Cerca de 0,67 GB do pico já aparecem
  em modelo minúsculo.
- **A memória por fase ainda não vale.** O CalculiX só escreve o registro de tempos em tempos, e os nomes das fases em
  `resultados/tamanho.jsonl` saem atrasados. Só o tempo total e o pico total são confiáveis.
- O teto de memória e o de tempo funcionam: o programa é encerrado sozinho. O teto de tempo foi acionado nos dois casos de 138 mil. O de
  memória ainda não foi acionado em teste.

## Falta

- Modelos de 150 mil a 1 milhão de equações, com pelo menos 10 GB livres.
- PaStiX e PARDISO, que não vêm no executável estático.
- AMG, com a biblioteca AMGCL ou a pyamg, e os elementos alongados 1, 5, 10 e 20 vezes.
- Casca, navegador e VPS.
