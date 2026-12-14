# GBEnger Studio em módulos: regras de projeto e plano de migração do restante do programa antigo

Revisão 0, 11/12/2026. Este documento define como o site **GBEnger Studio** se divide em
plataforma, módulos e ferramentas. Também define onde fica o cálculo, como um módulo é liberado ou
bloqueado para uma conta e como as demais páginas do programa antigo ("Mecânica Toolkit",
`fologyia/engenering` no commit `7d2e5b2`) entram, divididas em frentes que podem correr em
paralelo.

As regras do §1 do [CONTINUACAO](../CONTINUACAO.md) continuam valendo. As daqui se somam a elas.
As decisões estão nos ADRs:
- [0006](adr/0006-modulos-e-liberacao.md): módulos e liberação;
- [0007](adr/0007-nucleo-de-calculo-unificado.md): núcleo de cálculo unificado;
- [0008](adr/0008-cena-3d-webgl.md): cena 3D em WebGL;
- [0009](adr/0009-idioma-da-tela.md): idioma da tela.

Cada página tem uma linha na [matriz de equivalência](matriz_equivalencia.csv).

## 0. Decisões do usuário (11/12/2026)

- **Acesso:**
  - conta por pessoa, com login;
  - o administrador escolhe os módulos de cada conta;
  - no começo, tudo fica liberado para todos.
- **Projetos:** cada conta vê os próprios projetos e o administrador vê todos. Compartilhar fica para depois.
- **2D e 3D:**
  - o Montador de fórmulas e Estruturas (o que nasceu no Studio) são 2D. O 3D ali só com decisão nova, e é improvável;
  - os módulos que vêm do original mantêm o 3D que têm;
  - **todo o 3D sai do SVG e vai para WebGL**, ou algo melhor, se houver.
- **Memorial:** como no original, um **memorial geral** do projeto ou um **memorial separado por componente**, aproveitando o código Word/PDF do original.
- **Núcleo de cálculo unificado:** toda a conta num só lugar, que atende todos os módulos conforme a necessidade.
- **Cópia:** pode copiar código do programa antigo.
- **Idioma:** o programa também em inglês, só na tela. Word e PDF ficam em pt-BR por enquanto.
- **Escopo:** o plano cobre todas as frentes, sem eleger uma prioritária.

## 1. O que o programa antigo faz (vistoria de 11/12/2026)

O programa serve para **levantar as informações, registrar e fazer as verificações** de estruturas
metálicas industriais, junto com o modelo do SolidWorks ou do Robot. Também traz ferramentas
avulsas de elementos de máquinas, análises, fluidos e térmica.

O fluxo de um projeto de estrutura (`docs/fluxo_do_projeto.md` do original) é: **base técnica →
ações (cargas do esqueleto, vento) → plano de cargas e combinações → verificações (com o modelo) →
memorial**.

| Parte | Tamanho | Observação |
|---|---|---|
| Páginas (`app_pages/`) | 68 arquivos, 36,9 mil linhas | O menu está em `core/navegacao.py`, com áreas, grupos, seções e `outros_nomes` para a busca. |
| Componentes de tela (`components/`) | 102 arquivos, 39,3 mil linhas | São 10 editores em JS: pranchetas de blocos, análise, rede, circuito, equilíbrio e viga, além do esboço, do croqui editável e da animação. |
| Núcleo (`core/`) | 317 arquivos, 197 mil linhas | O Studio tem 200. **Faltam 117 (51 mil linhas)**; as páginas pendentes usam 112 deles. |
| Testes | 286 arquivos | 173 já estão em `backend/tests/` (vento, ligações, Robot, SolidWorks, fluidos, térmica, incêndio…). |

**Onde está a conta.** No original, a conta já está quase toda no núcleo, e as páginas cuidam só
da tela (`docs/arquitetura_modular.md`). Nos componentes restam cerca de 1,9 mil linhas de conta,
quase todas de figuras (`figuras_vento`, `wind_figures`, `figuras_estrutura`). Quem espalhou conta
fora do núcleo foi o próprio Studio: cerca de 8 mil linhas em `backend/app/modules`
(`conjuntos/portico`, `equilibrio`, `trajetoria`, `fisica`, `estrutura.py`, `vigas.py`,
`secoes.py`, `formulas/sessao.py`…).

**3D.**
- O original tem uma cena 3D própria em Python (`core/cena_3d.py`): barras com o perfil de verdade, chapas, setas, cargas, reações, apoios e rótulos.
- A cena vira um `Desenho2D` projetado pelo algoritmo do pintor, que sai em SVG na tela e em PNG no Word (`cena_3d_png`).
- O desenho em Python é lento, por isso há o limite `LIMITE_DE_FACES`.
- O 3D aparece em 24 páginas:
  - Base técnica e Guia;
  - 4 das 5 de Cargas e vento;
  - 5 das 9 do Modelo estrutural;
  - 13 das 21 da Estrutura metálica.
  - (O plano contava também Tanques e linhas; a página não tem 3D, só as cenas do tocador.)
- Os desenhos 2D do núcleo (`desenho_2d`, `desenho_*`) são a mesma figura na página e no memorial.

