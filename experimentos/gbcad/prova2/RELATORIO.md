# Prova 2: do STEP até a tensão

30/12/2026. PC: AMD Ryzen 7 4800H. Netgen 6.2.2608 (OpenCASCADE 7.8.1) e CalculiX 2.24 oficial para Windows, com o solucionador SPOOLES.

**Situação: a cadeia funciona e bate com a conta fechada. Falta a comparação com o SolidWorks**, que depende de uma peça em STEP com o
estudo linear dela. O PrePoMax, previsto no plano, também não foi rodado.

## Resultado

| Pergunta do plano | Medido | Passou |
|---|---|---|
| O nome da face sobrevive do navegador até a malha? | Sim, nas 96 peças da prova 1: 1.019 faces, na mesma ordem. Área e volume a até 0,16 % | Sim |
| Deslocamento até 2 % | Viga: 0,8 %. Tubo: 0,02 % | Sim, contra a conta fechada |
| Tensão até 5 % | Viga: 0,02 %. Tubo: 0,1 %. Placa com furo: 2,6 % | Sim, contra a conta fechada |
| Reação igual à carga | Diferença abaixo de 0,0001 % nas quatro peças | Sim |
| Diferença para o SolidWorks Simulation | Não medida | **Pendente** |
| A Bancada do programa aceita o resultado? | Sim, sem mudar nada nela | Sim, com um achado abaixo |

As peças são quatro: viga em balanço, placa com furo, tubo com pressão e um suporte com filete e dois furos. O suporte não tem conta
fechada, e nele só foram conferidos o equilíbrio e os nomes.

- **Viga:** a diferença de 0,8 % na flecha não some ao refinar (0,74 % na malha mais fina). É coerente com o engaste do modelo, que trava
  também a largura, o que a conta de viga não faz.
- **Placa:** a média da tensão na espessura dá 317 MPa, contra 314 da fórmula plana (1 %). No meio da espessura ela sobe a 324, e na face
  externa cai a 300.

## Defeitos que as conferências pegaram

Todos estavam no código da prova, e nenhum dava mensagem de erro. Por isso as conferências entram no contrato de dados.

| Defeito | Quem pegou | Regra que fica |
|---|---|---|
| O refino pedido no furo era ignorado: lado de 5,8 mm em vez de 1,5 | Resultado 8,6 % abaixo da conta | No Netgen, o tamanho por face vem antes de montar a geometria. A malha é medida e recusada se não obedecer |
| Pressão puxando em vez de empurrar | Conta do tubo com o sinal trocado | O volume calculado só pela superfície tem de dar o volume da peça |
| Reação diferente da carga | Soma das forças | O CalculiX imprime a reação somada à carga do próprio nó preso. É preciso descontar |
| O resultado traz um campo a mais, `ERROR` | A leitura quebrou | Ler só os campos conhecidos. Esse é um erro estimado por nó, útil para o teste de malha |

## Achados para o módulo

- **Faces divididas têm o mesmo nome** em 29 das 96 peças, e o Netgen as junta num conjunto só. O conjunto precisa de um identificador por
  face, além do nome.
- **"Oscila" com 0,2 % de diferença.** Na placa, o pico fica a 1,4 % da conta, mas a regra de convergência da Bancada responde "oscila",
  e o caso **não atende** ao que esta prova esperava. Malhas geradas do zero, sem relação entre si, oscilam mesmo. Falta decidir a partir
  de que variação isso importa.
- **A quina do engaste foi reconhecida**: a Bancada não aceitou o pico da viga como convergido, e está certa.
- **STEP e BREP** dão a mesma ordem de faces e resultados equivalentes.
- **PaStiX:** o README do pacote diz que o executável estático o traz, mas o programa responde que não está ligado. Fica para a prova 3.
- **Memória:** o CalculiX reserva perto de 670 MB mesmo em modelo minúsculo.
- O caso de referência da Bancada só aceita as origens `sintetico` e `solidworks`. O módulo vai precisar de mais uma.

## Para repetir

Nesta pasta, com a prova 1 já instalada:

```powershell
uv venv --python 3.12 .venv
```

```powershell
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
```

O CalculiX vem de `https://www.dhondt.de/calculix_2.24_4win.zip` (46,5 MB; SHA-256
`8c22c627a2e134b988121a9028a4b0c20fa9aa834448c94040c5cefadee49905`). O `ccx_i4_static.exe` vai para `programas/calculix/`, que fica fora do
git.

Depois: `node gerar.mjs`, `node nomes_na_malha.mjs` e, com o Python da `.venv`, `nomes_na_malha.py`, `resumo.py` e `exportar.py`. Por fim,
`bancada.py`, com o Python do backend e a partir da pasta `backend`.
