# Padrão visual das páginas e páginas a melhorar

Pedido do usuário em 14/12/2026, sobre o programa publicado na VPS.

## Pedidos

1. Todas as páginas com a mesma qualidade visual, padronizadas. A referência é o Montador; o
   exemplo do problema foi a página Vigas de piso.
2. "Nova montagem" deve perguntar o tipo (mecânica, fluidos, térmica ou processos).
3. Páginas migradas de forma pobre são refeitas aos poucos. Manter a lista abaixo.
4. Onde há desenho, poder digitar os valores no próprio desenho, com o desenho ocupando bem a
   página. Os valores continuam editáveis também no painel.

## O padrão (aprovado em 14/12/2026)

Pensado para telas FHD (1920×1080) e QHD (2560×1440), usando os três lugares da estação:

- **centro**: título, barra do item (escolher, nome, novo, apagar, registrar, Word, gravar) e o
  desenho grande;
- **painel da direita** (Inspetor): no alto, sempre à vista, a resposta (atende ou não,
  aproveitamento, o que governa e os números principais); embaixo, os dados em grupos que fecham,
  um campo por linha;
- **painel de baixo**: todas as informações, em abas (verificações ou resultados primeiro, depois
  tabelas, comparações, hipóteses e avisos);
- na tabela de verificações, a mais crítica vem primeiro e a fórmula aparece ao abrir a linha;
- no desenho, os valores que são dados de entrada são clicáveis e se editam ali mesmo;
- a tela abre calculada com os valores iniciais, avisando que são de exemplo, e refaz a conta a cada
  mudança, com o resultado anterior apagado de leve até chegar o novo.

Componentes: `frontend/src/modules/plataforma/TelaDeCalculo.tsx` (`TelaDeCalculo`, `Resposta`,
`Grupo`, `ListaDeValores`), `frontend/src/components/DesenhoEditavel.tsx` (valores no desenho) e
`GrupoComAjuda` e `TabelaDeVerificacoes` em `frontend/src/modules/metalica/comum.tsx`. No registro
de telas (`modulo.tsx`) a ferramenta pede `inspetor: LugarDoInspetor` e `inferior: LugarInferior`.

## Situação por página

| Página | No padrão | Valores no desenho |
|---|---|---|
| Vigas de piso | feito | feito |
| Flambagem de colunas | feito | feito no desenho da coluna (L, L_x, L_y e apoios); a seção ainda edita no painel |
| Verificações de ligações, bases, fadiga e incêndio (`CentroDaVerificacao`, 9 ferramentas) | feito | feito na emenda de pilar, ligação rígida, nós tubulares e contraventamento por chapa de nó; nas ligações estruturais e na placa de base, onde o desenho é imagem, as medidas vão em etiquetas em cima dele |

Nas verificações do `CentroDaVerificacao`, os campos têm o nome da página original por ferramenta
(`steel.f.<ferramenta>.<campo>`, em pt-BR e inglês), as escolhas são listas fechadas com as listas do
núcleo (`backend/app/calculo/metalica/opcoes_das_ligacoes.py`) e nomes legíveis (`steel.o.<campo>.<valor>`),
e o inspetor separa os campos nas seções da página original (`gruposDasLigacoes.ts`), escondendo os que só
valem com outro ligado. Falta: a ajuda de cada campo (os textos `AJUDA` do original) e os textos de
resultado que vêm do núcleo, que seguem só em pt-BR.
| Fluidos: Rede de tubos | feito | feito (caixa ao lado do nó ou do tubo clicado) |
| Fluidos: Tanques e linhas no tempo | feito | feito (etiquetas sobre a animação) |
| Térmica: Circuito fechado | feito | feito (caixa ao lado do ponto ou do tubo clicado) |
| Térmica: Calor no tempo | feito | feito (etiquetas sobre a animação) |
| Contenção lateral | feito | feito (etiquetas sobre o desenho) |
| Montadores de fluidos, térmico e de processos (entrada) | cartões com desenho, por assunto; um clique abre o modelo | não se aplica |
| Materiais do projeto e Cálculos externos | lista e ficha, cadastro em partes que fecham | não se aplica |
| Configurações | feito; favoritos na tela inicial e nome nos cadastros | não se aplica |
| Fórmulas recebidas (em cada área) | cartões com a fórmula escrita | não se aplica |
| Elementos de máquinas: Cálculo de peças | feito | feito (cotas do croqui) |
| Elementos de máquinas: Ajustes e tolerâncias | feito | sem dados no desenho |
| Análises avançadas (4 ferramentas) | feito | feito no círculo de Mohr e na análise estática (tensões e θ); fadiga e sensibilidade só têm gráficos de resultado |
| Cargas e vento (5 ferramentas) | feito | feito em vento (edificações e abertas) e cargas do esqueleto, como etiquetas sobre a cena 3D; plano e casos de carga não têm desenho |
| Modelo estrutural: consultas (7 ferramentas) | feito | sem número para digitar: só consultam o modelo importado |
| Modelo estrutural: Origem do modelo e Enviar do Robot | só importam; seguem como página | sem desenho |
| Vigas e eixos (conjunto), Análise sobre desenho, Desenhar seção, Variáveis | editores próprios; a avaliar | a avaliar |
| Base técnica e demais páginas de consulta | a avaliar: não têm resposta de cálculo | sem desenho |