**Memorial** (`docs/memorial_de_calculo.md` do original). São dois documentos, os dois a partir do
**registro técnico v2** (`technical_records`: entradas, resultados, método, vínculos e
`hash_calculo`):
- **memorial separado:** o trecho de uma peça para colar no memorial oficial. Não tem capa, os títulos não são numerados, as legendas usam campo SEQ e as contas saem como equações do Word (`memorial_trecho`, `word_documento`, `equacao_word`, `graficos_memorial`);
- **relatório geral:** capa, resumo, quadro, um capítulo por cálculo, "o que não passou" e conclusão, em Word e PDF. Usa `project_report.montar_modelo_relatorio`, `report_plugins`, `memorial_verificacoes`, `record_charts` e `memorial_do_projeto` (juntar o projeto: um de cada, na ordem do projeto).

A maior parte desse código já está copiada. Faltam `memorial_do_projeto`, `memorial_estrutura`,
`memorial_anglo`, `project_validation`, `validation_plugins`, `project_records` e o registro e o
Word de várias páginas.

**Dados do projeto que as páginas compartilham** (chaves do documento do projeto no original):
- identificação: cliente, código, tag, área, responsável, verificador, aprovador e situação;
- `base_tecnica`, `criterios_projeto`, `normas`, `materiais_projeto`, `componentes` (escopo físico);
- `checklist`, `tarefas`, `planejamento`;
- `plano_de_cargas`, `casos_carga`, `combinacoes_carga`;
- `esforcos_do_modelo`, `geometria_do_modelo`, `lista_de_material`;
- `registros_tecnicos`, `configuracao_relatorio`, `anexos`.

**Acesso.** Só uma senha opcional para o aplicativo inteiro (`core/acesso.py`). A liberação por
módulo é nova.

## 2. Estrutura do site

**GBEnger Studio** → **Plataforma** (sempre liberada) + **Módulos** (unidade de liberação) →
**Ferramentas** (telas e tipos de documento) → **Modos** (Modelo, Resultados, Exploração,
Memorial…). Por baixo de tudo fica um **Núcleo de cálculo** único.

Navegação:
- **Global:**
  - Projetos | Engenharia | Bibliotecas | Documentação;
  - Administração, só para administradores;
  - Configurações e o seletor de idioma.
- **Engenharia:**
  - o trilho tem um ícone por módulo, com cadeado quando o módulo está bloqueado para a conta;
  - o explorador mostra as ferramentas do módulo, agrupadas nas seções do original ("Barras e vigas", "Ligações e bases"…);
  - a busca (Ctrl+K) acha ferramentas pelo nome e pelos `outros_nomes` de `core/navegacao.py`.

| Módulo (id) | Ferramentas | 3D no original | Situação |
|---|---|---|---|
| Plataforma | Visão geral, carteira, painel do projeto, roteiro, base técnica, Variáveis, Bibliotecas (Desenhar seção, perfis, materiais, normas, guia, assistente, conversor), Documentação (validação, memorial geral, cálculos externos), Configurações, Conta, Administração | Base técnica, Guia | parcial |
| `calculo`: Cálculo e desenho | Montador de fórmulas, Análise sobre desenho | não (fica 2D) | migrado |
| `estruturas`: Estruturas | vigas, eixos, barras inclinadas e pórticos (inclui o antigo Vigas e eixos) | não (fica 2D) | migrado |
| `cargas`: Cargas e vento | Cargas do esqueleto, Vento em estruturas abertas, Vento em edificações, Plano de cargas, Casos e combinações | 4 de 5 | pendente |
| `modelo`: Modelo estrutural | Origem do modelo, Enviar do Robot, Esforços do modelo, Reações nas bases, Nomes das barras, Pilares, Sensores, Modelo em 3D, Lista de material | 5 de 9 | pendente |
| `metalica`: Estrutura metálica | Barras e vigas (12), Ligações e bases (7), Fadiga e incêndio (2) | 12 de 21 | em migração |
| `maquinas`: Elementos de máquinas | Cálculo de peças (69 casos), Ajustes e tolerâncias | não | pendente |
| `analises`: Análises avançadas | Análise estática, Círculo de Mohr, Análise de fadiga, Análise de sensibilidade | não | pendente |
| `fluidos`: Fluidos | Montador de fluidos, Rede de tubos, Tanques e linhas no tempo | não | migrado |
| `termica`: Térmica | Montador térmico, Montador de processos, Circuito fechado, Calor no tempo | não | migrado |

Desenhar seção fica na plataforma (Bibliotecas), como no original, porque vários módulos usam a
seção desenhada.

## 3. Regras de projeto

### Núcleo de cálculo unificado

1. **Toda conta fica no Núcleo de cálculo.** Ele tem duas partes:
   - `backend/core/` é o núcleo original, copiado sem edição. Só cresce, com `migration/copiar_nucleo.py`, e o manifesto confere;
   - `backend/app/calculo/` é o núcleo do Studio. Para ele vai o cálculo que hoje está em `app/modules`:
     - `conjuntos/portico`, `equilibrio`, `trajetoria`, `fisica`, `validacao`;
     - `estrutura.py`, `vigas.py`;
     - as funções de conta de `secoes.py`;
     - `formulas/sessao`, `eixo`, `buscar`, `explorar`, `comparar`.

   Os módulos (`app/modules/<id>/`) ficam com rotas, formato do documento e orquestração, **sem
   conta**. Um teste confere os imports: só `app/calculo` importa `core`, e um módulo importa só
   `app/calculo` e a plataforma.
2. **Capacidades.** Cada cálculo do Núcleo é uma capacidade registrada, com:
   - id, versão, método e normas;
   - entradas e saídas tipadas, com unidade;
   - os módulos que a usam.

   Uma capacidade comum é escrita uma vez e serve a todos: seções, materiais, combinações de carga,
   flambagem, fadiga, ligações, vento, desenhos 2D e cena 3D. Exemplo: a fadiga serve Estruturas,
   Análises, Cálculo de peças e Fadiga da estrutura.
