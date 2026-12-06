# Desenhar seção — de onde vem cada número

Correção do defeito 8 (autorizada em 06/12/2026). O `docs/desenhar_secao.md` do original diz que
"área, centro e inércias saem do contorno pelo teorema de Green" e dá a entender que a tela mostra
esses valores. Na verdade, a tela usa dois motores, cada um para uma coisa:

| Onde aparece | Motor | Módulo | Grandezas |
|---|---|---|---|
| Cartões e tabela "Todas as propriedades" (modo Propriedades) | malha (elementos finitos) | `core/secao_desenhada.py` | A, massa, CG, I, W, Z, r, J, Cw, centro de cisalhamento |
| Catálogo de perfis ("Salvar no catálogo") | malha | `core/secao_desenhada.py` | as mesmas da tabela |
| Mapas e pontos de tensão (modo Análise) | malha | `core/secao_desenhada.py` | σ, τ, von Mises |
| Quadro "Pelo contorno", teste do desenho e bloco Seção desenhada do Montador | exato (contorno) | `core/esboco_regioes.py` | A, centroide, Ix, Iy, Ixy, I1, I2 |

Os dois motores dão quase os mesmos valores para A, CG e I. A malha pode ter um pequeno erro em
bordas curvas ou inclinadas. No Studio, cada valor tem um selo ("exato" ou "malha") e a tela de
Propriedades explica a diferença.
