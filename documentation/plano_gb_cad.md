# GB CAD: desenho 3D paramétrico e simulação por elementos finitos no GBEnger Studio

Revisão 5, 30/12/2026. **Agora é para fazer:** você pediu o projeto inteiro numa seção nova do programa, chamada **GB CAD**. Aprovar este texto libera o trabalho, na ordem da seção "Ordem de execução". A VPS continua só com o seu "sim" em cada publicação.

## Contexto

Hoje a Análise de peças lê resultados prontos do SolidWorks Simulation. A ideia é o próprio programa desenhar a peça em 3D com cotas, gerar e testar a malha, simular e emitir o memorial, para peças pequenas, peças grandes e montagens.

| Assunto | Sua decisão |
|---|---|
| Lugar no programa | Seção nova, **GB CAD** |
| Começo | Um pouco de desenho e um pouco de simulação, juntos |
| Trabalhos | Peça maciça, chapas e soldas, montagem com contato, estrutura com detalhe |
| Onde roda | No PC e na VPS, leve, com código compilado e otimização ao máximo |
| Venda | Ainda não sabe; o plano segue a regra de licença mais exigente |

"Monday" foi entendido como **Onshape**.

**O que justifica fazer:** SolidWorks e Onshape já desenham bem. O ganho está na ligação: a cota vem do Montador ou das Variáveis do projeto, a carga vem do modelo da estrutura, o resultado vai para Fadiga e Juntas, e tudo sai no memorial.

## O que a pesquisa mudou