3. **Execução única.** A trava do núcleo (`engines/nucleo.py`), o subprocesso para conta longa
   (`executor_busca`), o cache pelo hash das entradas e o cancelamento ficam no Núcleo, não nos módulos.
4. **Registro técnico.**
   - Toda avaliação que vai para memorial gera o registro técnico v2 do original (`technical_records`, com `hash_calculo`).
   - O registro alimenta o memorial, a validação, o painel do projeto e os vínculos entre documentos (Rev 04, etapa C).
   - "Registrar no projeto" continua explícito, como no original.
   - Os registros ficam numa tabela `registros`: projeto, documento, versão do documento, módulo, capacidade, conteúdo e situação (atual ou superado).

### Memorial

5. **Dois documentos, com o código do original:**
   - **Memorial separado por componente:** o trecho para colar no memorial oficial (`memorial_trecho`). Tem um botão em cada ferramenta.
   - **Memorial geral:** `project_report.montar_modelo_relatorio` → `gerar_relatorio_industrial_word` / `_pdf`, com `memorial_do_projeto` (juntar), `report_plugins` (um capítulo por módulo) e o perfil "para incluir em outro documento". Fica em Documentação.
   - O consolidado em ZIP de hoje passa a ser opcional.
   - Os memoriais próprios do Studio (Estruturas) passam a sair pelo mesmo caminho: registro, provedor de seção e trecho.
6. **Página e memorial usam a mesma figura** (o `Desenho2D` ou a `Cena` do núcleo). Se o cálculo
   mudou desde o registro, a figura sai e o capítulo diz por quê, como no original.

### 2D, 3D e WebGL

7. **Montador de fórmulas e Estruturas são 2D.** O 3D ali só com decisão nova do usuário.
8. **Todo 3D na tela é WebGL (three.js), nunca SVG.**
   - O Núcleo entrega a `Cena` (as primitivas de `cena_3d`) em JSON.
   - Um componente comum da plataforma desenha a cena: girar, aproximar, selecionar, rótulos e setas, sem o limite de faces do desenho em Python.
   - A projeção em SVG do original (`components/cena_3d_svg`) não é migrada.
   - O código da cena fica pronto para o renderizador WebGPU do three.js, com volta automática ao WebGL.
   - O Word e o PDF continuam com a imagem de `cena_3d_png`, a partir da mesma `Cena`.
   - A paridade compara as primitivas da cena, não os pixels.
   - O 2D (pranchetas, diagramas, `Desenho2D`) continua em SVG.

### Plataforma, módulos e liberação

9. **Catálogo único.**
   - Cada módulo declara um manifesto com estes campos:
     - id estável, em snake_case pt-BR, que nunca muda depois de publicado;
     - título em pt-BR e em inglês, ícone e ordem;
     - as ferramentas, cada uma com seção, `outros_nomes`, tipos de documento e situação (disponível, em migração ou planejado);
     - o prefixo da API;
     - os dados do projeto que o módulo lê.
   - O servidor junta tudo em `GET /api/v1/platform/modules`.
   - Trilho, busca, Visão geral e cadeados leem só dali, como `core/navegacao.py` fazia no original.
10. **A liberação vale no servidor.**
    - Toda rota de módulo exige `exigir_modulo("<id>")`, que responde 403 com "Módulo … não liberado para esta conta".
    - A tela só reflete esse estado.
    - **Política inicial: tudo liberado para todos.** Passar para "por conta" é configuração do administrador, sem mudar código.
11. **Bloquear não apaga nem esconde dados.**
    - O documento de um módulo bloqueado continua no projeto, na Documentação e nos memoriais já emitidos. Abrir esse documento mostra "não liberado".
    - Os dados do projeto e os registros podem ser lidos por qualquer módulo.
    - Atalhos entre módulos ("Verificar no Montador", "Abrir no Montador", "Usar em Estruturas") aparecem desligados, com o motivo.
12. **A plataforma é sempre liberada.** Inclui os **dados do projeto**, guardados como documentos de tipo único por projeto:
    - identificação e responsáveis, com o fluxo de situação de `project_workflow`;
    - base técnica, critérios, normas, materiais do projeto, escopo físico, checklist e tarefas, configuração do memorial.

    Os dados de módulo seguem a mesma ideia:
    - plano de cargas, casos e combinações pertencem a `cargas`;
    - o modelo importado (geometria, esforços, lista de material) pertence a `modelo`.

    Todos podem ser lidos pelos outros módulos.
13. **Contas.**
    - Uma conta por pessoa, com e-mail e senha (`hashlib.scrypt`, sem pacote novo) e papel `admin` ou `usuario`.
    - A sessão usa cookie HttpOnly, Secure e SameSite=Strict, com o token guardado com hash.
    - O uso local (`GBEnger Studio.bat`, localhost) entra direto numa conta local `admin`.
    - A primeira conta de administrador da VPS é criada pelo próprio usuário com `scripts/criar_conta.py`; senhas nunca passam pelo assistente.
    - **Projetos por dono** (`projetos.dono_id`).
    - Como a regra 8 descarta o banco de estrutura antiga, os projetos da VPS são exportados (`gbenger-studio/projeto/v1`) e importados na conta de administrador antes do deploy. O deploy só acontece com o "sim" do usuário.

### Código e frentes

