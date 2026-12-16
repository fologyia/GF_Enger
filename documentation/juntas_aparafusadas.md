# Juntas aparafusadas

Ferramenta `juntas_aparafusadas` do módulo Elementos de máquinas. Implementa o capítulo 8 do Shigley
(`parafusos.pdf`, pp. 421–469) conforme `GBEnger_Especificacao_Juntas_Aparafusadas.pdf`.
Unidades internas: N, mm, MPa, N·mm.

## Onde está

| Camada | Arquivos |
|---|---|
| Contratos | `backend/app/schemas/juntas.py` (entrada `Junta`, saída `ResultadoDaJunta`, pedidos da API) |
| Motor puro (sem interface, sem I/O) | `backend/app/calculo/juntas/` — `catalogo` (tabelas 8-1, 8-2, 8-8, 8-17), `rigidez` (troncos de cone, empírico), `pretensao`, `axial` (separação, Fb/Fclamp), `grupo` (centroide, J, cisalhamento excêntrico), `fadiga`, `analise` (pipeline), `explorar` (capacidade, sensibilidade, dimensionamento inverso, transformação de esforços), `memorial`, `desenho` |
| API | `backend/app/modules/maquinas/juntas_api.py` — `/api/v1/machines/bolted-joints/{catalog,preview,loads/transform,capacity,sensitivity,sizing,report/{docx,csv},projects/...}` |
| Documento do projeto | tipo `bolted_joint` (guarda a junta, a conclusão, o registro técnico e a versão do motor) |
| Tela | `frontend/src/modules/maquinas/juntas/` |
| Testes | `backend/tests_studio/plataforma/test_juntas_aparafusadas.py` |

## Regras de honestidade do resultado

- Cada verificação sai `PASS`, `FAIL`, `NOT_APPLICABLE`, `NOT_EVALUATED` ou `OUT_OF_DOMAIN`.
- A conclusão é `APROVADO` só quando toda verificação obrigatória foi calculada e atendida. Dado que falta,
  fora de domínio ou sem carga dá `INCOMPLETO`; dado inválido ou grupo singular dá `BLOQUEADO`.
- Momentos fora do plano (Mx, My) deixam o contato unilateral como `NOT_EVALUATED` obrigatório: a junta nunca é aprovada.
- O dimensionamento inverso só chama de viável o que deu `APROVADO`.
- O fator de segurança requerido é aplicado uma vez por mecanismo (utilização = FS requerido ÷ FS).
- O memorial (Word e CSV) e a tela vêm do mesmo `ResultadoDaJunta`.

## Hipóteses principais

Parafusos idênticos; membros rígidos (sem alavanca nem flexão); distribuição elástica do cisalhamento
por J (carga transportada ao centroide); pré-carga com dispersão e perda (a mínima em serviço governa
separação, deslizamento e fadiga; a máxima governa prova e montagem); cisalhamento com Ssy = 0,577·Sp.

## Divergências encontradas no livro

- Exemplo 8-2: o livro imprime km = 2,62 MN/mm, mas a própria eq. 8-22 dá 2,658 MN/mm (+1,4 %). O teste confere
  a eq. 8-22 e o valor impresso com 2 % de tolerância; o empírico (2,61) bate.
- Exemplo 8-3: o texto diz Sp = 82 kpsi; a margem calculada só fecha com Sp = 85 kpsi (erro de impressão).
- Tabela 8-2, 5-44 UNF: At impresso 0,00880 pol²; a fórmula e a ANSI dão 0,00830. O catálogo usa 0,00830.

## Limitações (P2 não implementado)

Solver de contato unilateral e momentos fora do plano com abertura parcial; efeito de alavanca (prying);
métodos normativos completos (VDI 2230, EN 1993-1-8, AISC); parafusos de potência; gaxetas; efeitos térmicos;
planos de cisalhamento não equivalentes; arrancamento de rosca só para métrica ISO (UN fica fora do domínio).
Textos de verificação, hipóteses e avisos vêm do motor em português; a moldura da tela está em pt-BR e inglês.
A leitura automática de reações do modelo estrutural não foi ligada: os esforços entram à mão, ou pela
transformação `F_local = R·F_global`, `M_local = R·(M_global + r × F_global)`, com a origem anotada em cada caso.

## Relação com o "Grupo de parafusos sob carga excêntrica" (Cálculo de peças)

O caso rápido continua em Elementos de máquinas > Parafusos e roscas, com outro contrato (`Caso` do
original, sem pré-carga). Ele foi corrigido em dois pontos e aponta para esta ferramenta:

- A distribuição de tração agora vale para qualquer arranjo: com Σxy ≠ 0 (grupo sem simetria) os
  momentos Mx e My se acoplam. Antes só valia com eixos de simetria.
- O desenho deixou de ser um croqui fixo de 8 parafusos em círculo. Ele usa as coordenadas reais
  (círculo, filas e colunas ou coordenadas livres), numera os parafusos como a tabela de resultados
  e deixa editar `d_c`, `n`, `s_x`, `s_y` e as cargas no próprio desenho.

Diferenças que justificam manter os dois: o caso rápido compara a tração com a carga de prova sem
pré-carga e sem separação; esta ferramenta faz a junta completa (rigidez, pré-carga, separação,
esmagamento, fadiga, memorial e gravação no projeto).

## Parafuso de potência

Já existe em Elementos de máquinas > Freios, embreagens e fusos (`parafuso_potencia`). Reproduz o
exemplo 8-1 do Shigley (T_R = 26,18 N·m; T_L = 9,77 N·m; e = 0,311; σ_corpo = −10,39 e
τ = 6,07 MPa; flexão do filete 41,5 MPa; von Mises 48,7 MPa na raiz; τ_max = 27,3 MPa). Acrescentou-se o
estado de tensão combinado na raiz do primeiro filete (0,38·F) e as faixas das tabelas 8-4, 8-5 e 8-6
nas ajudas de campo.

## Contato unilateral (momento fora do plano)

`app/calculo/juntas/contato.py`: placa rígida sobre apoio que só comprime (Winkler unilateral) com parafusos
elásticos. δ = δ0 + a·x + b·y; Fb = Fi + kb·δ; p = máx(0, p0 − kc·δ), kc = n·km/A. Newton amortecido com malha
64×64. Valida contra a solução fechada em regime linear (teste) e fecha o equilíbrio (resíduo ≈ 1e-9).
Ativação na tela (grupo "Contato unilateral") com largura e altura do apoio. Resolvido para Fi nominal, mínima
e máxima: a nominal gera as forças por parafuso, a máxima a prova, a mínima a abertura. Sem as dimensões do apoio
ou sem convergência o caso continua NOT_EVALUATED (nunca aprovado). Limitações: membros rígidos (sem prying),
rigidez do apoio uniformizada na área, pressão média por célula.

Continuam fora: prying (chapa flexível), métodos normativos (VDI 2230, EN 1993-1-8, AISC), gaxetas e efeito
térmico.
