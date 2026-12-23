# Resultados do SolidWorks

Módulo **Análise de peças**, com área e tela próprias (ADR 0013). Lê o que o Simulation exporta, mostra
as tensões na peça em 3D, verifica e emite o memorial em Word. O texto sai de regras fixas
(`interpretacao.py`): os mesmos dados geram sempre o mesmo memorial.

## A bancada

A tela da área recebe os arquivos soltos (CSV, STL, `.zip` ou a pasta inteira da macro) e lista os estudos
guardados de todos os projetos, com a figura da peça, o parecer e o uso (`GET /part-analysis/studies`).

O estudo abre na **bancada** (`frontend/src/modules/pecas/Bancada.tsx`):

- **A peça em 3D fica no centro** e recebe todo espaço que um painel solta. Os controles pairam sobre ela.
- **Os dados ficam à esquerda, uma parte por vez**: Arquivos, Escopo, Material, Cargas, Critérios, Medições e
  Memorial. A faixa mostra quantas pendências cada parte tem; clicar na parte aberta recolhe o painel.
- **Os resultados ficam ao lado ou embaixo** da peça. As divisórias se arrastam, e dois cliques voltam ao tamanho
  de fábrica. O arranjo fica guardado no navegador (`vista.ts`).
- **O nome do estudo, o parecer e as ações** (salvar, Word e o menu "Mais ações") vão na barra do programa.
- Atalhos: Ctrl+S salva, Ctrl+B recolhe os dados, Ctrl+J os resultados, Ctrl+Shift+M deixa só a peça, F ajusta a vista.
- Salvar sem projeto aberto cria um com o nome do estudo. Sem nome digitado, o estudo leva o do modelo do SolidWorks.
- O estudo aberto, salvo ou não, fica na aba do navegador (`aberto.ts`) e volta depois do F5.

## O que enviar

| Arquivo | Como sai do SolidWorks | O que libera |
|---|---|---|
| Pacote da macro | `exportar_resultados_fea.bas`, baixada na própria tela | Tudo abaixo, menos a deformação plástica |
| CSV de plotagem | Botão direito na plotagem › salvar; um por grandeza e etapa | O campo daquela grandeza |
| STL | Salvar como STL, com "Não converter dados de saída STL para espaço positivo" | A peça em 3D |
| Estudo de fadiga | Sai com a macro, ou CSV da plotagem de vida, dano ou fator de carga | A vida contra a exigida |
| `modelo_de_forcas.csv` | Preenchido à mão com a lista de forças do Simulation | Reações, contato e conectores |

Selecionar a **peça inteira** evita perder o pico. Na não linear, exportar o **pico e o alívio**.
A deformação plástica não aparece na API do Simulation: vai à mão, tipo "Plástica".

A macro só lê o estudo aberto. Ela grava uma pasta ao lado do modelo com o STL da malha, dois CSVs
por etapa (nós e elementos), o `-dados.csv` e o `diagnostico.txt`. No `-dados.csv` vão material e peças,
cargas com a curva de tempo, vínculos, contatos, opções e qualidade da malha, reações e conectores.
Os estudos de fadiga já calculados que usam o estudo aberto vão para a mesma pasta (`-fadiga.csv` e
`-dados.csv`). Desde a v5, rodada na aba da fadiga ela exporta também o estudo
associado, na mesma pasta; só sai a fadiga sozinha se esse estudo estiver sem resultados. Com vários estudos nos
eventos, sai o primeiro, e a macro avisa para rodar na aba dos outros.

No evento, o tipo de carga manda: com "totalmente reversível" o Simulation usa R = −1, e a razão que fica
guardada no evento (0,5, por exemplo) não entra na conta. O programa
avisa quando ela existe e não é −1 nem 0. Conferido numa cantoneira real em 22/12/2026.

O ponto mandado para a Análise de fadiga usa o ciclo do evento mesmo com a curva S-N ASME, que não sai do
SolidWorks: só a conferência na curva precisa dos pontos dela.