14. **Uma pasta por módulo, com o mesmo id nos dois lados.**
    - Backend: `backend/app/modules/<id>/` (`modulo.py`, `api.py`, schemas), com testes em `backend/tests_studio/<id>/`.
    - Frontend: `frontend/src/modules/<id>/` (`modulo.tsx`), com e2e em `frontend/tests/e2e/<id>.spec.ts`.
    - **Descoberta automática** (`pkgutil` no backend, `import.meta.glob` no frontend): um módulo novo não edita `main.py` nem `Estacao.tsx`.
    - As pastas atuais (`formula-studio`, `analise-desenho`, `conjuntos`, `secao`) ficam onde estão e são mapeadas no manifesto.
    - Um módulo não importa outro: a conversa passa por documentos, registros, vínculos e rotas da plataforma.
15. **Telas genéricas quando o original é declarativo.**
    - O Cálculo de peças usa uma tela para os 69 casos de `core.elementos_base.Caso`, com o catálogo `elementos_catalogo` (áreas, grupos, busca por apelido, mais usados).
    - Os montadores de fluidos, térmico e de processos usam a prancheta do Montador com o catálogo do domínio (`conjuntos_da_biblioteca.dominio`).
16. **Não duplicar motor nem editor** (Rev 04).
    - "Barras, treliças e pórticos" usa o modelo e a prancheta de Estruturas (2D) e acrescenta a NBR 8800 por barra.
    - A sensibilidade usa `montador_sensibilidade`.
    - Os casos do Cálculo de peças que já existem em Estruturas abrem lá (padrão `MUDARAM_DE_PAGINA` do original).
17. **A cópia do original está liberada.**
    - Os motores do núcleo vêm literais, por `copiar_nucleo.py` com as novas `ENTRADAS`.
    - A lógica sem tela dos componentes (figuras de vento e da estrutura) vai para `app/calculo`, com a procedência anotada.
    - Os editores JS (pranchetas de rede, circuito, equilíbrio e viga, croqui e animação) entram por ponte gerada, como o esboço (ADR 0004).
18. **Programas de desktop entram por arquivo.** SolidWorks e Robot funcionam por envio de tabelas
    e nota de cálculo e por download de macros e CSV. O núcleo não usa COM, e nada exige o programa
    instalado no servidor.
19. **Idioma da tela.**
    - pt-BR (padrão) e inglês, escolhidos por conta, com o idioma do navegador como reserva.
    - Os textos da tela ficam em catálogos (`i18next`) desde a primeira tela de cada frente.
    - A API devolve código mais mensagem em pt-BR, e a tela traduz pelo código.
    - **Word e PDF ficam em pt-BR por enquanto.**
    - Os textos que vêm do núcleo (rótulos dos campos dos casos, nomes de blocos, nomes das verificações) ficam em pt-BR na primeira etapa. Traduzi-los por glossário é evolução, registrada como limite.
20. **Regras que continuam:**
    - o original é o oráculo (`gerar_referencias.py --<página>`);
    - defeitos são registrados e só corrigidos com autorização;
    - nada de tela sem comportamento;
    - tudo funciona no Windows;
    - nenhuma migração de banco antes da 1.0;
    - cada incremento termina com testes, matriz, nota no CONTINUACAO, commit e push.
21. **Frentes em paralelo.**
    - Cada frente tem worktree ou branch próprio e toca só as próprias pastas.
    - Arquivos comuns:
      - `openapi.json` e os tipos gerados nunca são mesclados à mão: gere de novo depois do rebase;
      - a matriz recebe só as linhas da frente;
      - o CONTINUACAO recebe só a subseção da frente.
    - As frentes entram na main uma de cada vez, com a suíte inteira passando.

## 4. Frentes

**Onda 1: base.** As frentes correm em paralelo, exceto onde a coluna "Depende de" diz o contrário.
Elas definem onde fica a conta, como um módulo entra, como registra e como desenha em 3D, para que
nenhuma frente de módulo reinvente essas peças.

| Frente | Escopo | Depende de | Matriz |
|---|---|---|---|
| **N. Núcleo de cálculo** | Criar `app/calculo/` (registro de capacidades, execução, registro técnico); mover para lá o cálculo próprio do Studio sem mudar nenhum número (os 6.262 testes guardam); teste de imports | nada | PL-004 |
| **A1. Catálogo e navegação** | Manifestos, `GET /platform/modules`, descoberta automática, trilho por módulo, explorador, busca; `calculo` e `estruturas` registrados | nada | PL-001 |
| **A2. Liberação** | `exigir_modulo` nas rotas atuais (`montador`, `buscas`, `analise_desenho` → `calculo`; `conjuntos`, `vigas` → `estruturas`; seções = plataforma), cadeado, atalhos desligados, política "todos" | A1 | PL-002 |
| **A3. Contas** | Tabelas `usuarios`, `liberacoes` e `sessoes`; `projetos.dono_id`; login; Administração (contas e quadro conta × módulo); conta local; `criar_conta.py`; troca do Basic em `scripts/servir_online.py`, mantendo a checagem de origem; roteiro de exportar e importar na VPS | A2 | PL-003 |
| **M. Registros e memorial** | Tabela `registros`, "Registrar no projeto", memorial separado (trecho) e geral (Word e PDF) com o código do original, juntar o projeto, provedores por módulo; Estruturas, Montador e Seção passam a registrar | N | PL-005, PJ-007 |
| **V. Cena 3D (WebGL)** | Rota da `Cena` em JSON no Núcleo; componente comum three.js (órbita, zoom, seleção, rótulos, setas, perfis varridos); sem SVG no 3D; caminho para WebGPU; PNG do Word mantido; teste de desempenho com o maior modelo | N | PL-006 |
| **L1. Idioma** | i18next, seletor de idioma, catálogos pt-BR e inglês, mensagens da API por código; tradução da plataforma | A1 | PL-007 |