## Páginas pobres, a refazer

### Vento em estruturas abertas (CV-002), o exemplo do usuário

Refeita a partir de `app_pages/vento_estrutura_aberta.py`, `vento_aberto_ui.py` e `vento_barras_ui.py` do
original. Tem os dois métodos, o quadro "O que esta página não faz", a identificação que segue para o registro
e o memorial, perfis do catálogo ou medidas informadas, indicadores no inspetor e resultados em abas com uma
linha de explicação. O 3D em WebGL usa a cena do núcleo, com as forças de cada pórtico. O diagrama por nível
inclui a cortante do andar. No modo barra a barra, as barras vêm do esqueleto do projeto, de um arquivo ou são
digitadas.

A vista "O que o vento vê" (área de sombra de frente, por direção) alterna com o 3D no centro. A aba "Barras do
modelo" muda uma barra do esqueleto só na conta do vento: tirar, trocar perfil, medida ou direção da alma.

Diferença que fica em relação ao original: as coordenadas de uma barra do esqueleto não se editam aqui (vêm do
modelo; para barras fora dele, use "Digitar barras").

### Ideias dos esboços, ainda sem comportamento

Apareceram nas imagens de discussão e não foram construídas: "ganhar folga", "até que vão atende?"
e as vistas de momento e cortante na viga.

### A levantar

As demais páginas de `frontend/src/modules/cargas` e `modelo` ainda precisam ser comparadas com as
do programa antigo, uma a uma.

## Revisão de UX, rodada 2 (Estruturas, Análise sobre desenho, Seção, Bibliotecas, Documentação)

Conferida em 1920×1080 (pt-BR) e 2560×1440 (inglês).

### Tela em inglês ainda em português

- Estruturas (`modules/conjuntos`): os modelos prontos (Viga biapoiada, Pórtico simples…), os
  nomes das peças deles, o quadro "Como montar", os botões da prancheta ("Cotas das peças",
  "Cotas dos eixos", "Ortogonal", "Grade") e as dicas estão escritos direto no código, em português.
- Montador, Análise sobre desenho e Seção (`formula-studio`, `analise-desenho`, `secao`): têm o mesmo
  problema, em menor escala.
- Biblioteca de blocos: os nomes dos blocos, os grupos e os 47 modelos prontos vêm em português.
- Elementos de máquinas: os 514 nomes de campo e as 640 ajudas vêm do núcleo em português e não
  têm tradução.
- Base técnica: as opções "Plataforma de equipamentos" e "Informada pelo projeto" ficam em português.

### Telas vazias

- Estruturas, Estudo de seção e Análise sobre desenho, sem documento aberto, mostram só o botão de
  criar, mesmo quando o projeto já tem documentos desse tipo (o Montador já lista as montagens do
  projeto: dá para fazer igual).
- Estudo de seção, vazio, tem o título "Desenhar seção" e nenhuma frase do que a ferramenta faz.

### Outros

- Documentação do projeto: o resumo conta "Desenhar seção: 0", com o nome antigo da ferramenta.
- Biblioteca de blocos: o cabeçalho repete "SEÇÃO · SEÇÃO"; a saída aparece como "saida", o nome
  interno; e o texto avisa que a documentação "está pendente na matriz de equivalência", uma nota de
  desenvolvimento.
- Biblioteca de blocos em 2560×1440: o conteúdo para em ~770 px e metade da tela fica vazia.
- Estruturas: o quadro "Como montar" ocupa o alto do inspetor o tempo todo e empurra as opções da
  estrutura para baixo; poderia recolher. A dica da ferramenta, no alto da prancheta, é cortada em
  1920×1080.