**Etapas.** Na não linear ela sugere `P`: os picos e alívios da curva da carga e alguns pontos da
primeira subida. Exportar todas as etapas só custa tempo.

**Situação.** A v1 rodou no SolidWorks (46 etapas em 854 s), e a superfície dela saía com rasgos: o
`GetConnectivity` do Simulation devolve triângulos errados. A v2 monta a superfície pelas faces livres
dos elementos e rodou inteira num estudo real (2 etapas em 28 s, sem erro). Pacote da v1 abre, com o
aviso de rasgos. A v3 acrescentou a fadiga. A v4 leu a fadiga de uma peça real
(9.282 nós das faces, com os extremos batendo com os do modelo). A v5, que exporta tudo também pela aba da
fadiga, foi compilada e simulada, mas ainda não rodou no SolidWorks.

**Defeitos da API contornados no leitor:** `GetStress` repete TXZ no lugar de TYZ (TYZ volta pelas
principais) e `GetStrain` por nó vem zerado na não linear (usa-se a deformação por elemento).

## O que se preenche sozinho

Com o pacote da macro (v2 em diante): material, peças, carga nominal e de verificação, carga e fase de cada etapa,
vínculos, contato e malha. O preenchimento só entra em campo vazio; o que foi digitado fica.

**Peças.** Só as marcadas em "Verificar" entram no resultado, na escala de cores e na conclusão. Num
estudo com peças elastoplásticas, as de material linear começam desmarcadas: a tensão delas passa do
fy sem escoar. Continuam no 3D e nos gráficos.

## Verificações