**Onda 2: módulos.** Todas as frentes correm em paralelo, cada uma na sua pasta.

| Frente | Escopo | Matriz |
|---|---|---|
| **B. Projeto e documentos** | Visão geral, carteira (`project_portfolio`, `project_checklist`, `project_workflow`, `project_diff`), painel do projeto, roteiro, base técnica e critérios (critério Anglo), validação (`project_validation`, `validation_plugins`), cálculos externos. Inclui as **etapas C, D e E da Rev 04**: vínculos tipados com revisão e "desatualizado", execução entre documentos com detecção de ciclos, painel integrado | PJ-001 a 006, PJ-008 |
| **C. Bibliotecas** | Perfis (catálogos Gerdau), materiais, materiais do projeto, normas (`standards_library`), guia, assistente, conversor, configurações e backup | BI-001 a 007, PJ-009 |
| **D. Cargas e vento** | 5 páginas; plano de cargas e combinações como dados de tipo único; 3D pela frente V | CV-001 a 005 |
| **E. Modelo estrutural** | 9 páginas, por arquivo; modelo importado como dado de tipo único; Modelo em 3D pela frente V | ME-001 a 009 |
| **F1. Barras e vigas** | 12 páginas da Estrutura metálica | EM-001 a 012 |
| **F2. Ligações e bases** | 7 páginas da Estrutura metálica | EM-013 a 019 |
| **F3. Fadiga e incêndio** | 2 páginas da Estrutura metálica | EM-020, 021 |
| **G. Elementos de máquinas** | Cálculo de peças (tela genérica, croqui editável) e Ajustes e tolerâncias | EL-001, 002 |
| **H. Análises avançadas** | 4 páginas, reaproveitando capacidades | AA-001 a 004 |
| **I. Fluidos** | Montador de fluidos (domínio do Montador), rede de tubos (prancheta da rede), tanques e linhas (animação; sem 3D) | FL-001 a 003 |
| **J. Térmica** | Montadores térmico e de processos (domínios), circuito fechado (prancheta do circuito), calor no tempo (esboço) | TE-001 a 004 |
| **L2. Idioma das telas que já existem** | Montador, Análise sobre desenho, Desenhar seção, Estruturas, Variáveis | PL-007 |

**Dependências de dados.** D → E → F (as ações vão ao modelo, e os esforços do modelo vão às
verificações) e B → todos (a base técnica). Cada frente começa com entrada manual. Quando a fonte
existir, a entrada vira vínculo, pelo mecanismo da Rev 04 etapa C.

## 5. Roteiro de cada página (definição de pronto)

1. **Inventário** no clone do original (§5 do CONTINUACAO): `app_pages/<p>.py` e os `components/` dela, com entradas, saídas, figuras, Word e registro técnico, conferidos com o `docs/<p>.md` do original.
2. **Núcleo:** acrescentar a página às `ENTRADAS` de `migration/copiar_nucleo.py`, rodar e depois `migration/verificar_nucleo.py`. A lógica sem tela vira capacidade em `app/calculo`.
3. **Oráculo:** `migration/gerar_referencias.py --origem <clone> --<p>` grava as referências em `fixtures/referencias/`.
4. **Módulo:** rota com `exigir_modulo`, documento, registro técnico, provedor do memorial e teste de paridade com o original.
5. **Tela:** os modos da ferramenta, textos no catálogo de idioma, 3D pela frente V quando houver, botão de memorial separado e e2e.
6. **Encerramento:** a linha da matriz passa a `migrado` com a evidência; nota no CONTINUACAO; commit e push.

## 6. Mapa página a página

Gerado a partir de `core/navegacao.py` e dos imports de cada página do original, olhando a página e
os componentes dela, sem os componentes comuns.
- **3D** quer dizer que a página monta uma `Cena` (`cena_3d`, `cena_do_modelo`, `cena_escada`, `cena_do_piso`, `fluidos_cenas`).
- **Motores que faltam** são os módulos de `core/` que a página usa e que ainda não estão em `backend/core/`. A matriz lista todos; aqui aparecem os seis primeiros.

Totais: 68 páginas. 4 estão migradas, 3 parciais e 61 pendentes.

