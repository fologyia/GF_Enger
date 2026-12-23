# ADR 0013 — Análise de peças: módulo e tela próprios

Estado: decidido e implementado em 23/12/2026, a pedido do usuário.

## Contexto

Os Resultados do SolidWorks eram uma ferramenta das Análises avançadas, na tela comum: explorador à
esquerda, inspetor à direita e painel embaixo. A peça em 3D ficava com 23 % da tela em 1920×960. O usuário
pediu "um módulo específico para ele, fora dessa aba", com tela própria, por ser "um serviço bem
independente", e "o melhor aproveitamento de tela possível".

## Decisão

- **Módulo `pecas`, com área própria** na tela de entrada. A liberação por conta é dele (ADR 0006), e a API fica
  em `/api/v1/part-analysis`. As contas continuam em `app/calculo/fea/`: nenhum número mudou.
- **A tela da área é a lista dos estudos**, de todos os projetos, com a figura da peça, e o lugar de soltar os
  arquivos. Soltar já abre a bancada.
- **A bancada é da peça.** O 3D fica no centro e recebe o espaço de todo painel recolhido. Os dados aparecem uma
  parte por vez, com as pendências contadas na faixa; os resultados ficam ao lado ou embaixo. O nome do estudo e as
  ações moram na barra do programa, sem uma segunda linha.
- **A peça é enquadrada pelo contorno dela** no espaço livre, e não pela caixa em volta (`justa`, em `palco.ts`):
  a escala e os botões não cobrem a peça na vista inteira.
- **O estudo aberto é da aba do navegador** (`aberto.ts`), salvo ou não. Só pergunta antes de trocar quando há o que perder.
- **Salvar não pede nada antes**: sem projeto aberto, cria um com o nome do estudo.

| Parte da tela com a peça em 3D | Antes | Tudo aberto | Sem os dados | Só a peça |
|---|---|---|---|---|
| 1920×960 | 22,7 % | 48,2 % | 65,2 % | 92,0 % |
| 2560×1300 | 26,8 % | 60,8 % | 73,6 % | 94,0 % |

## Consequências

- Uma conta liberada só para `analises` deixa de ver os Resultados do SolidWorks: precisa do módulo `pecas`.
- Os documentos não mudaram de tipo (`fea_study`, `fea_file`, `fea_template`): os estudos já salvos abrem na bancada.
- O endereço e o favorito antigos (`#ferramenta:analises/resultados_solidworks`) abrem no lugar novo (`MUDARAM`, em
  `stores/workspace.ts`). A API antiga (`/analysis/solidworks-results`) saiu.
- Parte nova dos dados: um item em `SECOES` e em `DONA` (`vista.ts`), o texto nos dois idiomas e o lugar em
  `parecer.ONDE`, que o Word cita.
- Ferramenta nova de peças: um item em `app/modules/pecas/modulo.py` e a tela em `modules/pecas/modulo.tsx`.