| Verificação | Regra |
|---|---|
| Escoamento (linear) | σvM,máx ≤ fy/FS |
| Deformação plástica (não linear) | εp ≤ limite, 5 % por padrão (EN 1993-1-5, Anexo C, por analogia). Sem a plástica, εp fica entre ESTRN ∓ σvM/(3G), em todas as etapas |
| Carga de verificação (não linear) | Carga da etapa avaliada ≥ carga de verificação |
| Fator de segurança | FOS mínimo ≥ requerido |
| Coerência do material | σ × FOS contra o fy informado |
| Lei do material | σ/ε contra a lei elástica e a bilinear. Elástico acima do fy impede aprovar a não linear |
| Cobertura | Pico do FOS ou da deformação fora dos nós do CSV de tensão |
| Pico localizado | Sinaliza; nunca descarta o valor |
| Deslocamento | Máximo ≤ limite, quando há os dois |
| Equilíbrio | Reação contra carga em todas as etapas, desvio de 5 % por padrão. No torque, a reação é o momento em torno do eixo dele |
| Início do escoamento * | Carga em que a peça começa a escoar na primeira subida, contra a nominal |
| Alívio sem escoar * | ΔσvM ≤ 2·fy e Δε ≤ 2·fy/(3G) entre o pico e o alívio |
| Acomodação nos ciclos * | A deformação que sobra não cresce mais de 10 % entre alívios da mesma carga |
| Vida em baixo ciclo | N pela lei uniforme de Bäumel e Seeger. Indicador: não encerra a fadiga |
| Fadiga do SolidWorks | Σ (ciclos exigidos / vida) ≤ limite de dano, 100 % por padrão. Ver [Fadiga do SolidWorks](#fadiga-do-solidworks) |
| Deslocamento imposto * | Vínculo com valor diferente de zero empurra a peça |
| Tensão sem carga * | Tensão no alívio maior que a do pico |
| Qualidade da malha * | Razão de aspecto até 3 em 90 % dos elementos e jacobiano até 40 |

\* Informativa: vira alerta, não reprova. O que decide cada uma está em "Escopo e parecer". Deslocamento imposto junto com tensão sem carga **bloqueia** a
conclusão, porque o resultado mistura a carga com o empurrão do vínculo.

Para a subida de 0 a 100 %, exporte alguns pontos da rampa, o pico e, se houver, o alívio. Para
0-1-0-1-0, exporte cada pico e cada alívio: com menos de dois ciclos não dá para ver acomodação.

**Regime nos ciclos.** Com dois picos seguidos de mesma carga e a deformação por elemento, cada ponto
sai como *sempre elástico*, *acomodou* (escoou uma vez e depois respondeu em regime elástico), *escoa
nos dois sentidos* (Δε no alívio acima de 2·fy/(3G), com folga de 10 %) ou *soma deformação* (mudou
mais de 0,02 % entre os picos ou entre os alívios). Está na aba Peças e ciclos, no 3D (campo "Regime
nos ciclos") e no capítulo "Subida da carga e ciclos" do memorial, com o que voltou e o que ficou no
ponto mais deformado. A peça elástica linear fica de fora.

Sem o maior pico da curva nos arquivos, a conclusão fica BLOQUEADO: a carga de verificação, o início
do escoamento e a tensão sem carga saem como não avaliados, e nenhum ciclo é montado.

A conclusão é APROVADO, REPROVADO, INCOMPLETO ou BLOQUEADO. Máximos e tabelas usam sempre o valor
bruto do arquivo; a interpolação serve só para colorir a peça.

## Escopo e parecer

O grupo **Escopo do estudo** diz o que o estudo precisa provar: peça, uso previsto, combinações de
carga e modos de falha (resposta elástica exigida, deformação plástica excessiva, falha local,
fadiga, deslocamento). Só as verificações pedidas por ele são obrigatórias. Sem peça, uso e modos,
nenhuma é, e o parecer fica INCOMPLETO (`parecer.py`, teste T01).

Cada regra tem ID (FEA-xx), natureza e revisão (`REVISAO_DAS_REGRAS`), na tela e no Word:

| Natureza | Papel |
|---|---|
| Requisito de projeto | Decide quando o escopo o pede |
| Analogia | Só informa. O limite plástico de 5 % passa a decidir com a justificativa no escopo |
| Indicador | Só informa: início do escoamento (decide com resposta elástica exigida), alívio, acomodação, segunda subida, vida em baixo ciclo |
| Controle dos dados | Age pelos bloqueios: material, lei, cobertura, vínculo, sem carga, malha |

- **Falha local** sem método qualificado e **deformação plástica excessiva** sem justificativa ficam
  pendentes e obrigatórias (T02). A vida estimada não encerra a **fadiga**: ela pede o estudo de fadiga do
  SolidWorks ou, sem ele, a Análise de fadiga do programa ou o resultado registrado no escopo.
- **C1 a C7** valem para a peça e a revisão do projeto (Chave de contra-aperto, Rev. C). Em outra
  peça, só informam.
- **Peça fora da verificação** precisa de justificativa, com o papel dela no caminho da carga.
- **Vínculo com deslocamento imposto** declarado como montagem ou operação, com justificativa, deixa
  de bloquear naquela rodada; a tensão sem carga continua avaliada. Declarado como erro, ou sem
  declaração, bloqueia (T05).
- Precedência: BLOQUEADO > REPROVADO (com a verificação que governa e o que ainda falta) >
  INCOMPLETO > APROVADO. Cada verificação traz a etapa, os arquivos (SHA-256) e a próxima ação.

## Fadiga do SolidWorks

O programa não refaz a fadiga: compara a vida que o Simulation calculou com a exigida (`fadiga.py`).

- **Exigência:** os ciclos do grupo Critérios ou, vazio, os do próprio evento. A parte da vida consumida é
  ciclos/vida (com vários eventos, o dano lido), contra o limite de dano; o fator de carga mínimo é opcional.
- **Unidade do dano:** a ajuda do Simulation fala em porcentagem, e a API não diz. O programa a tira da conta
  ciclos/vida no mesmo nó e mostra de onde veio.
- **Vida no fim da curva:** o Simulation para no último ponto da S-N. A tela e o Word mostram "≥".
- **Conferência:** a tensão do ponto crítico, lida do estudo associado e corrigida pelo mesmo método (tensão
  alternada, média, Kf), contra a que a curva dá para a vida lida, com 10 % de folga. Se não bate, os dois
  estudos não são da mesma rodada.
- **Curva da ASME ou por equação:** o Simulation não exporta os pontos; o memorial leva o nome dela.

Uma vida que atende com ressalva aberta fica "não avaliado" até a ressalva sair no SolidWorks, a Análise de
fadiga do programa confirmar o ponto ou o escopo trazer a justificativa. Uma vida que não atende reprova.

| Ressalva | Quando |
|---|---|
| Escoa | O ponto crítico passa do fy sem voltar ao regime elástico: a curva S-N não vale |
| Média | R diferente de −1 e estudo sem correção da tensão média |
| Kf | Kf = 1 em curva definida pelo usuário |
| Método | O método do estudo não veio (só o CSV da plotagem) |
| Conferência | A tensão do ponto não leva à vida lida |
| Estudo | A fadiga usa outro estudo, não o enviado |

Na tela: aba **Fadiga** (resultado, curva S-N, eventos, método, conferência) e a vida, o dano, o fator de
carga e a biaxialidade no 3D, com a vida em escala logarítmica. No Word: capítulo próprio.

## Critérios do projeto (C1 a C7)

Ficam desligados até marcar "Verificar também pelos critérios do projeto" no inspetor. Os limites
padrão são os propostos no memorial da ferramenta (Rev. C); quem aprova é o responsável técnico.

A **abertura da boca** é medida entre dois nós frente a frente, E e D, em cada etapa com UX, UY e UZ:
Δa = ‖(r_D + u_D) − (r_E + u_E)‖ − ‖r_D − r_E‖. Os nós se escolhem clicando no 3D ("Usar como E" e
"Usar como D") ou digitando o número; até 8 pares, e cada critério usa o par que mais abre.

| Critério | Regra |
|---|---|
| C1 Acomodação | \|Δa(alívio 2) − Δa(alívio 1)\| ≤ 0,05 mm, entre os dois últimos alívios da carga nominal |
| C2 Abertura residual | Δa no último alívio da nominal ≤ 3,0 mm |
| C3 Sobrecarga (TES) | Na primeira subida, a curva carga × Δa não cruza T = ½·k₀·(Δa − Δa₀) antes da sobrecarga (vazio: a de verificação). k₀ e Δa₀ saem da reta dos pontos até a carga em que a peça começa a escoar. Se a subida para antes da sobrecarga sem cruzar, fica sem avaliar: rode uma rampa até ela |
| C4 Pinos | Conectores com "pino" no nome, nos picos: V, N e M × γq (1,5) sobre a nominal, e a sobrecarga sem majorar de novo. M/MRd, V/VRd e σ*VM/(fy/γa1) ≤ 1, com MRd = 1,2·W·fy/γa1, VRd = 0,60·0,75·A·fy/γa1, σ* = \|N\|/A + \|M\|/W e τ* = 4V/(3A). Só o pino maciço |
| C5 Engajamento | (entre cantos − boca inicial) / a(nominal) ≥ 5, com o pior pico da nominal. O memorial traz o giro livre φ = 30° − arccos(b / entre cantos) |
| C6 Protótipo | Registro manual (pendente, atende, não atende) com a evidência. Informativo: não entra na conclusão da simulação |
| C7 Equilíbrio nos picos | \|carga − reação\| / carga ≤ 5 % nos picos e na nominal; mostra a reação que sobra sem carga |

C1 a C5 e C7 entram na conclusão. Com vínculo de deslocamento imposto, C1 e C2 avisam que a abertura
mistura a carga com o empurrão. Está na aba "Critérios do projeto" e no capítulo de mesmo nome do
memorial (quadro, nós da boca, abertura por etapa, curva TES, pinos e giro livre).

## Linearização na espessura

Uma linha de um nó a outro, atravessando a espessura (escolhida no 3D com "Início da linha" e "Fim da
linha", ou digitada), separa a tensão como no Anexo 5-A da ASME VIII-2, por analogia:
σm = (1/t)∫σ ds; σb = (6/t²)∫σ(t/2 − s) ds, só no plano perpendicular à linha; pico = σ − (σm + σb·(1 − 2s/t)).
Os três saem em von Mises, com o gráfico da tensão ao longo da linha. A verificação "Linearização na
espessura" é informativa: σm ≤ fy/FS e σm+b ≤ 1,5·fy/FS na pior linha. Na não linear, a divisão só
descreve a distribuição.

O tensor em cada ponto vem dos nós vizinhos (interpolação linear nos tetraedros). A conta só sai com
nó a menos de cerca de dois elementos em 90 % da linha. A macro grava o interior só onde a tensão passa
de 70 % do máximo da peça; para a linha toda, responda à pergunta das etapas com I e o número da etapa
(por exemplo, `P;I34`): essa etapa sai com todos os nós (cerca de 0,25 MB a cada 1.000 nós; compacte
em .zip se passar de 20 MB).

## Arquivos, unidades e cobertura

A aba **Arquivos** lista cada arquivo da rodada: grandezas, unidade como veio e como foi usada
(`N/m^2 → MPa (× 1e-06)`, "fração (assumida)" quando o arquivo não diz), unidade das coordenadas,
etapa, número de pontos, peças e SHA-256 (`inventario.py`). Embaixo, os pontos por grandeza e etapa,
com — onde falta, e a parte da superfície da peça que tem tensão.

- **Unidades** (FEA-89, controle): bloqueia quando os números não cabem nas unidades lidas — peça
  menor que 0,5 mm ou maior que 100 m, deformação acima de 30 % (porcento lido como fração),
  deslocamento maior que a peça ou tensão acima de 1.000·fy (T03).
- **Cobertura**: com menos de 80 % da superfície coberta pela tensão, a verificação de cobertura não
  atende; peça verificada sem tensão fica como "Peças sem resultado" (FEA-02), que impede aprovar.

## Convergência de malha

Com três rodadas comparáveis (mesmo modelo, mesma análise, mesma carga ou nenhuma informada) e o
tamanho do elemento de cada uma, o programa aplica Richardson e o índice de convergência (GCI) de
Celik et al. (2008), com h₁ < h₂ < h₃ e r = h₂/h₁:

- p pela iteração de ponto fixo; valor extrapolado f(h → 0) = (r₂₁ᵖ·f₁ − f₂)/(r₂₁ᵖ − 1);
  GCI fino = 1,25·|(f₁ − f₂)/f₁|/(r₂₁ᵖ − 1).
- Monotônica, oscilante (incerteza de metade da faixa) ou divergente (o valor muda mais entre as
  malhas finas do que entre as grossas). Avisa com razão de refino abaixo de 1,3 e fora da faixa
  assintótica.

A conta é feita numa esfera (padrão: raio do pico em volta do pico da rodada principal; o inspetor
aceita até 6 regiões, com o centro clicado no 3D em "Usar como região de malha"), no **máximo** e na
**média** dos nós dentro dela. Máximo que não converge com média que converge é apontado como
singularidade: o pico não serve para verificar, e a próxima ação manda usar a média ou a linearização.

A verificação "Convergência de malha" (FEA-41) é exploratória; com "Exigir convergência de malha" no
escopo passa a requisito: GCI do máximo ≤ tolerância entre malhas em todas as regiões. Com menos de
três malhas fica pendente e o parecer fica INCOMPLETO. Tabela e gráfico na aba **Etapas e rodadas** e
na seção "Convergência de malha" do memorial.

## Casos de referência

`backend/app/calculo/fea/casos_de_referencia/` tem quatro casos nos formatos do Simulation e da macro,
com o esperado tirado de fórmula fechada (`caso.json`, com a conta de cada número):

| Caso | Formato | O que confere |
|---|---|---|
| Placa com furo (Kirsch), três malhas | CSV manual, `;`, vírgula decimal, N/m² | Pico 3σ extrapolado, p = 2, raio do pico, conversão de unidade, escoamento |
| Viga em balanço | CSV com `,`, MPa e mm, um por grandeza | σ = P·L·c/I no engaste, δ = P·L³/(3EI) na ponta, limite L/100 |
| Barra elastoplástica em 0-1-0-1-0 | Pacote da macro v2, com deformação por elemento | Carga de início do escoamento fy·A, εp = (σ − fy)(1/Et − 1/E), residual igual nos dois alívios, 100 % acomodado, equilíbrio |
| Barra em fadiga | Pacote da macro v3: estático e fadiga | Vida pela reta da curva S-N com Goodman e Kf, dano, tensão na curva, unidade do dano |

Os arquivos saem de `backend/tests_studio/gerar_casos_fea.py`, e um teste confere que são os mesmos.
`test_fea_referencia.py` exige todos dentro da tolerância a cada versão. O memorial ganha o capítulo
"Verificação do programa" com o quadro, e a aba **Arquivos** roda os casos sob pedido
(`GET /part-analysis/reference`). Os arquivos são sintéticos: conferem leitura, unidades e
contas, não o solver. Os mesmos casos rodados no SolidWorks entram no lugar deles, com
`"origem": "solidworks"` e as tolerâncias da malha real.

## Roteiro para fechar o estudo

Cada verificação e cada pendência dizem onde se resolvem (`destino` e `campo`, em `parecer.DESTINOS`).
O resultado traz o `roteiro`: primeiro o que bloqueia o parecer, depois o que o escopo exige e por fim
o que completa os dados, sem repetir uma pendência que já é verificação. Na tela, a resposta mostra os
três primeiros passos e a aba **Leitura e pendências** mostra todos; o botão **Resolver** traz a parte dos
dados onde está o campo e põe o foco nele (`secaoDa` em `vista.ts`, `abrirGrupo` em `TelaDeCalculo`). O que
pede exportar no SolidWorks leva ao envio dos arquivos. No Word, o capítulo "Roteiro para fechar o estudo"
tem o mesmo quadro, com o lugar em palavras ("Dados › Escopo"): `parecer.ONDE` e os textos `fea.where.*`
seguem os nomes das partes na tela.

## Modelos de escopo

Um modelo guarda o escopo, os critérios e os limites C1 a C7 de uma peça, com nome e revisão, sem os
pares de nós (a numeração muda com a malha). O programa traz o da chave de contra-aperto Rev. C
(`modelos.DO_PROGRAMA`); a justificativa do limite plástico fica para o responsável. O engenheiro grava
os seus no projeto (`fea_template`), e eles aparecem em todos os projetos da conta
(`GET /part-analysis/templates`). Aplicar troca escopo, critérios e limites e guarda no estudo o
modelo como estava (`estudo.modelo`): apagar ou mudar o modelo depois não muda o estudo. O resultado
traz `mudancas_do_modelo`, que a tela lista no grupo do escopo e o memorial põe em "Mudanças em relação
ao modelo".

## Aceite e revisões

Um estudo gravado com parecer fechado (aprovado ou reprovado) pode ser aceito
(`POST .../{doc}/accept`): o parecer é refeito e precisa bater com o gravado (mesma versão do programa
e mesmo hash de entrada). O aceite registra nome, função, registro profissional, observação, conta,
data, conclusão, revisão das regras, versão do programa e hash; o Word emitido no aceite é guardado no
projeto como arquivo imutável e volta byte a byte (`GET .../{doc}/memorial`). Depois disso o estudo não
é regravado nem excluído. **Nova revisão** (`POST .../{doc}/revision`) cria outro estudo com os mesmos
dados, que aponta para o de origem (`revisao_do_estudo`, `origem`); uma revisão por origem. O memorial
de um aceite traz o capítulo "Aceite e revisões", com a tabela do aceite e as revisões anteriores.

## Ligação com a Análise de fadiga e as Juntas aparafusadas

O estudo calcula, para cada peça verificada, o ponto que governa a fadiga (`ligacoes.para_fadiga`). Com pico
e alívio exportados, σa = vM(σ_pico − σ_alívio)/2 e σm = vM((σ_pico + σ_alívio)/2) em cada ponto, e vale o de
maior tensão alternada equivalente de Goodman; só com o pico, a carga vai de zero a ele (R = 0). A tensão
do modelo já tem a concentração de tensão, então o ponto segue sem entalhe. Um ponto acima do fy é marcado:
ali a tensão-vida não vale. Com o estudo de fadiga do SolidWorks conferido, vai o ponto de menor vida dele, com
o ciclo do evento: a Análise de fadiga vira a conferência à mão do mesmo caso.

No grupo do escopo (modo fadiga), **Enviar à Análise de fadiga** registra a versão gravada do estudo e abre
a Análise de fadiga com σa, σm, Sut, Sy e o material; a análise gravada cita esse registro. De volta,
`GET .../{doc}/links` lista as análises que partiram do estudo, com o resultado refeito, e **Usar no
parecer** guarda o resultado em `escopo.fadiga_ligada`. O parecer usa esse resultado enquanto o ponto do
estudo for o mesmo (1 % ou 0,5 MPa); se mudar, a fadiga volta a "não avaliado". No aceite, a análise ligada
precisa existir na mesma versão e ter partido do estudo (409 `fadiga_desatualizada`).

Na aba Forças, cada conector que não é pino vai às Juntas aparafusadas (`ligacoes.para_juntas`): uma junta
de um parafuso, rosca pelo diâmetro do nome ("M16"), um caso de carga por pico com a axial em Fz e a
cortante em Fx, e a origem de cada caso (estudo, versão, conector, etapa). Flexão e torque do conector não
entram na junta. As juntas gravadas com essas cargas voltam listadas no estudo, com a conclusão e a versão
de onde vieram. O memorial traz o capítulo "Ligação com outras análises".

## Onde está

- Contas: `backend/app/calculo/fea/` (`leitura`, `entrada`, `malha`, `campos`, `solver`,
  `historico`, `verificacoes`, `criterios`, `linearizacao`, `inventario`, `convergencia`, `referencia`, `modelos`, `fadiga`, `ligacoes`, `parecer`, `analise`, `interpretacao`, `cena`, `desenho`, `memorial`).
- Contrato e API: `backend/app/schemas/resultados_fea.py`, `backend/app/modules/pecas/` (`/api/v1/part-analysis`).
- Tela: `frontend/src/modules/pecas/`, `frontend/src/modules/inicio/casas/Pecas.tsx` e `frontend/src/components/cena-3d/CampoNaPeca.tsx`.
- Gravação: `fea_study` (configuração, resultado, revisão e aceite), `fea_file` (arquivo compactado,
  citado pelo sha256, inclusive o Word do aceite) e `fea_template` (modelo de escopo). Não há tabela nova.
- Desempenho: cada arquivo é lido uma vez por conteúdo (`leitura.ler_uma_vez`). A forma refinada da
  peça e as faces ficam guardadas (`malha.guardada`); o campo do 3D leva um resumo da forma
  (`geometria`) e a tela, que guarda as últimas formas, diz quais já tem: a forma não volta a cada
  etapa. Os deslocamentos de cada vértice só vão com a deformada ligada.
- Testes: `backend/tests_studio/plataforma/test_resultados_fea*.py`, `test_fea_*.py` e `test_modulo_de_pecas.py`
  (dados sintéticos), `frontend/tests/unit/bancada-de-pecas.test.ts` e `frontend/tests/e2e/resultados-fea.spec.ts`.