#### Plataforma (17)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| PJ-001 | Visão geral (`app_pages/inicio.py`) | Projetos › Visão geral | B | não | 11: `acesso`, `checklist_templates`, `integridade_tecnica`, `notificacoes`, `planejamento`, `preferencias_menu` … | — | parcial |
| PJ-002 | Gestão de projetos (`app_pages/gestao_projetos.py`) | Projetos › Carteira | B | não | 12: `acesso`, `checklist_templates`, `integridade_tecnica`, `notificacoes`, `planejamento`, `preferencias_menu` … | — | pendente |
| PJ-003 | Painel industrial (`app_pages/painel_industrial.py`) | Projetos › Painel do projeto | B | não | 11: `acesso`, `base_tecnica`, `integridade_tecnica`, `notificacoes`, `planejamento`, `preferencias_menu` … | — | pendente |
| PJ-004 | Roteiro do projeto (`app_pages/roteiro_projeto.py`) | Projetos › Roteiro | B | não | 4: `base_tecnica`, `cargas_esqueleto`, `roteiro`, `verificacoes_do_projeto` | — | pendente |
| PJ-005 | Base técnica do projeto (`app_pages/base_tecnica.py`) | Projetos › Base técnica | B | sim | 6: `base_tecnica`, `cargas_esqueleto`, `contraventamento_chapa`, `contraventamento_ligacao`, `contraventamento_ufm`, `desenho_ligacao_contraventamento` | — | pendente |
| PJ-006 | Validação do projeto (`app_pages/central_validacao.py`) | Documentação › Validação | B | não | 3: `project_checklist`, `project_validation`, `project_workflow` | — | pendente |
| PJ-007 | Memorial de cálculo (`app_pages/central_relatorios.py`) | Documentação › Memorial geral | M | não | 4: `memorial_anglo`, `memorial_do_projeto`, `memorial_padrao`, `rascunho_memorial` | — | parcial |
| PJ-008 | Cálculos manuais ou externos (`app_pages/calculos_manuais.py`) | Documentação › Cálculos externos | B | não | 0 | — | pendente |
| DS-001…006 | Desenhar seção (`app_pages/desenhar_secao.py`) | Bibliotecas › Desenhar seção | — | não | 0 | esboço | migrado |
| BI-001 | Catálogo de perfis (`app_pages/catalogo_perfis.py`) | Bibliotecas › Perfis | C | não | 0 | — | pendente |
| BI-002 | Catálogo de materiais (`app_pages/catalogo_materiais.py`) | Bibliotecas › Materiais | C | não | 0 | — | pendente |
| BI-003 | Materiais do projeto (`app_pages/materiais_tecnicos.py`) | Bibliotecas › Materiais do projeto | C | não | 0 | — | pendente |
| BI-004 | Guia geral (`app_pages/guia_geral.py`) | Bibliotecas › Guia geral | C | sim | 31: `aberturas_alma`, `base_tecnica`, `cargas_esqueleto`, `contencao_lateral`, `contraventamento_chapa`, `contraventamento_dimensionamento` … | — | pendente |
| BI-005 | Assistente de projeto (`app_pages/assistente_projeto.py`) | Bibliotecas › Assistente de projeto | C | não | 2: `project_assistant`, `unit_converter` | — | pendente |
| BI-006 | Normas técnicas (`app_pages/normas_tecnicas.py`) | Bibliotecas › Normas técnicas | C | não | 1: `standards_library` | — | pendente |
| BI-007 | Conversor de unidades (`app_pages/conversor_unidades.py`) | Bibliotecas › Conversor de unidades | C | não | 1: `unit_converter` | — | pendente |
| PJ-009 | Configurações (`app_pages/configuracoes.py`) | Configurações | C | não | 2: `acesso`, `preferencias_menu` | — | parcial |

#### `calculo`: Cálculo e desenho (2)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| MF-001…014 | Montador de fórmulas (`app_pages/montador_formulas.py`) | Cálculo e desenho › Montador de fórmulas | — | não (2D) | 0 | prancheta de blocos | migrado |
| AD-001 | Análise sobre o desenho (`app_pages/analise_sobre_desenho.py`) | Cálculo e desenho › Análise sobre desenho | — | não (2D) | 0 | prancheta da análise, esboço | migrado |

#### `estruturas`: Estruturas (1)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| CA-005 | Vigas e eixos (`app_pages/vigas_eixos.py`) | Estruturas (vigas, eixos, pórticos) | — | não (2D) | 1: `viga_desenhada` | prancheta da viga e do equilíbrio | migrado |

#### `cargas`: Cargas e vento (5)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| CV-001 | Cargas do esqueleto (`app_pages/cargas_esqueleto.py`) | Cargas e vento › Cargas do esqueleto | D | sim | 8: `base_tecnica`, `cargas_esqueleto`, `cena_do_piso`, `contraventamento_chapa`, `contraventamento_ligacao`, `contraventamento_ufm` … | — | pendente |
| CV-002 | Vento em estruturas abertas (`app_pages/vento_estrutura_aberta.py`) | Cargas e vento › Vento em estruturas abertas | D | sim | 4: `base_tecnica`, `contraventamento_plataforma`, `contraventamento_vento_barras`, `vento_aberto_registro` | — | pendente |
| CV-003 | Vento em edificações (`app_pages/vento_nbr6123.py`) | Cargas e vento › Vento em edificações | D | sim | 7: `base_tecnica`, `vento_arrasto_dados`, `vento_coeficientes`, `vento_edificio`, `vento_edificio_desenho`, `vento_portico` … | — | pendente |
| CV-004 | Plano de cargas (`app_pages/plano_cargas.py`) | Cargas e vento › Plano de cargas | D | sim | 7: `base_tecnica`, `cargas_esqueleto`, `contraventamento_chapa`, `contraventamento_ligacao`, `contraventamento_ufm`, `desenho_ligacao_contraventamento` … | — | pendente |
| CV-005 | Casos e combinações de carga (`app_pages/casos_carga.py`) | Cargas e vento › Casos e combinações | D | não | 1: `load_cases` | — | pendente |