| Achado | Efeito no plano |
|---|---|
| Um [artigo da Universidade de Washington](https://dcascaval.github.io/lineage-based-cad-referencing-pldi23.pdf) mostra o **Onshape trocando de face em silêncio** quando a cota muda | A meta deixa de ser copiar o Onshape. Cada carga guarda a origem da face e quantas faces espera achar; se não bater, para e pergunta |
| Existem **CADs paramétricos inteiros no navegador**, com licença que permite uso comercial | O desenho roda no computador de quem usa, não na VPS, e pode partir de código pronto |
| Existem **motores de cálculo abertos com licença MIT**, com casca, contato e flambagem | O motor rápido parte de um deles, se passar na prova 4 |
| O [método CBFEM](https://ideastatica.uk/wp-content/uploads/2017/10/IDEA-Connection-Theoretical-Manual_EN_ver_8_2.pdf), do IDEA StatiCa, calcula ligações com **chapas em casca, solda como vínculo entre malhas e parafuso como mola** | Vira o modelo das ligações: malhas independentes por chapa, muito mais leves que sólido |
| A [EN 1993-1-14:2025](https://real.mtak.hu/246890/1/Structures_StructuralsteeldesignassistedbyfiniteelementanalysisAnintroductiontoEN1993-1-14andTR1993-1-141.pdf) é a norma europeia de projeto de aço por elementos finitos | Organiza o parecer: tipo de verificação, imperfeições, incerteza do modelo e validação |
| Extrair superfície média de um sólido qualquer [ainda é tema de pesquisa](https://arxiv.org/html/2606.01891v2) | A chapa já nasce como chapa, com espessura. De um STEP, só chapa simples de espessura constante |
| No Gmsh 5.0, [os autores explicam](https://arxiv.org/pdf/2612.27461) que módulos opcionais em AGPL valem para o pacote inteiro | Fica fora o pacote pronto do 5.0. O 4.15.2 (GPL) continua como segunda opção |

## Revisão 4.1: o que entrou dos sete pontos

Conferi cada ponto no código do projeto e nas fontes. Todos valem a pena; a última coluna diz o que mudou em relação ao texto que você mandou.

| Ponto | Entrou | Ajuste depois da conferência |
|---|---|---|
| 1. Licenças | Nome de face em pacote próprio, fora dos arquivos do Whittle. Netgen e OpenCASCADE como arquivos trocáveis | A obrigação já vale no site: a [Mozilla](https://www.mozilla.org/en-US/MPL/2.0/FAQ/) conta como distribuição o código enviado ao navegador |
| 2. Nome de face | Corte coplanar, filete que muda o vértice e troca de versão do OpenCASCADE na prova 1 | Acrescentei o STEP sem esboço de origem, que o texto cita mas não põe na lista. Lista vazia no histórico não é sempre falha: pode ser face que não mudou |
| 3. Giro no plano da casca | Modos falsos e condicionamento na prova 4 | O número de condição sozinho não reprova, porque casca fina já o tem alto. Quem decide são três testes objetivos |
| 4. Memória | Pico de memória por fase e comparação de pré-condicionadores na prova 3 | O CalculiX não tem AMG nem BiCGStab: o [manual](https://www.dhondt.de/ccx_2.24.pdf) (p. 450) só dá escala da diagonal e Cholesky incompleto. O AMG fica no motor rápido |
| 5. Ligação e fadiga | Separadas na etapa 2 | São dois **modelos**, não só duas malhas: mudam o material, a solda e a tensão lida |
| 6. Contrato de dados | Formato único entre malha, motores e Bancada | O `barras3d.py` já usa mm, N e MPa. Só a massa muda, de kg para tonelada |
| 7. Memorial | Norma e validação numérica em partes separadas | A conferência básica nunca é opcional; só a EN 1993-1-14 é. E a edição é a **NBR 8800:2025**, como você pediu em 30/10/2026 |

A conferência também achou **um erro meu na revisão 4**: o ganho de "até 8 vezes" do PaStiX só vale com placa NVIDIA de 32 GB, e a sua tem 4 GB. Está corrigido abaixo.

## Projetos abertos que já resolvem parte disso

Li a página de cada um em 29/12/2026. Nenhum foi instalado nem testado.

| Projeto | O que faz | Situação e licença | Papel no plano |
|---|---|---|---|
| [Whittle](https://github.com/anand34577/whittle) | CAD completo em React e three.js, como o nosso: esboço com restrições, extrusão, filete, furo, chapa fina, STEP, encaixes entre peças, 500 passos de desfazer | MPL-2.0. Versão 0.20, criado em outubro de 2026, 9 estrelas | **Candidato A** para o desenho 3D |
| [brepjs](https://github.com/andymai/brepjs) | Biblioteca de sólidos exatos em TypeScript, com chapa dobrada e planificação. Declara refazer um motor de 1.897 sólidos em meio segundo | Apache-2.0. 2.937 commits, 169 estrelas | **Candidato B**: a base, com a nossa árvore e a nossa tela |
| [Chili3D](https://github.com/xiangechen/chili3d) | CAD paramétrico no navegador, com tela em português | AGPL, ou licença comercial | Só comparação |
| [FEMaster](https://github.com/Luecx/FEMaster) | Solver em C++: barra, casca, sólido, contato, grandes deslocamentos, frequência, flambagem, placa de vídeo | MIT. Desde 2023, 1.333 commits | **Candidato** a motor rápido |
| [Axia](https://github.com/larsmei/axia-fem) | Solver em Rust: casca, contato, aperto de parafuso, comprimento de arco | MIT. 64 commits, um autor | **Candidato** a motor rápido |
| [Stabileo](https://github.com/lambdaclass/stabileo/pull/2776) | Estruturas no navegador; em dezembro abriu um rascunho de ligação de aço com chapa, solda, parafuso e contato | AGPL | Acompanhar, sem usar o código |
| [NovaSolver Studio](https://juejin.cn/post/7716478130738905115) (artigo em chinês) | Simulação local com dois motores: um rápido próprio e o CalculiX para o final | GPL-3.0; não achei o repositório | Confirma os dois motores. Adotamos as três travas dele |
| [OndselSolver](https://github.com/FreeCAD/OndselSolver) | Encaixes de montagem do FreeCAD 1.0. O código procura e retira restrições repetidas | LGPL-2.1 | Candidato da etapa 3 |

**Três travas do NovaSolver**, que entram no nosso parecer sempre separadas: *rodou*, *convergiu* e *malha conferida*. Nenhuma delas quer dizer "peça segura".

**Descartados:** Fornjot (arquivado em junho de 2026), brepkit (AGPL) e RustyFEM (a página não existe mais). Os CADs chineses CrownCAD e AMCAX são comerciais. O CrownCAD anuncia ter criado o próprio núcleo geométrico e o próprio solucionador de restrições, e o [Onshape licencia o dele da Siemens](https://blogs.sw.siemens.com/plm-components/geometric-constraint-solving-1-introduction/). É a parte mais cara de um CAD, e por isso não vamos criar um núcleo do zero.

## O que já existe no nosso programa e será aproveitado

| Já pronto | Onde | Serve para |
|---|---|---|
| Esboço 2D com cotas, letras, restrições, arrasto e graus de liberdade | `backend/core/esboco.py`, `frontend/src/modules/secao/prancheta/esboco.js` | Base do esboço 3D (o núcleo não se edita; a extensão fica em `app/calculo`) |
| Tensão na peça, deformada, corte, pontos | `frontend/src/components/cena-3d/` (`palco.ts`, `CampoNaPeca.tsx`) | Tela de desenho e de resultado |
| Verificações, convergência com 3 malhas, singularidade, linearização, parecer e Word | `backend/app/calculo/fea/` | Todo o pós-processamento |
| Fadiga e parafusos a partir do estudo | `backend/app/calculo/fea/ligacoes.py` | Continuação do estudo |
| Pórtico espacial com modos de vibração | `backend/app/calculo/barras3d.py` | Barras do modelo misto e conferência |
| Conta em processo separado, com cancelar | `backend/app/calculo/formulas/executor_busca.py` | Modelo da fila de simulações (hoje: 2 por vez, só na memória) |

**Faltam:** modelador de sólidos, seleção de faces e arestas, malhador, solver, fila com limites e material completo. O catálogo guarda fy, fu e alongamento; faltam E, ν, densidade e dilatação. A curva tensão–deformação do aço sai de fy e fu por fórmula publicada (ver etapa 3 dos artigos).

## Arquitetura recomendada

```
No navegador:  Esboço → Sólido ou chapa (OpenCASCADE)
No servidor:   Malha (Netgen) → Motor rápido ou CalculiX → Bancada atual → Memorial
```

1. **Geometria: OpenCASCADE no navegador**, compilado para WebAssembly e fora da linha principal da tela, como fazem Whittle, brepjs e Chili3D. Isso tira o desenho da VPS e funciona sem rede no programa instalado. O preço é velocidade: um [estudo de 2019](https://arxiv.org/pdf/1901.09056) mediu em média 45 a 55 % a mais de tempo que o código nativo. Se uma peça pesar demais, o mesmo OpenCASCADE roda no servidor pelo `cadquery-ocp`.
2. **A peça é uma lista de operações**, gravada como documento do projeto com versões. Mudar uma cota refaz só da operação alterada em diante. Toda cota aceita `=variável`.
3. **Referência de face pela origem**: a operação e a linha do esboço que a criaram, seguidas pelo histórico do OCCT. Três regras, tiradas do artigo: toda face pode ser apontada sem ambiguidade, a referência não pula de uma face para outra, e forma inesperada é erro visível. Isto é nosso em qualquer candidato: o Whittle [reconhece a face pela aparência](https://github.com/anand34577/whittle/blob/main/docs/ARCHITECTURE.md) (centro, direção, área) e, se só uma servir, aceita. Para furo repetido e chapa simétrica é pouco.
   - **Pacote separado.** O nosso código de nomes recebe da operação a entrada, a saída e o histórico, e devolve os nomes. No Whittle entram só as chamadas a ele, e esses arquivos alterados são publicados em MPL. O brepjs parte na frente aqui: o [occt-wasm](https://github.com/andymai/occt-wasm), que ele usa, já entrega o histórico de corte, união e filete.
   - **Toda face precisa de explicação** depois de cada operação: ficou igual, foi modificada, foi gerada ou foi [removida](https://dev.opencascade.org/doc/refman/html/class_b_rep_tools___history.html). Face sem explicação, ou com mais de uma origem possível, fica marcada como ambígua, e a carga presa nela para e pergunta. A aparência da face só confirma o nome, nunca decide sozinha.
   - **STEP importado** não tem esboço de origem: o nome é o arquivo, o número da face e a aparência. Ao trocar o arquivo por uma revisão nova, o programa propõe a correspondência e você confirma.
4. **Malha: Netgen** (LGPL), em processo separado, sempre com tetraedro de 10 nós em sólido. Reserva para STEP com defeito: fTetWild. O pacote atual do Netgen exige o **OpenCASCADE 7.8.1**, e o do navegador (occt-wasm) usa o **8.0.1**. A peça passa de um para o outro por arquivo, e a prova 2 confere se nenhuma face se perde ou muda de nome no caminho.
5. **Dois motores de cálculo**, com os papéis abaixo.
6. **Módulo novo `gbcad`**, com área e liberação próprias por conta, porque ocupa muito a VPS. Montador e Estruturas continuam em 2D.

### O GB CAD dentro do programa

A área aparece na tela de entrada, ao lado da Análise de peças, e abre na lista das suas peças em cartões com foto, como os projetos. Dentro da peça é uma tela só, inteira, com cinco passos: **Desenho → Malha → Simulação → Resultados → Memorial**.

A **Análise de peças continua** onde está, para os estudos que vêm do SolidWorks. As duas usam a mesma conta e o mesmo memorial.

| Parte | Onde entra | Modelo a seguir |
|---|---|---|
| Declaração do módulo | `backend/app/modules/gbcad/modulo.py` e `api.py`, em `/api/v1/gbcad` | `app/modules/pecas/`; o servidor descobre o módulo sozinho |
| Contas, contrato de dados e tradutores | `backend/app/calculo/gbcad/` | `app/calculo/fea/`, que é reaproveitado e não copiado |
| Área de trabalho nova | `backend/app/schemas/modulos.py`, `frontend/src/modules/inicio/areas.ts`, `CasaDaArea.tsx` e `casas/GbCad.tsx` | Área `pecas` |
| Tela | `frontend/src/modules/gbcad/modulo.tsx`, tela inteira | `modules/pecas/modulo.tsx` |
| 3D em comum | O que as duas telas usarem vai para `frontend/src/components/cena-3d/` | Um módulo não importa outro |
| Documentos | Peça, montagem e estudo, gravados no projeto com versões | `fea_study` |
| Programas externos | Pasta própria para malhador e solver, fora do código, com limite de memória e tempo | `executor_busca.py` |
| Textos | `frontend/src/idioma/pt-BR.json` e `en.json` | Regra dos dois idiomas |

Só entra no menu o que já funciona: a regra do projeto não permite botão sem efeito.

### Contrato de dados e unidades

Malha, motores e Bancada conversam por **um formato só, com versão**. Cada programa externo tem um tradutor, e a numeração interna dele não sai de lá.

| Parte | Conteúdo |
|---|---|
| Cabeçalho (JSON) | Versão do formato, unidades, versões do OpenCASCADE, do Netgen e do motor, e a revisão da peça que gerou a malha |
| Malha (NPZ) | Nós, elementos por tipo com a **ordem dos nós declarada**, espessura e lado de cada casca |
| Conjuntos | Faces, arestas e corpos pelo **nome de origem**, nunca pelo número do Netgen |
| Estudo | Material com curva, ligações, contatos, cargas, apoios e casos, sempre apontando para os conjuntos |
| Resultado | Deslocamento, tensão, reações e modos, no mesmo formato, para a Bancada |

- **NPZ, e não HDF5**, porque o projeto já usa numpy e não ganha outra biblioteca. A leitura recusa objetos Python, por segurança.
- **Unidades: mm, N, MPa, tonelada e s**, com temperatura em °C. O aço fica com 7,85 × 10⁻⁹ t/mm³ e a gravidade com 9.806,65 mm/s². A conversão acontece só na entrada e na saída. O `barras3d.py` guarda a massa em kg, e o núcleo original não é alterado.
- **Conferência na passagem:** volume, massa e área de cada face com carga, comparados com o CAD antes de calcular.

### Por que dois motores

O [CalculiX 2.24](https://www.calculix.de/) cobre sólidos, contato, atrito, plasticidade, aperto de parafuso, frequência, flambagem, dinâmica e térmica. O [manual](https://www.dhondt.de/ccx_2.24.pdf) mostra três limites que atingem os seus casos: a casca vira sólido por dentro e a junção em ângulo vira ponto rígido (p. 107); sólido ligado a casca ou barra é sempre articulado (p. 111); e não há comprimento de arco, usado para seguir a peça depois da flambagem.

| | Motor rápido (compilado, em C++ ou Rust) | CalculiX (programa separado) |
|---|---|---|
| Elementos | Casca e barra com 6 graus por nó, tetraedro de 10 nós, ligações entre eles | Sólidos |
| Análises | Estática linear, frequência, flambagem linear; depois, casca com plasticidade para ligações | Contato, plasticidade em sólido, grandes deslocamentos, térmica, dinâmica |
| Papel | Resposta rápida ao mudar uma cota | Não linear, e conferência do motor rápido |

Base do motor rápido: **FEMaster, Axia ou código próprio**, decidido na prova 4. Se for próprio, o elemento candidato é o [MITC4+/D](https://www.sciencedirect.com/science/article/abs/pii/S0045794924003511), casca de 4 nós e 6 graus por nó do grupo de Bathe. O contato fica no CalculiX: o método mais recente e robusto, o IPC, [pode criar forças tangenciais falsas](https://arxiv.org/pdf/2308.01696).

### De onde vem a leveza

OCCT, Netgen e CalculiX já são código compilado. Reescrevê-los daria pouco; o ganho grande vem de resolver um problema menor:

1. **Elemento certo.** Uma chapa de 1000 × 1000 × 10 mm pede cerca de 2,4 milhões de incógnitas em tetraedros de 5 mm e cerca de 16 mil em casca de 20 mm.
2. **Malha fina só onde importa**, com simetria e submodelo do detalhe.
3. **Reaproveitar contas:** mudar só a carga não refaz a fatoração da matriz.
4. **Dois jeitos de resolver, escolhidos pelo tipo de peça:** casca vai no direto, porque o modelo é pequeno e o iterativo comum [falha em casca fina](https://media.disneyanimation.com/uploads/production/publication_asset/131/asset/paper.pdf); sólido grande vai no iterativo. Pela ajuda do SolidWorks, o iterativo dele pede cerca de 10 vezes menos memória. Num [artigo de 2022](https://arxiv.org/pdf/2202.09056), uma biela de 82 mil incógnitas saiu em 0,8 s num processador comum de 4 núcleos.
5. **Solucionador do CalculiX escolhido por medição.** O [site oficial](https://dhondt.de/) atribui ao PaStiX até 4 vezes mais velocidade só com o processador e até 8 com placa NVIDIA, que no teste do manual (p. 450) tinha 32 GB. Ele precisa ser compilado por nós, e [um usuário relata](https://calculix.discourse.group/t/pastix-solver-performance/2525) mais memória que o PARDISO.
6. **Fatoração comprimida e em precisão menor**, com correção no fim: um [levantamento](https://arxiv.org/pdf/2412.19322) cita de 1,14 a 2 vezes menos memória. Entra na prova 3.
7. **O próprio navegador como terceiro lugar para calcular**, depois do PC e da VPS. Um [artigo chinês](https://jcad.cn/article/doi/10.3724/SP.J.1089.2024-00596) relata cálculo no navegador perto da velocidade de um programa em C++, e dezenas de vezes mais rápido na placa de vídeo com um milhão de equações. Serve para a prévia, se a prova 3 confirmar.
8. **Código próprio compilado** só onde a medição mostrar demora.

**Limite conhecido:** o manual do CalculiX (p. 419) fala em até 1 milhão de equações com 32 GB, com solucionador direto. No seu PC de 16 GB, espero algumas centenas de milhares no direto e mais no iterativo; a prova 3 mede. O pico pode vir **antes** do solucionador: há [relato](https://calculix.discourse.group/t/ccx-memory-usage-during-determining-matrix-structure/895) de 26 GB só para preparar a matriz de um modelo que depois resolveu com 7 GB. Antes de rodar, o programa mostra a memória prevista para a pior fase e recusa o que não cabe, com sugestão do que reduzir.

## O que "impecável" quer dizer aqui

Metas propostas, a confirmar nas provas:

- mudar uma cota numa peça de 50 operações responde em até 1 s no PC;
- girar e selecionar sem travar em 1920×1080 e 2560×1440;
- esboço mostra o que está livre, preso ou em conflito, com atalhos parecidos com os do SolidWorks;
- operação que falha fica marcada na árvore, com o motivo, e o resto da peça continua visível;
- botão **Testar cotas**: varia cada medida dentro de uma faixa, refaz a peça e mostra quais valores a quebram, antes que isso apareça no meio de um projeto;
- desfazer em tudo, e gravação automática;
- nenhuma carga ou apoio troca de face em silêncio.

**Fora da ambição inicial:** superfícies livres, chapa dobrada com planificação, desenho 2D de fabricação e bibliotecas de peças. Para isso o SolidWorks continua, e a peça entra por STEP. O STEP **não traz as cotas**: peça importada aceita furo, corte e filete novos, mas não a mudança das medidas originais.

## Teste de malha

- **Antes de rodar:** elementos ruins destacados em 3D, espessura com poucos elementos, tamanho e memória previstos.
- **Erro de modelagem apontado na peça:** peça solta, nó duplicado, apoio que falta e rigidez absurda aparecem coloridos no 3D, pelo método que a [Universidade de Manchester e a Arup](https://eprints.maths.manchester.ac.uk/1997/1/covered/MIMS_ep2013_35.pdf) puseram num programa comercial.
- **Depois:** erro estimado por região e refino automático onde ele é maior.
- **Convergência com um botão:** três malhas e o índice que `convergencia.py` já calcula, separando pico real de canto vivo sem convergência.
- **Solda em fadiga:** usa um modelo próprio, separado do modelo de resistência da ligação (abaixo). A regra de malha é do programa, não de quem usa, porque é dela que vem boa parte da diferença entre analistas.

### Ligação e fadiga da solda: dois modelos

O próprio IDEA StatiCa [avisa](https://www.ideastatica.com/limitations-for-hot-spot-stress-hss-fatigue-analysis) que o modelo de ligação dele não serve para fadiga no pé da solda. O programa separa os dois:

| | Resistência da ligação (CBFEM) | Fadiga no pé da solda (IIW) |
|---|---|---|
| Quando roda | Sempre, no modelo inteiro | Só quando você liga a fadiga naquele cordão |
| Malha | Média, independente por chapa | Fina e alinhada ao cordão, só em volta dele |
| Material | Com plasticidade | Elástico |
| Solda | Vínculo entre chapas, com elemento para a garganta | Pé do cordão com posição definida na chapa |
| O que se lê | Esforço no cordão e deformação plástica | Tensão principal perpendicular ao pé, levada até ele |

- **Pontos de leitura:** 0,4 e 1,0 da espessura quando o pé está na face da chapa (tipo "a"). Quando está na borda, tipo "b", são 4, 8 e 12 mm. O programa identifica o tipo e mostra qual usou.
- **Como refinar:** primeiro, malha fina local no mesmo desenho. Em modelo grande, um submodelo recebe os deslocamentos do modelo inteiro, com conferência das forças no corte.

## O que os artigos dizem, etapa por etapa

"Fonte" quer dizer que abri o artigo e li as partes que interessam. "Resumo" quer dizer que só vi o resumo na busca, e que o artigo precisa ser aberto antes de virar código.

### Etapa 1: desenho e peça maciça

| Questão | O que mostram | Decisão | Lido |
|---|---|---|---|
| Por que a peça quebra ao mudar a cota? | A causa principal é a dependência entre operações. Em [três modelos industriais](https://riunet.upv.es/handle/10251/82267?show=full), a estratégia "resiliente" foi a melhor e a "horizontal", a pior | A árvore sugere a ordem resiliente e avisa quando uma operação depende de um filete | Resumo |
| O defeito aparece antes? | Não: [só quando a cota muda](https://iris.univpm.it/retrieve/37ca9d2f-ed7d-4f68-a286-e7d71884f225/Otto_Dormant-defciency-novel-concept_Post-print_2024.pdf) e a peça é refeita | Botão Testar cotas, que também automatiza a prova 1 | Resumo |
| Como dar nome fixo a uma face? | Um [artigo chinês de 2023](https://www.jcad.cn/cn/article/doi/10.3724/SP.J.1089.2023-00023), testado sobre o OpenCASCADE, usa dois níveis: o nome de origem e um nome de referência, com direção da operação e vizinhança. O [FreeCAD](https://github.com/realthunder/FreeCAD_assembly3/wiki/Topological-Naming-Algorithm) avisa que os nomes mudam com a versão do OpenCASCADE | Dois níveis, e a versão do OpenCASCADE gravada em cada peça | Resumo |
| O filete do OCCT é confiável? | O registro de erros do OCCT traz [filete maior que uma aresta vizinha](https://tracker.dev.opencascade.org/view.php?id=26243) que falha, e outros com face inválida | Conferir a peça após cada operação e dizer qual aresta e qual raio cabem | Resumo |
| Tetraedro ou hexaedro? | Em [cinco tipos de problema](https://courant.nyu.edu/gcl/papers/2019-Large-Scale-FEM.pdf), o tetraedro quadrático deu o mesmo erro em menos tempo que os demais elementos comuns. O linear foi o pior | Só tetraedro de 10 nós; o de 4 nós não é oferecido | Fonte |
| E se o STEP vier com defeito? | Em [10 mil modelos reais](https://arxiv.org/pdf/1908.03581), o fTetWild gerou malha em todos; CGAL em 79 % e TetGen em 49,5 %. O Netgen não foi comparado | Netgen primeiro. fTetWild de reserva, com aviso, porque ele aproxima a superfície | Fonte |
| Dá para tirar furinhos e filetes antes da malha? | Já há [estimativa do erro](https://arxiv.org/pdf/2512.20124) causado pela retirada, para elasticidade linear | O programa sugere, você confirma, e o memorial lista o que saiu. A estimativa fica para depois | Resumo |

### Etapa 2: chapas e soldas

| Questão | O que mostram | Decisão | Lido |
|---|---|---|---|
| Como unir chapas com malhas diferentes? | A união por penalidade funciona, mas [depende muito do coeficiente](https://arxiv.org/html/2104.13804). Há versões com [um só coeficiente sem unidade](https://www.researchgate.net/publication/327520649_Penalty_coupling_of_non-matching_isogeometric_Kirchhoff-Love_shell_patches_with_application_to_composite_wind_turbine_blades) | A união exata por equações, como no CBFEM, vem primeiro. Nenhum coeficiente para o usuário ajustar | Resumo |
| Esforço no cordão, em casca | [Forças nos nós ao longo da solda](https://link.springer.com/article/10.1007/s40194-014-0134-y), conferidas com modelo sólido | O esforço no cordão sai das forças nodais, não da tensão do elemento vizinho | Resumo |
| E o giro no próprio plano da chapa? | A casca clássica não tem rigidez nesse giro, e muitos elementos [acrescentam uma artificial](https://arxiv.org/pdf/1906.06136). Ela pode criar modos falsos e mudar o resultado de uma barra ligada à chapa | Só entra elemento que passe nos três testes da prova 4. Barra em chapa se prende ao contorno da seção, não a um nó só | Resumo |
| A flambagem linear é confiável? | O método usual [falha quando há peça solta](https://arxiv.org/pdf/1910.08652) e pode perder um modo. O artigo dá a correção e um jeito de contar os modos da faixa | Contar os modos sempre e bloquear o resultado se faltar algum. Vale também para frequência | Fonte |

### Etapa 3: montagem, contato e plasticidade

| Questão | O que mostram | Decisão | Lido |
|---|---|---|---|
| De onde tirar a curva do aço? | De fy e fu, por [fórmulas](https://spiral.imperial.ac.uk/server/api/core/bitstreams/30602ca7-988d-475f-9a02-f94b15aede92/content) conferidas com mais de 2.850 ensaios, em artigo de uso livre. A base delas está na norma europeia | O catálogo gera a curva, marcada como estimada. A do certificado tem preferência | Fonte |
| Mola ou parafuso sólido? | O sólido é o mais preciso. O acoplado [economizou 62 % do tempo](https://www.sciencedirect.com/science/article/pii/S0307904X0600062X), e o de barras, 49 %, com precisão razoável. Dois estudos chineses completam: a [barra acerta como o sólido](https://journal.bit.edu.cn/zr/article/doi/10.15918/j.tbit1001-0645.2019.253) em flange, mas [prender os nós do furo distorce a tensão ali](https://www.engineeringmechanics.cn/article/doi/10.6052/j.issn.1000-4750.2011.07.0444), e colar as chapas é o pior | Mola por padrão, sólido para o parafuso crítico. A tensão na borda do furo só vale no modelo sólido com contato | Resumo |
| Encaixe repetido na montagem é erro? | Nem sempre: a [revisão de Bettig e Hoffmann](https://www.cs.purdue.edu/cgvlab/www/resources/papers/Bettig-Comp_and_Info_Sci_in_Eng-2011-Geometric_Constraint_Solving_In_Parametric_CAD.pdf) mostra que o excesso pode ser só repetição, com solução. Em 3D, saber quando a montagem está bem definida ainda não tem teoria completa | Aceitar repetição coerente e reclamar só de conflito, mostrando os encaixes envolvidos | Fonte |
| Quem define os contatos? | Já há método para [achar sozinho as faces que se tocam](https://core.ac.uk/download/49760706.pdf) em montagens complexas | O programa propõe a lista de contatos e você confirma | Resumo |
| O aperto é um valor certo? | Não: cerca de [80 % do torque](https://publikationen.bibliothek.kit.edu/1000189910/174821279) se perde em atrito, e o aperto varia muito | Rodar com aperto mínimo e máximo e guardar o pior caso | Resumo |
| Qual contato? | O de nó contra face [oscila nas arestas](https://www.imperial.ac.uk/media/imperial-college/research-centres-and-groups/dynamics/laursenandyang.pdf); o de face contra face (mortar) é mais estável | Mortar do CalculiX como padrão | Resumo |

### Etapa 4: estrutura com detalhe

| Questão | O que mostram | Decisão | Lido |
|---|---|---|---|
| Como ligar barra, casca e sólido? | [Equações que igualam o trabalho](https://link.springer.com/article/10.1007/s003660200021) dos dois lados da junção, sem criar tensão falsa nos exemplos | É o método do motor rápido. Resolve o limite do CalculiX, que articula essa ligação | Resumo |
| Dá para calcular a estrutura toda sem casca? | Sim: barras, análise não linear e [limite de deformação](https://www.engineering.org.cn/engi/EN/PDF/10.1016/j.eng.2018.11.026) que imita a flambagem local. Em vigas, chegou a [0,96 da resistência de referência, contra 0,91](https://bcsa.org.uk/upload/Resources/The%20Future%20of%20Steel/Presentations/Prof.%20Leroy%20Gardner%20-%20EN%201993-1-14%20Design%20Assisted%20by%20Finite%20Element%20Analysis.pdf) do cálculo tradicional do Eurocode | Estrutura em barras; casca e sólido só no nó que interessa | Fonte |

### Etapa 5: análises avançadas

| Questão | O que mostram | Decisão | Lido |
|---|---|---|---|
| Qual imperfeição usar? | A norma manda usar a forma que dá a menor resistência. Gardner (link acima) recomenda [testar os 6 primeiros modos](https://bcsa.org.uk/upload/Resources/The%20Future%20of%20Steel/Presentations/Prof.%20Leroy%20Gardner%20-%20EN%201993-1-14%20Design%20Assisted%20by%20Finite%20Element%20Analysis.pdf), um por vez, e ficar com o menor | O programa roda os 6 sozinho. Na alma ao corte, a amplitude inicial é [altura/200](https://real.mtak.hu/246886/1/cepapers-2026-Radwan-EvaluationofShearBucklingResistanceforNumericalModelBasedDesignofSlenderPlated.pdf) | Fonte |
| Quanto descontar pela incerteza do modelo? | [Mais de 30 ensaios por tipo de falha](https://real.mtak.hu/247143/1/Overviewofthemodelfactorforshell-typeFE-modelsofsteelI-sectiongirders.pdf) deram 1,07 em flexão, 1,06 em corte e 1,01 em carga concentrada. Os autores avisam que os valores valem para o modelo deles | O fator é declarado no memorial, com a origem. O programa calcula o próprio quando tiver ensaios | Fonte |
| Como seguir a peça depois da flambagem? | Comprimento de arco, com [revisão crítica de 2022](https://comptes-rendus.academie-sciences.fr/mecanique/item/10.5802/crmeca.112.pdf) | Motor rápido, porque o CalculiX não tem | Resumo |
| Que amortecimento usar? | [De 2 a 3 % em estrutura soldada e 5 % em parafusada](https://cdm.ing.unimo.it/dokuwiki/_media/wikipaom2017/tom_irvine_damping_in_bolted_and_welded_joints.pdf), com grande variação nos ensaios | Você declara; o programa mostra a faixa e a origem | Resumo |
| Dá para achar a melhor cota sem rodar centenas de vezes? | [Modelos reduzidos](https://arxiv.org/pdf/2411.09525) exploram as opções, e só as melhores vão para o cálculo completo | Mesma ideia; o resultado final é sempre o cálculo completo | Resumo |
| Carga cíclica com plasticidade? | O ajuste do material [não é único](https://link.springer.com/10.1007/s00707-020-02851-z): métodos aceitos dão parâmetros diferentes | Fica fora, até haver ensaio do material | Resumo |

### Em todas as etapas

| Questão | O que mostram | Decisão | Lido |
|---|---|---|---|
| O maior erro é do programa ou de quem usa? | Numa [rodada com dez analistas](https://www.nrc.gov/docs/ml1824/ML18242A007.pdf), a diferença entre eles foi grande. Outro estudo liga a dispersão à [experiência de quem usa](https://repository.tudelft.nl/file/File_ebebf5b6-cf8b-4d3c-86bd-23a677fca4ae?preview=1) | Padrões fortes, poucas opções à vista, e toda mudança de padrão registrada no memorial | Resumo |
| A tela aguenta modelo grande? | Um navegador mostrou [137 milhões de triângulos a 30 quadros por segundo](https://arxiv.org/pdf/2009.03254), numa placa melhor que a sua | A tela não deve ser o gargalo. O cuidado é enviar só a superfície, e o interior quando houver corte | Fonte |
| Onde há casos confiáveis para conferir? | Uma [edição especial](https://pmc.ncbi.nlm.nih.gov/articles/PMC11190467/) reúne ensaios e modelos não lineares de aço com os dados abertos | Entram na lista de casos de referência das etapas 3 a 5 | Fonte |

## Caminho

### Provas (antes de qualquer tela)

Experimentos pequenos, guardados em `experimentos/gbcad/` para poderem ser repetidos. Se uma falhar, o plano muda antes de gastar trabalho.

| Prova | Pergunta | Passa se |
|---|---|---|
| 1. Desenho | Whittle ou brepjs? E, com o nosso nome de face por cima, a carga fica na face certa quando a cota muda? Inclui os casos em que o artigo derrubou o Onshape | Em 20 peças com cotas variadas e nos 4 casos abaixo, nenhuma troca em silêncio, nenhuma pergunta quando só a medida mudou, e 50 operações refeitas em até 1 s. Se os dois falharem, OpenCASCADE no servidor |
| 2. Cadeia | STEP do SolidWorks até a tensão na Bancada, com que diferença do Simulation? O nome da face sobrevive do navegador até a malha? Há [relato de perda no Netgen](https://forum.ngsolve.org/t/merged-mesh-boundaries-names-problem/3053) ao juntar peças. Mesma peça também no [PrePoMax](https://prepomax.fs.um.si/), gratuito, que usa Netgen e CalculiX | Deslocamento até 2 % e tensão até 5 %, longe de cantos vivos |
| 3. Tamanho | Quanto cabe e quanto demora no PC, na VPS e no navegador: direto, direto comprimido e iterativo, em sólido e em casca? | Tabela medida de incógnitas, tempo e **pico de memória por fase**, com um solucionador escolhido para cada tipo de peça |
| 4. Chapas | Quem acerta chapas em ângulo com malhas diferentes: FEMaster, Axia, elemento próprio ou casca do CalculiX? | Até 2 % do valor de referência, nenhum modo perdido ou falso, e os três testes abaixo; fica o mais rápido entre os que passam |

**Casos obrigatórios da prova 1**

1. Corte coplanar: o perfil do corte encosta exatamente na borda da face que tem a carga.
2. Filete que cresce até o vértice passar de 3 para 4 arestas.
3. A mesma peça refeita no OpenCASCADE 7.8.1 e no 8.0.1. As duas versões já convivem no plano.
4. STEP importado, com furo novo e depois trocado por uma revisão do arquivo.

Nos casos 1, 2 e 4, parar e perguntar é resposta certa. Trocar de face calado reprova.

**O que a prova 3 mede**

- **Pico de memória do processo inteiro**, em quatro fases: preparo da matriz, montagem, fatoração e solução. No Windows, a falta de memória costuma travar o PC usando o disco; na VPS, o Linux encerra o processo. O limite precisa valer nos dois.
- **Solucionadores diretos:** SPOOLES, PaStiX e, se a licença permitir, PARDISO.
- **Pré-condicionadores do iterativo**, em tetraedros de 10 nós com alongamento 1, 5, 10 e 20:

| Pré-condicionador | Onde roda | Papel |
|---|---|---|
| Jacobi (escala da diagonal) | CalculiX | Referência: o que menos gasta memória |
| Cholesky incompleto | CalculiX | Converge melhor, com mais memória |
| AMG, informado dos [6 movimentos de corpo rígido](https://arxiv.org/pdf/2202.09056) | Motor rápido, com a biblioteca AMGCL (MIT) | Candidato principal para sólido grande |

Passa quem chega ao resultado do direto com diferença de até 0,1 %, em todos os alongamentos.

**Os três testes de giro da prova 4**, em chapas coplanares, em ângulo de 90°, 30° e 5°, e em barra ligada à chapa:

1. **Peça solta:** aparecem exatamente 6 movimentos livres. A mais é modo falso; a menos é trava indevida.
2. **Rigidez artificial 10 vezes maior e 10 vezes menor:** deslocamento, frequência e flambagem mudam menos de 1 %.
3. **Barra perpendicular à chapa, em torção:** o resultado se estabiliza ao refinar a malha.

O condicionamento da matriz e o resíduo da solução são registrados em todos os casos e viram aviso.

### Etapas

| Etapa | Desenho | Simulação |
|---|---|---|
| 1. Peça maciça | Esboço, extrusão, corte, furo, filete, chanfro, importar STEP | Estática linear, teste de malha, memorial |
| 2. Chapas e soldas | Chapa com espessura, revolução, padrões, espelho, cordões de solda | Casca, solda como vínculo, esforço no cordão, frequência, flambagem linear. Fadiga no pé da solda em modelo próprio, só onde for ligada |
| 3. Montagem | Encaixes entre peças, interferência, parafusos | Contato, atrito, aperto, plasticidade em sólido e casca. Parafuso como mola (rápido) ou sólido (detalhado) |
| 4. Estrutura com detalhe | Nó montado a partir do esqueleto do modelo, com trechos de barra de 2 a 3 alturas do perfil | Barra, casca e sólido juntos; esforços do modelo aplicados nas pontas |
| 5. Avançado | Varredura e transição entre perfis | Flambagem não linear com imperfeição, térmica, vibração forçada, busca da melhor cota |

Cada etapa sai completa: tela nos dois idiomas, testes, memorial e guia. Prazo só depois das provas, com base no que elas medirem.

## Como cada resultado será conferido

1. **Conta fechada:** viga em balanço, placa com furo, coluna de Euler, contato de Hertz e frequências de viga.
2. **Casos publicados:** NAFEMS (LE1, LE3, LE10 e os de frequência), cascas clássicas e os [exemplos de ligações do CBFEM](https://www.ideastatica.com/support-center/cbfem-book-component-based-finite-element-design-of-steel-connections), feitos com universidades. O relatório técnico da EN 1993-1-14 também traz casos de referência.
3. **Um motor contra o outro**, no que os dois fazem.
4. **SolidWorks:** a mesma peça nos dois, comparada na Bancada. Os candidatos são a cantoneira e a chave que você já rodou.
5. **Ensaios publicados com dados abertos**, para o não linear (etapas 3 a 5).
6. **Em todo estudo:** soma das reações igual à carga, nenhuma peça solta e, em frequência e flambagem, contagem dos modos. Sem isso, o parecer fica bloqueado.

Os itens 1 a 3 verificam se a conta está certa. Os itens 4 e 5 mostram se o modelo representa a peça. A norma americana [ASME V&V 10](https://webstore.ansi.org/standards/asme/asmevv102012) trata os dois separados, e o memorial fará o mesmo.

O parecer passa a declarar o caminho, como na norma europeia: **resultado que ainda vai a uma verificação de norma**, ou **resistência tirada direto do modelo**. No segundo caso, a norma pede tratar a incerteza do modelo com um fator próprio, que vale 1,0 quando o Eurocode já tem fórmula para aquela falha.

### O memorial em duas partes

| Parte | Conteúdo | Quando aparece |
|---|---|---|
| **A. Verificação normativa** | Estados limites últimos e de serviço, com as combinações e os coeficientes da NBR 8800:2025 | Sempre que o estudo for a uma verificação de norma |
| **B1. Conferência numérica** | Reações, peça solta, contagem de modos, convergência de malha, comparação com casos de referência, padrões alterados | **Sempre.** Se falhar, a parte A não aprova |
| **B2. Critério complementar** | EN 1993-1-14:2025: imperfeições, incerteza do modelo e validação | Só quando você ligar, com o nome da norma em cada item |

- Os coeficientes das duas normas nunca se misturam numa conta só. Se você usar o fator europeu num projeto pela NBR, o memorial mostra os dois separados e registra que a escolha foi sua.
- A ASME V&V 10 é citada como método de conferência, não como critério de aprovação.
- A separação aproveita o `parecer.py`, que já marca a natureza de cada regra e já trata bloqueio antes de aprovação.

Os casos entram em `backend/app/calculo/fea/casos_de_referencia/`, que o memorial já cita.

## Riscos

| Risco | Controle |
|---|---|
| Referência de face falhar em filetes e cortes complexos | Prova 1 antes de tudo; na dúvida, perguntar |
| Filete do OCCT falhar onde o SolidWorks consegue | Mostrar a aresta e o raio que cabe; a peça segue sem o filete, ou entra por STEP |
| Quem usa confiar num número errado | Bloqueio do parecer, erro apontado no 3D e padrões registrados no memorial |
| Depender de projeto novo ou de poucos autores (Whittle, brepjs, FEMaster, Axia) | Provas 1 e 4. As licenças permitem guardar uma cópia nossa e seguir sem o autor |
| O desenho 3D crescer sem fim | Só entra a operação que um dos seus quatro trabalhos exige |
| Contato e plasticidade não convergirem | Carga em passos automáticos, diagnóstico em português e último passo bom guardado |
| Simulação derrubar o site na VPS | Processo separado, com limite de memória, núcleos, tempo e disco |
| Resultados encherem o disco (cerca de 43 GB livres no PC) | Guardar entrada e resumo; o campo completo pode ser apagado e recalculado |
| Licença, no site ou instalado | Regras abaixo, montadas desde a primeira prova. Conferir com um advogado antes da venda |
| Patente, se for vender fora do Brasil | Há patentes americanas sobre [nome de face](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12293135) e [parafuso criado sozinho](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10303809) para simulação. Entram na mesma consulta |

### Como cada licença será respeitada

| Programa | Licença | Como entra |
|---|---|---|
| Whittle | MPL-2.0 | O nosso código fica em arquivos e pacotes próprios. Arquivo dele que mudarmos é publicado, com o endereço informado no programa |
| OpenCASCADE no navegador | LGPL-2.1 com exceção | Arquivo `.wasm` separado e trocável, nunca fundido ao nosso código |
| Netgen com o OpenCASCADE dele | LGPL-2.1 | Pasta própria, com DLLs trocáveis (no Linux, `.so`), em processo separado. As duas versões do OpenCASCADE nunca se carregam no mesmo processo |
| CalculiX | GPL | Programa separado, com troca só por arquivo, e o código-fonte à disposição |
| fTetWild | MPL-2.0 | Programa separado. Ele leva junto a GMP ou a MPIR, com licença própria a conferir |
| brepjs, FEMaster, Axia, AMGCL | Apache-2.0 ou MIT | Podem entrar no nosso código, com o aviso de autoria |

As provas já montam o pacote desse jeito, com a lista de bibliotecas, versões e licenças gerada junto. Falta conferir, no pacote pronto do Netgen, se as DLLs do OpenCASCADE podem mesmo ser trocadas.

## O que ainda depende de você

Nada disto impede o começo. Cada item trava só a parte indicada.

- **Uma peça em STEP com o estudo linear dela no SolidWorks**, para fechar a prova 2. Até lá, ela anda com peças de resultado conhecido.
- **Capacidade da VPS** (núcleos e memória), para a parte da prova 3 que roda lá.
- **Instalar ferramentas de compilação no seu PC**, para a prova 4. Não encontrei `cargo` nem `cmake` instalados. Peço antes de instalar qualquer coisa fora da pasta do projeto.
- O pedido de 26/12 (CONTINUACAO.md, 11.58) continua pausado enquanto o GB CAD anda.
- O que a NBR 8800 exige de análise numérica. O PDF dela não está em `backend/normas_pdf`, e na busca só achei trabalhos que a citam. Confirme também o ano na capa: o programa usa **2025**, a seu pedido, mas todas as fontes que achei falam em **2024**.

## Livros de apoio

Servem de base na hora de escrever cada parte. Nenhum foi lido para este plano: conferi só o assunto e o acesso.

| Livro | Para quê | Acesso |
|---|---|---|
| Bathe, *Finite Element Procedures* (2ª ed.) | Elementos, casca, solução de sistemas, autovalores | Pago; as [aulas do MIT](https://ocw.mit.edu/courses/res-2-002-finite-element-procedures-for-solids-and-structures-spring-2010/) são abertas |
| Belytschko e outros, [*Nonlinear Finite Elements for Continua and Structures*](https://www.schweitzer-online.de/en/buch/Belytschko/Nonlinear-Finite-Elements-for-Continua-Structures/9781118632703/B369439/) | Casca e contato não lineares, com código | Pago |
| Zienkiewicz e Taylor, [*Solid and Structural Mechanics*](https://shop.elsevier.com/books/the-finite-element-method-for-solid-and-structural-mechanics/zienkiewicz/978-1-85617-634-7) (7ª ed.) | Contato, superfícies coladas, casca | Pago |
| Felippa, [*Nonlinear Finite Element Methods*](https://library.wolfram.com/infocenter/Courseware/224/) | Estabilidade e solução não linear, com foco em programar | Notas de curso na internet |
| Patrikalakis e Maekawa, [*Shape Interrogation*](https://web.mit.edu/hyperbook/Patrikalakis-Maekawa-Cho/) | Curvas, superfícies e interseções do CAD | Aberto |
| Hoffmann e Vaněček, [*Fundamental Techniques for Geometric and Solid Modeling*](https://www.cs.purdue.edu/cgvlab/www/resources/papers/Hoffmann-Ctrl_and_Dynamic-1991-Fundamental_Technique_for_Geo_and_Solid_Modeling.pdf) | Modelagem de sólidos | Aberto (relatório de 1991) |
| NAFEMS [HT50](https://nafems.org/publications/resource_center/ht50) e [HT15](https://www.nafems.org/publications/resource_center/ht15/) | Parafusos e rebites; contato e atrito, para quem calcula | Pago |
| Long Yuqiu, Cen Song e Long Zhifei, 《新型有限元论》 | Elementos novos, da escola chinesa | Pago, em chinês |

## Fontes e quanto foi lido

- **Abertas e lidas nas partes que interessam:** as marcadas "Fonte" nas tabelas por etapa, mais o artigo das referências em CAD (PLDI 2023), o do Gmsh 5, a introdução à EN 1993-1-14, o manual teórico do IDEA StatiCa (2017), o manual do CalculiX 2.24, o artigo do AMGCL, o do iterativo em casca fina (feito para tecido), o método de Manchester, a [revisão chinesa sobre restrições geométricas](http://www.mmrc.iss.ac.cn/~xgao/paper/gcs-survey.pdf) (Gao e Jiang, 2004), parte do artigo sobre o NovaSolver, trechos do código do OndselSolver e as páginas dos projetos. Na revisão 4.1: as perguntas e respostas da MPL, a descrição do histórico do OpenCASCADE, o aviso do IDEA StatiCa sobre fadiga e dois relatos de memória no fórum do CalculiX, que são casos de usuários, não medições nossas.
- **Só pelo resumo da busca, a abrir antes de usar:** as marcadas "Resumo", mais velocidade do WebAssembly, cálculo no navegador com placa de vídeo, CrownCAD e AMCAX, as patentes, MITC4+/D, memória dos solucionadores do SolidWorks, compressão da fatoração, pontos de leitura do IIW para os tipos "a" e "b", crítica ao IPC, superfície média, ASME V&V 10 e PrePoMax.
- **O site não deixou ler automaticamente:** estratégias de modelagem (UPV), a rodada do IIW sobre tensão em solda (EPFL) e os artigos da revista chinesa de CAD (jcad.cn). Devem abrir no seu navegador.
- **Procurado e não achado:** taxa de falha do Netgen em STEP reais, comparação direta de métodos de autovalor em flambagem, livro chinês específico de aço por elementos finitos e artigo chinês sobre contato automático em montagens. As provas e a etapa 3 terão de medir os dois primeiros.
- **Vistas e não adotadas:** [SimScale](https://www.simscale.com/blog/fea-online-structural-analysis-code_aster-simscale/), que confirma o modelo (simulação no navegador com Code_Aster e CalculiX no servidor). O Code_Aster fica de reserva, porque é feito para Linux. A [análise sem malha da Intact](https://intact-solutions.com/intact_docs/about/core_technology.html) só cobre linear, frequência e térmica.
- **Não lida:** a própria EN 1993-1-14, que é paga. Será preciso tê-la para citá-la no memorial.

## Ordem de execução

O trabalho sai em fatias, cada uma com testes, commit e push, no ramo `claude/gb-cad`, criado a partir da versão atual.

| Passo | O que sai | Termina quando |
|---|---|---|
| 0. Registro | Este plano em `documentation/plano_gb_cad.md`, citado no CONTINUACAO.md | Commit e push |
| 1. Prova 1 | Whittle × brepjs, com o nosso nome de face | Relatório medido e motor de desenho escolhido |
| 2. Provas 2 e 3 | STEP → malha → CalculiX → resultado, com tempo e memória | Tabela medida no PC; a parte da VPS espera por você |
| 3. Seção GB CAD | Área nova, lista de peças, esboço, extrusão, corte e importar STEP, com gravação | Você abre o programa, desenha uma peça e ela continua lá amanhã |
| 4. Primeira simulação | Material, apoio, carga, malha, estática linear, resultado em 3D e memorial | Viga em balanço e placa com furo batem com a conta fechada |
| 5. Fim da etapa 1 | Furo, filete, chanfro, Testar cotas e teste de malha com um botão | Metas de "impecável" medidas |
| 6. Prova 4 | Escolha do motor rápido | Tabela dos candidatos |
| 7. Etapas 2 a 5 | Chapas e soldas, montagem, estrutura com detalhe, avançado | Casos de referência de cada etapa |

- **ADR 0014** (GB CAD) é escrito depois das provas 1 a 3, com o que elas medirem, e completado depois da prova 4. Ele também registra que o GB CAD é 3D por decisão sua.
- **Eu paro e pergunto** se uma prova reprovar os dois candidatos, se for preciso instalar algo fora do projeto, antes de publicar na VPS e ao fim de cada etapa, para você testar.
- **É um projeto longo**, para muitas sessões. O CONTINUACAO.md recebe o ponto de parada a cada fatia.

### Conferência de cada fatia

1. `uv run pytest -n 4`, `ruff` e `mypy` no backend; `pnpm typecheck`, `pnpm test` e `pnpm build` no frontend.
2. `python migration/verificar_nucleo.py`: o núcleo original continua intacto.
3. Depois de mudar rota ou formato: `exportar_openapi.py` e `pnpm api:tipos`.
4. A tela aberta de verdade no navegador, em 1920×1080 e 2560×1440, nos dois idiomas e nos temas claro e escuro.
5. Um teste com o módulo bloqueado: a API do GB CAD tem de responder 403.
6. Os casos de referência da fatia, com a diferença escrita no relatório.