#### `modelo`: Modelo estrutural (9)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| ME-001 | Origem do modelo (`app_pages/origem_do_modelo.py`) | Modelo estrutural › Origem do modelo | E | não | 1: `base_tecnica` | — | pendente |
| ME-002 | Enviar do Robot (`app_pages/enviar_do_robot.py`) | Modelo estrutural › Enviar do Robot | E | sim | 3: `desenho_reacoes`, `robot_deslocamentos`, `robot_entrada` | — | pendente |
| ME-003 | Esforços do modelo (`app_pages/esforcos_modelo.py`) | Modelo estrutural › Esforços do modelo | E | sim | 10: `base_tecnica`, `cargas_aplicadas`, `centro_das_cargas`, `colunas_do_modelo`, `desenho_reacoes`, `emenda_pilar` … | — | pendente |
| ME-004 | Reações nas bases (`app_pages/reacoes_nas_bases.py`) | Modelo estrutural › Reações nas bases | E | sim | 3: `desenho_reacoes`, `robot_deslocamentos`, `robot_entrada` | — | pendente |
| ME-005 | Nomes das barras (`app_pages/nomes_das_barras.py`) | Modelo estrutural › Nomes das barras | E | não | 3: `base_tecnica`, `nomes_das_barras`, `piso_do_modelo` | — | pendente |
| ME-006 | Pilares do modelo (`app_pages/colunas_do_modelo.py`) | Modelo estrutural › Pilares do modelo | E | não | 1: `colunas_do_modelo` | — | pendente |
| ME-007 | Sensores do modelo (`app_pages/sensores_do_modelo.py`) | Modelo estrutural › Sensores do modelo | E | sim | 1: `base_tecnica` | — | pendente |
| ME-008 | Modelo em 3D (`app_pages/modelo_3d.py`) | Modelo estrutural › Modelo em 3D | E | sim | 0 | — | pendente |
| ME-009 | Lista de material (`app_pages/lista_de_material.py`) | Modelo estrutural › Lista de material | E | não | 2: `base_tecnica`, `desenho_lista_material` | — | pendente |

#### `metalica`: Estrutura metálica (21)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| EM-001 | Vigas de piso (`app_pages/viga_de_piso.py`) | Estrutura metálica › Vigas de piso | F1 | não (o esquema da viga é 2D) | 0 | — | migrado |
| EM-002 | Flambagem de colunas (`app_pages/flambagem_colunas.py`) | Estrutura metálica › Flambagem de colunas | F1 | não | 1: `coluna_word` (copiado); `contencao_lateral` fica para EM-010 | — | migrado |
| EM-003 | Contraventamento (`app_pages/contraventamento_estrutura.py`) | Estrutura metálica › Contraventamento | F1 | sim | 8: `base_tecnica`, `contraventamento_do_esqueleto`, `contraventamento_estrutura_registro`, `contraventamento_plataforma`, `contraventamento_vento_barras`, `desenho_2d` … | — | pendente |
| EM-004 | Escada em grade (`app_pages/degrau_escada.py`) | Estrutura metálica › Escada em grade | F1 | sim | 4: `degrau_registro`, `degrau_relatorio`, `degrau_word`, `longarina_escada` | — | pendente |
| EM-005 | Escada marinheiro (`app_pages/escada_marinheiro.py`) | Estrutura metálica › Escada marinheiro | F1 | sim | 3: `desenho_2d`, `desenho_escada_marinheiro`, `escada_marinheiro` | — | pendente |
| EM-006 | Barras, treliças e pórticos (`app_pages/estruturas_aco.py`) | Estrutura metálica › Barras, treliças e pórticos | F1 | não | 6: `base_plate`, `base_tecnica`, `platform_loads`, `steel_connections`, `steel_member_design`, `wind_load` | — | pendente |
| EM-007 | Forças localizadas na alma (`app_pages/forcas_localizadas.py`) | Estrutura metálica › Forças localizadas na alma | F1 | sim | 3: `desenho_2d`, `desenho_forcas_localizadas`, `forcas_localizadas` | — | pendente |
| EM-008 | Viga de monovia (`app_pages/monovia.py`) | Estrutura metálica › Viga de monovia | F1 | sim | 4: `desenho_2d`, `desenho_monovia`, `forcas_localizadas`, `monovia` | — | pendente |
| EM-009 | Viga mista (`app_pages/viga_mista.py`) | Estrutura metálica › Viga mista | F1 | sim | 3: `desenho_2d`, `desenho_viga_mista`, `viga_mista` | — | pendente |
| EM-010 | Contenção lateral (travamentos) (`app_pages/contencao_lateral.py`) | Estrutura metálica › Contenção lateral | F1 | sim | 3: `contencao_lateral`, `desenho_2d`, `desenho_contencao_lateral` | — | pendente |
| EM-011 | Aberturas na alma (`app_pages/aberturas_alma.py`) | Estrutura metálica › Aberturas na alma | F1 | sim | 3: `aberturas_alma`, `desenho_2d`, `desenho_aberturas_alma` | — | pendente |
| EM-012 | Terças e travessas (`app_pages/tercas.py`) | Estrutura metálica › Terças e travessas | F1 | sim | 3: `desenho_2d`, `desenho_tercas`, `tercas` | — | pendente |
| EM-013 | Ligações estruturais (`app_pages/ligacoes_estruturais.py`) | Estrutura metálica › Ligações estruturais | F2 | não | 1: `aberturas_alma` | — | pendente |
| EM-014 | Projeto de parafusos (`app_pages/projeto_parafusos.py`) | Estrutura metálica › Projeto de parafusos | F2 | não | 0 | — | pendente |
| EM-015 | Emenda de pilar (`app_pages/emenda_pilar.py`) | Estrutura metálica › Emenda de pilar | F2 | sim | 7: `aberturas_alma`, `colunas_do_modelo`, `desenho_2d`, `desenho_emenda_pilar`, `emenda_pilar`, `emendas_do_modelo` … | — | pendente |
| EM-016 | Ligação rígida viga–pilar (`app_pages/ligacao_rigida.py`) | Estrutura metálica › Ligação rígida viga–pilar | F2 | sim | 7: `aberturas_alma`, `desenho_2d`, `desenho_4es`, `desenho_ligacao_rigida`, `enrijecedor_4es`, `forcas_localizadas` … | — | pendente |
| EM-017 | Nós de treliça tubular (`app_pages/nos_tubulares.py`) | Estrutura metálica › Nós de treliça tubular | F2 | sim | 3: `desenho_2d`, `desenho_nos_tubulares`, `nos_tubulares` | — | pendente |
| EM-018 | Ligação de contraventamento (`app_pages/ligacao_contraventamento.py`) | Estrutura metálica › Ligação de contraventamento | F2 | não | 6: `contraventamento_chapa`, `contraventamento_dimensionamento`, `contraventamento_ligacao`, `contraventamento_registro`, `contraventamento_ufm`, `desenho_ligacao_contraventamento` | — | pendente |
| EM-019 | Placas de base (`app_pages/placa_de_base.py`) | Estrutura metálica › Placas de base | F2 | não | 4: `aberturas_alma`, `base_plate`, `placa_base_pilares`, `placa_flexivel` | — | pendente |
| EM-020 | Fadiga da estrutura (`app_pages/fadiga_estrutural.py`) | Estrutura metálica › Fadiga da estrutura | F3 | não | 0 | — | pendente |
| EM-021 | Estrutura em incêndio (`app_pages/incendio.py`) | Estrutura metálica › Estrutura em incêndio | F3 | não | 0 | — | pendente |

#### `maquinas`: Elementos de máquinas (2)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| EL-001 | Cálculo de peças (`app_pages/assistente_cargas.py`) | Elementos de máquinas › Cálculo de peças | G | não | 0 | croqui editável | pendente |
| EL-002 | Ajustes e tolerâncias (`app_pages/ajustes_e_tolerancias.py`) | Elementos de máquinas › Ajustes e tolerâncias | G | não | 2: `ajustes_e_tolerancias`, `cadeia_de_cotas` | — | pendente |

#### `analises`: Análises avançadas (4)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| AA-001 | Análise estática (`app_pages/analise_estatica.py`) | Análises avançadas › Análise estática | H | não | 1: `static_analysis` | — | pendente |
| AA-002 | Círculo de Mohr (`app_pages/circulo_mohr.py`) | Análises avançadas › Círculo de Mohr | H | não | 1: `failure_criteria` | — | pendente |
| AA-003 | Análise de fadiga (`app_pages/analise_fadiga.py`) | Análises avançadas › Análise de fadiga | H | não | 2: `fatigue_report`, `size_effect` | — | pendente |
| AA-004 | Análise de sensibilidade (`app_pages/analise_sensibilidade.py`) | Análises avançadas › Análise de sensibilidade | H | não | 1: `sensitivity` | — | pendente |

#### `fluidos`: Fluidos (3)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| FL-001 | Montador de fluidos (`app_pages/montador_fluidos.py`) | Fluidos › Montador de fluidos | I | não | 0 | prancheta de blocos | migrado |
| FL-002 | Rede de tubos (`app_pages/rede_de_tubos.py`) | Fluidos › Rede de tubos | I | não | 3: `animacao`, `rede_de_tubos`, `rede_no_tempo` | prancheta da rede, animação | migrado |
| FL-003 | Tanques e linhas no tempo (`app_pages/tanques_e_linhas.py`) | Fluidos › Tanques e linhas no tempo | I | não | 5: `animacao`, `calor_no_tempo`, `fluidos_cenas`, `linha_no_tempo`, `tanque_no_tempo` | animação | migrado |

#### `termica`: Térmica (4)

| Id | Página do original | No Studio | Frente | 3D | Motores do núcleo que faltam | Editor JS | Situação |
|---|---|---|---|---|---|---|---|
| TE-001 | Montador térmico (`app_pages/montador_termico.py`) | Térmica › Montador térmico | J | não | 0 | prancheta de blocos | migrado |
| TE-002 | Montador de processos (`app_pages/montador_processos.py`) | Térmica › Montador de processos | J | não | 0 | prancheta de blocos | migrado |
| TE-003 | Circuito fechado (`app_pages/circuito_fechado.py`) | Térmica › Circuito fechado | J | não | 5: `animacao`, `calor_no_tempo`, `circuito`, `circuito_cenas`, `circuito_termico` | prancheta do circuito, animação | migrado |
| TE-004 | Calor no tempo (`app_pages/calor_no_tempo.py`) | Térmica › Calor no tempo | J | não | 4: `animacao`, `calor_cenas`, `calor_na_secao`, `calor_no_tempo` | esboço, animação | migrado |

## 7. Riscos e pontos a conferir

- **Núcleo incompleto:** faltam 117 arquivos (51 mil linhas). Cada frente copia o que a página usa, conferido pelo manifesto.
- **Mover o cálculo do Studio (frente N):** é refatoração ampla, mas só move código. A suíte inteira tem de passar sem mudar nenhum número.
- **Cena 3D:** conferir que o JSON da `Cena` reproduz as primitivas do original e medir o desempenho do three.js com o maior modelo dos testes.
- **Estrutura metálica:** é a maior frente (21 páginas), por isso vai dividida em F1, F2 e F3.
- **Contas:** mudam o banco. Exportar e importar antes do deploy, com o "sim" do usuário.
- **Idioma:** os textos do núcleo ficam em pt-BR na tela até haver glossário (limite registrado).
- **Sobreposição entre Cálculo de peças, Análises e Estruturas:** cada frente confere com o oráculo e liga ao que já existe, sem duplicar.
