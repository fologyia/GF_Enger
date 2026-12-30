# GBEnger Studio — plano de continuação (para quem assumir o trabalho)

Este documento basta para outra pessoa ou IA continuar a migração sem o histórico da conversa
original. Leia inteiro antes de mexer no código.

## 1. Objetivo e premissas

O GBEnger atual (repositório `fologyia/engenering`, app Streamlit "Mecânica Toolkit") está sendo
reconstruído como **GBEnger Studio**: frontend React + backend FastAPI, num único aplicativo, com
três módulos nesta primeira fase: **Montador de fórmulas**, **Análise sobre desenho** e
**Desenhar seção**. As referências de produção são o **Plano de migração e reconstrução
web (R0, revisão 00)** e o **Adendo A — Análise integrada de conjuntos mecânicos (R0)**, reunidos no
PDF do usuário. As [etapas E1–E8](#8-roteiro-da-migração-r0) entregam as três ferramentas iniciais.
A [arquitetura de navegação e painéis](#9-arquitetura-de-navegação-e-painéis) orienta a interface.
O [Adendo A](#10-análise-integrada-de-conjuntos-mecânicos-adendo-a) acrescenta preparação dos
contratos agora e implementação por fases depois da paridade. A representação 3D é opcional
e a análise em tabelas e esquema 2D precisa funcionar por si só.

Regras que não se negociam:

1. **O núcleo de cálculo é copiado, não reescrito.** `backend/core/` é a cópia literal do
   `core/` original no commit `7d2e5b2501085922a081d5362ef094468a81dfd0`. **Não edite nada em
   `backend/core/`** sem autorização. `migration/verificar_nucleo.py` acusa qualquer alteração. As
   únicas exceções são as correções autorizadas em `migration/correcoes.json` (patch e sha de cada
   arquivo), registradas com `migration/registrar_correcoes.py --origem <clone do original>`.
2. **O programa antigo é o oráculo.** Uma funcionalidade só conta como "migrada" quando há um teste
   que compara o Studio com o resultado do programa original.
3. **Defeitos de engenharia são registrados, não corrigidos.** Nenhum critério ou cálculo muda sem
   autorização do usuário. A lista de defeitos achados (todos corrigidos com autorização) está na seção 7.
4. **Nada de tela sem comportamento.** Botão sem efeito, resultado fixo ou gráfico simulado não
   contam como entrega.
5. Textos da interface em **pt-BR e inglês** (padrão pt-BR, catálogos de idioma; ADR 0009). Os
   memoriais Word e PDF ficam em pt-BR por enquanto. Nomes de domínio iguais aos do núcleo (`nos`, `fios`,
   `valores`, `alvo`, `adotado`, `origens`, `casos`).
6. O usuário trabalha no **Windows**: toda instrução de execução precisa funcionar lá.
7. **Paridade e verificação independente são duas evidências.** Compare com o original para
   preservar comportamento. Valide os métodos por casos analíticos ou referências independentes,
   com tolerâncias justificadas. Registre divergências sem alterar critérios silenciosamente.
8. **Até a versão estável 1.0, nada de dado é perpétuo** (decisão do usuário, 06/12/2026). Não
   escreva migração de banco nem conversor de formato antigo de documento: mude a estrutura
   quando precisar. Ao abrir, o banco SQLite local com estrutura diferente vai para
   `%LOCALAPPDATA%\GBEngerStudio\descartados\` e começa um banco novo
   (`app/repositories/banco.py`). A compatibilidade só passa a valer quando o usuário disser
   que a 1.0 pode ser lançada. A leitura do `montagem/v1` do programa original **continua**
   valendo: ela é paridade com o original, não dado do Studio.
9. **2D e 3D** (decisão do usuário, 11/12/2026):
   - o Montador de fórmulas e Estruturas são 2D, e o 3D ali só entra com decisão nova;
   - os módulos que vêm do original mantêm o 3D, sempre em WebGL (three.js), nunca em SVG (ADR 0008);
   - o 2D continua em SVG.
10. **Plataforma modular** (11/12/2026). Valem as regras de
    [`documentation/plano_de_modulos.md`](documentation/plano_de_modulos.md):
    - núcleo de cálculo unificado;
    - liberação de módulo por conta, aplicada no servidor;
    - memorial separado e geral com o código do original;
    - uma pasta por módulo;
    - frentes em paralelo.

## 2. Estado atual (o que está pronto e testado)

| Parte | Situação | Prova |
|---|---|---|
| Linha de base do original | 9.366 testes ok, 4 pulados, em Python 3.12 | rodada em 02/12/2026 |
| Cópia do núcleo | 199 módulos de `core/`, os dados de `data/` e as macros, com manifesto sha256 | `python migration/verificar_nucleo.py` |
| Testes do original copiados | 173 arquivos (73 integrais e 100 derivados sem os testes de UI): 5.707 passam | `cd backend && uv run pytest tests -n 4` |
| Referências do original | 29 modelos do Montador: página real (AppTest) mais as funções da tela | `fixtures/referencias/montador/*.json` |
| Pipeline do Montador extraído | `backend/app/modules/formulas/sessao.py`; reproduz a página nos 29 modelos | `tests_studio/test_regressao_montador.py` |
| API FastAPI | projetos, documentos (com versão e revisões), catálogo, conta, abrir e exportar `montagem/v1`, regra de ligação | `tests_studio/test_api_*.py` |
| Persistência | SQLAlchemy 2: SQLite padrão, PostgreSQL por `GBENGER_DATABASE_URL`; migrações Alembic `0001` e `0002` | `uv run alembic upgrade head` |
| Frontend | estação de trabalho completa (menus, trilho, explorador, abas, inspetor, painel inferior, status, temas) | `pnpm typecheck` |
| Montador no navegador | Fluxos migrados com evidência na matriz; lacunas do R0 ficam no roteiro | eixo dá d ≥ 41,48 mm nos testes da API e do navegador |
| Análise sobre desenho | Prancheta com fundos, escala, marcas, Word e documento do projeto | `backend/tests_studio/test_api_analise_desenho.py` e `frontend/tests/e2e/analise-desenho.spec.ts` |
| Desenhar seção | Migrado (DS-001 a DS-006): editor original (ponte), modelos, catálogo/DXF, propriedades exatas e por malha, tensões, testar o desenho e memorial Word/PNG | `backend/tests_studio/test_regressao_secoes.py`, `test_*_js_original.py` e `frontend/tests/e2e/secao.spec.ts` |
| Paridade JS↔Python | leitura de números (45 casos do original) e regra de ligação (todos os pares) | `pnpm test` (197 testes) |

O Montador no navegador já tem:
- biblioteca com busca, clique e arrastar;
- prancheta React Flow com portas tipadas e coloridas, ligação recusada quando inválida, exclusão, copiar/colar com os números (`colados`), desfazer/refazer (60 passos), ELK, minimapa e três níveis de detalhe dos blocos;
- conta real pelo servidor, com modelo pronto, letra pedida, valor adotado, unidades, opções do bloco (material) e valores por letra;
- tabela de condições, resposta, passo a passo em KaTeX, de onde veio cada valor, hipóteses, mensagens e rastreio;
- salvamento automático e manual, com controle de versão; abrir e exportar `.json` do programa antigo.

Mover um bloco **não** pede conta.

Exemplo de referência (vem do original): no modelo "Eixo: estática e fadiga", d ≥ 41,48 mm, e
quem manda é "Fadiga (Goodman) na fibra externa". As linhas da tabela pedem 32,84 / 21,6 /
41,48 / 32,84 mm, com usos de 49,6 / 14,1 / 100 / 49,6 %.

## 3. Como rodar

Pré-requisitos: Git, Python 3.12, [uv](https://docs.astral.sh/uv/), Node 20+ e pnpm (`npm i -g pnpm`).

```bash
cd backend && uv sync && uv run uvicorn app.main:app --reload --port 8000
cd frontend && pnpm install && pnpm dev    # http://localhost:5173
```

No Windows (PowerShell, na raiz do repositório), `.\scripts\dev.ps1` sobe os dois.

Testes e verificações:

```bash
cd backend && uv run pytest -n 4                  # Studio + testes do original
cd backend && uv run ruff check app tests_studio && uv run mypy
python migration/verificar_nucleo.py              # núcleo intacto
cd frontend && pnpm typecheck && pnpm test && pnpm build
```

Depois de mudar uma rota ou um schema: `cd backend && uv run python ../scripts/exportar_openapi.py`
e `cd frontend && pnpm api:tipos`.

## 4. Mapa do código

```text
backend/core/                 cópia literal do núcleo (NÃO EDITAR)
backend/data/, macros_solidworks/  recursos que o núcleo lê
backend/tests/                testes copiados do original (o nome da pasta tem de ser "tests")
backend/tests_studio/         testes novos: regressão, contratos da API, regras de ligação
backend/app/main.py           FastAPI (/api/docs, /api/openapi.json)
backend/app/engines/nucleo.py procedência do motor, trava única, catálogos do usuário no data dir
backend/app/engines/mathematics/montador.py  fachada do Montador (catálogo, ações, conta, arquivos)
backend/app/modules/formulas/sessao.py       pipeline extraído de components/montador_ui.py
backend/app/api/v1/           rotas (sistema, projetos, montador)
backend/app/models, repositories, schemas    banco e contratos
migration/copiar_nucleo.py    fecho de imports → cópia + manifesto (rode de novo para módulos novos)
migration/copiar_testes.py    seleciona e deriva os testes do original
migration/gerar_referencias.py  roda o PROGRAMA ORIGINAL e grava fixtures/referencias
fixtures/                     referências do original e exemplos .montagem.json
frontend/src/layouts/         Estacao (shell), BarraDeMenus, BarraDeStatus, Explorador
frontend/src/modules/formula-studio/  Canvas, BlocoNode, Inspetor, PainelInferior, lib/portas.ts, lib/grafo.ts
frontend/src/stores/          workspace (abas, painéis, tema), formulas (documentos e conta), comandos
frontend/src/lib/numero.ts    leitura de números portada do editor_numerico.js
frontend/src/lib/variaveis.ts conta das variáveis do projeto (grandeza, unidade, ciclo) e vínculo de campo
frontend/src/modules/variaveis/  editor da tabela, campo com "=nome" e o aviso "mudou → Atualizar"
backend/app/modules/variaveis.py "Usada em" e pendências (compara o valor gravado, não refaz conta)
backend/app/modules/vigas.py  barra reta: desenho → linguagem de texto do original → beam_analysis; texto → desenho
backend/app/modules/estrutura.py  Estruturas: um modelo (Portico), dois motores (pórtico plano; barra reta → núcleo de vigas)
backend/app/schemas/barras.py  seção pela forma, material e combinação (comuns a vigas e estruturas)
frontend/src/modules/conjuntos/  Estruturas (2D): prancheta, paleta, inspetor, detalhe da peça, texto e editores da barra
documentation/plano_de_modulos.md  plataforma, módulos, regras e frentes da migração do restante (11/12/2026)
```

Planejado no plano dos módulos (ainda não existe):
- `backend/app/calculo/`: núcleo de cálculo do Studio (frente N). Recebe o cálculo que hoje está em
  `app/modules`.
- `backend/app/modules/<id>/` e `frontend/src/modules/<id>/`: uma pasta por módulo, com o mesmo id
  nos dois lados.

## 5. Ambiente do programa original (oráculo)

```bash
git clone https://github.com/fologyia/engenering ../engenering && git -C ../engenering checkout 7d2e5b2
uv venv -p 3.12 ../legacy-venv
VIRTUAL_ENV=../legacy-venv uv pip install -r ../engenering/requirements.txt -r ../engenering/requirements-dev.txt
../legacy-venv/bin/python migration/gerar_referencias.py --origem ../engenering
```

## 6. Lições aprendidas (evitam horas de depuração)

- **Recarga de módulos do app original:** o `app.py` antigo recarrega os módulos que acha velhos
  (`core/atualizacao_de_codigo.py`). Num script que importa o núcleo antes do `AppTest`, chame
  `atualizacao_de_codigo.registrar_codigo_atual()`, senão surgem duas cópias das classes e o passo
  a passo do sympy muda de forma. O gerador já faz isso.
- Os testes copiados precisam ficar em `backend/tests/`, porque eles fazem
  `from tests.test_x import ...` e usam `Path(__file__).parent.parent / "data"`.
- Use **Python 3.12**, como a linha de base. O `backend/.python-version` já fixa isso.
- **Bloco de pino, chapa e desenho:** esses blocos só existem depois de
  `import core.montador_modelos`. `nucleo.preparar()` faz isso.
- **React Flow:** passe retornos estáveis (com `useRef`) para `onSelectionChange`, senão a seleção
  entra em laço ("Maximum update depth").
- O estado da montagem fica no navegador e volta ao servidor a cada ação. O servidor não guarda
  sessão.
- Gravar só posições não muda a assinatura (`rg.assinatura` ignora x e y). Então não refaça conta
  depois de salvar.

## 7. Defeitos achados no original (corrigidos com autorização: 1 a 9 em 06/12/2026, 10 em 10/12/2026, 11 e 12 em 15/12/2026, 13 a 17 em 22/12/2026, 18 a 20 em 23/12/2026, 21 em 26/12/2026, 22 em 28/12/2026)

Os 22 defeitos e onde cada correção está ficam em `documentation/defeitos_encontrados.md`. Os
testes estão em `backend/tests_studio/test_correcoes_do_nucleo.py`. Resumo:

1. "O que mais pesa" ignorava os casos de carga: o Studio recalcula sem o cache da tela.
2. O cache de `mt.montar` não via catálogos regravados: o carimbo dos arquivos entra na chave.
3. Blocos que dependiam de importar `core.montador_modelos`: `core/montador.py` importa.
4. Condições com o mesmo nome se fundiam: a chave passou a ser bloco + nome.
5. O limite de casos (12 além do primeiro, 13 no total) cortava sem aviso: agora avisa.
6. Adotado negativo sumia ao abrir o arquivo: agora vale.
7. Análise sobre desenho: marcas reposicionadas ao trocar o fundo, versão `+1.000.000` nas
   trocas feitas por fora e escolha de camadas do DXF.
8. A documentação da seção citava Green para tudo: `documentation/desenhar_secao.md` e a tela de
   Propriedades dizem qual motor dá cada número.
9. O bloco Medida do desenho sozinho quebrava a conta (`KeyError: 'saida'`).
10. Análise da seção: junções falsas na ponta das formas redondas (só saltos de largura de verdade),
    mapa em escada (canvas interpolado nos nós da malha, geometria exata) e VPS sem fonte TrueType.
11. "Materiais dos perfis" punha a mesma seção do modelo em duas famílias (a do perfil verificado de
    cada barra): cada seção tem uma família só (`core/memorial_estrutura.py`).
12. "Propriedades das seções" com o nome da seção do Robot e os valores do perfil da verificação:
    cada linha traz as do perfil que é a seção; com barra verificada noutro perfil, coluna Perfil,
    linha do perfil verificado e nota com as barras.
13. Perfil U escrito sem as aspas (`U 6 x 12,2`) saía com o peso de outra bitola: `core/esforcos_modelo.py` lê
    primeiro em kg/m, e massa longe de qualquer bitola fica sem perfil.
14. A macro da lista de corte (v8) parava em peça com membro estrutural e media errado pilar H de mesa larga
    e chapa girada: a v10 corrige, e `core/leitura_do_modelo.py` espera a v10.
15. O memorial e os outros relatórios traziam "Mecânica Toolkit": agora "GBEnger Studio".
16. Perfis I e W sem as aspas (`I 6 x 18,6`, `W 8 x 22,5`) saíam com o peso e a seção de outra bitola:
    `core/esforcos_modelo.py` separa o kg/m brasileiro do lb/ft americano.
17. A macro dos casos de carga (v18) terminava sem as forças das vigas no SOLIDWORKS 2026: a v20 lê o resultado
    gravado pelo cálculo e confere cada elemento. Ainda não rodou dentro do SolidWorks.
18. Canal americano fora do catálogo (`C4X4.5`, `C10X30`) recebia a bitola mais próxima: agora fica sem perfil.
19. `U 10" x 30,80` e `U 12" x 29,76` tinham a altura trocada no catálogo: agora `U 10" x 29,76` e `U 12" x 30,80`.
20. W pesado escrito com aspas (`W 12" x 143`) saía sem perfil ou como a bitola de baixo: vale a altura nominal.
21. O memorial das barras dizia "torção não verificada", mas ela é verificada pela NBR 8800:2008, 5.5.2: só o texto mudou.
22. Estruturas acusava mecanismo falso quando um nó caía em cima, ou a cerca de 1 mm, de uma das 20 divisões da peça: a divisão
    colada num nó ou numa carga não entra mais (`app/calculo/conjuntos/portico.py`; testes em `test_portico.py`).

Defeitos novos voltam à regra 3: registrar e esperar autorização.

## 8. Roteiro da migração R0

No Windows, `.gitattributes` preserva os bytes dos arquivos do manifesto; em checkouts antigos
com CRLF pode ser necessário restaurá-los a partir do Git antes de verificar os hashes.
Os cenários E2E da etapa 3 usam servidores próprios e banco temporário; execute
`cd frontend` e `pnpm e2e` após instalar as dependências e o Chromium do Playwright.
Cada incremento termina com código executável, testes, atualização da matriz, registro de decisões,
commit e push. Prepare os contratos de conjuntos em paralelo aos trabalhos de base, conforme
[P0 do Adendo A](#105-fases-de-produção-e-critérios-de-avanço).

1. **Auditoria e preparação (E1)**, com documentação inicial em `documentation/`:
   - `01_diagnostico.md`, `02_mapa_dependencias.md` (dados em `migration/manifesto_nucleo.json`)
     e `03_inventario.md`;
   - `matriz_equivalencia.csv` com IDs MF/AD/DS/IN, mais `scripts/conferir_matriz.py`: uma linha
     "migrado" exige testes que existem;
   - ADRs 0001 a 0005: cópia do núcleo, unidades sem pint, persistência, editores legados por
     ponte, Plotly;
   - `defeitos_encontrados.md` (a seção 7 acima), `riscos.md` e `linha_de_base.md`.
2. **Fundação (E2).** Base React/FastAPI, temas, projetos e persistência já disponíveis. Evolua a
   estação por um registro de ferramentas, com contratos tipados em OpenAPI. Mantenha o monólito
   modular e separe domínio/motores, orquestração, API, repositórios e interface.
3. **Extração de motores e regressão (E3).** Preserve o desacoplamento do Streamlit com adaptadores
   sobre os motores Python. Mantenha CI no GitHub Actions com ruff, mypy, pytest e verificação do
   núcleo no backend, typecheck, testes e build no frontend e Playwright com Chromium. Use os
   cenários já disponíveis em `frontend/tests/e2e` como linha de base:
   - criar um projeto, abrir uma montagem e ver d ≥ 41,48 mm;
   - mover um bloco e conferir que nenhum `/formulas/solve` sai;
   - recusar uma ligação incompatível;
   - salvar, recarregar e ver o mesmo resultado;
   - abrir `fixtures/exemplos/eixo_estatica_e_fadiga.montagem.json`.
4. **Montador (E4)** (cada item comparado com o original em `components/montador_ui.py`):
   - fórmula própria (implementado): editor no inspetor, com validação por
     `montador_formula.ler`, atualização de `no.portas` e paridade com os callbacks originais.
     Para regerar a referência, rode `migration/gerar_referencias.py --origem <clone> --editor-formula`
     com o Python do ambiente original;
   - editor do eixo (implementado): aba Eixos com tabelas, desenho, avisos e seções conferidas.
     Para regerar a referência a partir de `montador_eixo_ui.py`, rode
     `migration/gerar_referencias.py --origem <clone> --editor-eixo` com o Python do ambiente original;
   - casos de carga (implementado): planilha, herança do caso principal, colagem do Excel
     e resposta por caso. Refeito em 10/12/2026 (pedido 4): uma planilha só, com o caso principal
     na primeira linha (nome editável, valores do inspetor), colunas tiradas no × e acrescentadas
     em "+ letra", o que cada caso pede e quem manda na própria linha, o caso que manda destacado,
     duplicar caso, e gravação ao sair da planilha (o contrato `acao: "casos"` não mudou). Para regerar a referência de `_casos_de_carga`, rode
     `migration/gerar_referencias.py --origem <clone> --casos-de-carga` com o Python do ambiente original;
   - Explorar (implementado): sensibilidade (`montador_sensibilidade.pesos`), curvas de uso
     (`mt.curvas`) e varredura (`mt.varrer`) com Plotly. Para regerar a referência das curvas
     originais, use `migration/gerar_referencias.py --origem <clone> --explorar` com o Python do
     ambiente original;
   - busca em faixas e catálogo (implementado) na aba Explorar. Usa
     `montador_busca.procurar` e `montador_catalogo.testar` em subprocessos, com etapas de
     execução e cancelamento. Para regerar as referências, use
     `migration/gerar_referencias.py --origem <clone> --buscas` com o Python do ambiente original;
   - comparar A/B (implementado): guarda uma referência por montagem na sessão, compara com a
     montagem atual e restaura A com suporte a Desfazer. Para regerar as referências de
     `_conta_da_foto` e `_linhas_da_comparacao`, use
     `migration/gerar_referencias.py --origem <clone> --comparacao` no ambiente original;
   - conjuntos (implementado): agrupar (`mc.agrupar`) e desagrupar, abrir e editar subfluxos,
     escolher portas públicas e salvar versões independentes na biblioteca. Para regerar a
     referência, use `migration/gerar_referencias.py --origem <clone> --conjuntos` no ambiente
     original;
   - Word e Excel (implementado) no menu Projeto. O Word usa `montador_word` para gerar o
     relatório com a figura da montagem e equações editáveis. O Excel usa `montador_planilha`
     para gerar a planilha com fórmulas. Para regerar as referências, use
     `migration/gerar_referencias.py --origem <clone> --relatorios` no ambiente original;
   - mensagens de Desfazer e Refazer (implementado), com a descrição de `_o_que_mudou`.
     Referências geradas por `migration/gerar_referencias.py --origem <clone> --historico`;
   - ligação automática ao clicar na biblioteca (implementado). Usa a ordem de `encaixarNaFila`
     do `blocos.js`. Referências geradas por `node migration/gerar_ligacoes_automaticas.mjs <clone>`.
   - Confronte os recursos comprovados com as páginas 9–19 do R0. Verifique a edição gráfica
     original, inserção entre portas, escopo e versões das instâncias, edição de componentes,
     ciclo de vida dos casos, envoltórias coerentes, estados de resolução e rastreamento ao
     parâmetro de origem. Na reorganização da interface, preserve equações, casos, exportações
     e a origem dos resultados. Classifique otimizações e explorações adicionais como evolução
     quando excederem a paridade do original.
5. **Análise sobre desenho (E5, fluxo inicial implementado).**
   - A ponte React hospeda a prancheta original com `data`, `setTriggerValue` e `parentElement`.
     A API usa `core/analise_desenho.py` para importar fundos, calcular marcas e gerar o Word.
     A análise é salva como documento do projeto, com o fundo, a escala e as marcas.
   - Para regerar as referências de análise, use `migration/gerar_referencias.py
     --origem <clone> --analise-desenho` no ambiente original.
   - Confira os formatos e operações de medição da página 20 do R0 contra o inventário original.
     Documente a revisão do arquivo de origem, unidade, escala e precisão, distinguindo raster
     calibrado de geometria vetorial. Planeje camadas, cotas, anotações e elementos adicionais
     conforme o inventário e a prioridade, com transferência de medidas e contornos na E7.
6. **Desenhar seção (E6).**
   - Antes de implementar a nova interface, defina e valide a estrutura comum de navegação,
     documentos e painéis da [seção 9](#9-arquitetura-de-navegação-e-painéis). Use o Montador
     existente para verificar a troca de contexto e a preservação do estado. Integre o editor
     de seção a essa estrutura com os modos Geometria, Propriedades, Análise e Memorial.
     O primeiro incremento da estação já separa as quatro áreas globais, o seletor de ferramentas
     e os modos do Montador. O teste de alternância entre montagem e desenho cobre recuperação de
     vista, seleção e subaba da montagem. A entrada de Documentação consulta os documentos reais
     do projeto. O Memorial do Montador disponibiliza as exportações individuais existentes. O
     editor de memorial em blocos, a consolidação, os modos das demais ferramentas e os painéis
     encaixáveis seguem no roteiro das respectivas entregas.
   - As referências dos 17 modelos já foram extraídas do original com
     `migration/gerar_referencias.py --origem <clone> --secoes`. O teste de referência distingue
     as propriedades exatas das propriedades calculadas por malha.
   - **Primeiro incremento feito (DS-001 e DS-002):**
     - `migration/copiar_esboco_js.py` gera `frontend/src/modules/secao/prancheta/esboco.js` a
       partir de `components/editor_numerico.js` e `components/esboco/*.js`, juntando-os na
       ordem do original e acrescentando só `desmontar` e as exportações de teste. Não edite o
       arquivo gerado: rode o script de novo. Use `--conferir` para comparar com o original.
     - `migration/derivar_testes_js.py` leva os 22 testes em Node do original
       (`test_esboco`, `test_esboco_edicao`, `test_pontos_de_analise`) para
       `backend/tests_studio/test_*_js_original.py`, com o mesmo texto, rodando contra o editor
       gerado.
     - `backend/app/modules/secoes.py` reúne as funções de conta extraídas de
       `desenhar_secao_ui.py`. A API fica em `/api/v1/sections/{sources,model,evaluate}`; cada
       cartão e cada linha dizem o motor ("exato" ou "malha").
     - As referências da tela original saem de `gerar_referencias.py --secoes-tela`
       (`fixtures/referencias/secoes_tela.json`, 17 modelos × 2 jogos de medidas). Há também
       soluções analíticas em `test_regressao_secoes.py`.
     - Na tela, `frontend/src/modules/secao/CentroDaSecao.tsx` tem os modos Geometria e
       Propriedades e grava um documento `section` no formato `gbenger-studio/secao/v1`.
   - **Incrementos seguintes feitos (DS-003 a DS-006), todos com referência do original:**
     - DS-003: perfil do catálogo, seção salva, DXF com camadas (DWG recusado) e "Usar esta
       seção" (salvar no catálogo); `--secoes-entradas`, `test_entradas_secoes.py`.
     - DS-004: esforços, mapas σ/τ/von Mises (as figuras do original, PNG idêntico), junções e
       pontos K, no modo Análise; `--secoes-tensoes`, `test_tensoes_secoes.py`. A conta roda na
       trava do núcleo, em thread; o subprocesso ainda não foi necessário (medir antes).
     - DS-005: testar o desenho (faixas das letras, regras, varredura e configurações), no modo
       Propriedades; `--secoes-teste`, `test_teste_do_desenho.py`.
     - DS-006: memorial (Word e PNG de `_registro`), no modo Memorial, em
       `/api/v1/sections/report/{docx,png}`; `--secoes-memorial`, `test_memorial_secao.py`.
     - "Registrar no projeto" e o uso da seção no Montador ficam para a E7 (IN-002).
   - Inclua os 17 modelos, o DXF, o catálogo e os mapas de tensão. Preserve coordenadas físicas,
     formas, operações geométricas, furos e cotas paramétricas do original. Valide topologia e
     discretização. Identifique a origem de valores tabelados, geométricos exatos e por malha.
     Para propriedades avançadas e tensões, informe método, carregamento e aplicabilidade.
     Use também referências independentes para retângulo, círculo, anel, perfis idealizados e
     seções compostas, assimétricas e com furos.
7. **Integração (E7).**
   - Referências dinâmicas entre documentos: seção → Montador (`montador_secoes.desenhada`) e
     desenho ↔ Montador.
   - Já feito: seção → Montador como no original (`volta_da_secao`). O bloco Seção desenhada tem
     "Desenhar uma seção nova"; a seção aberta assim mostra o aviso de volta, "Salvar e voltar"
     (grava no catálogo e escolhe a seção no bloco) e "Voltar sem seção". Estado em
     `stores/workspace.ts` (`volta`).
   - Já feito: vínculo com versão. O documento da montagem guarda `referencias[no] = {documento,
     nome, versao}` (fora do `montagem/v1`); o inspetor do bloco diz se está em dia, se a seção
     mudou (Atualizar ou Manter fixada) ou se a referência quebrou; a Documentação marca a
     montagem. O defeito 2 foi corrigido no núcleo (seção 7).
   - Já feito: "Abrir no Montador" da marca da Análise (`/api/v1/drawing-analysis/to-assembly` e a
     ação `abrir_com_valores` do Montador), igual ao `_abrir_no_montador` do original, mas numa
     montagem nova do projeto, em vez de sobrescrever a aberta. Também feito: "Voltar ao desenho" (a
     montagem guarda `origem`; os números da conta voltam para a marca) e cotas com nome → bloco
     Medida do desenho com vínculo. Defeito 9: o bloco Medida sozinho quebra no original.
   - Identifique cada referência por origem, tipo, dimensão, unidade, revisão e dependências.
     Dê a opção de vínculo dinâmico, valor fixado na revisão ou cópia independente. Ao mudar a
     fonte, recalcule ou marque os dependentes como desatualizados conforme a política do
     vínculo. Detecte referências quebradas e ciclos. Resolva realimentações somente por um
     mecanismo explícito de resolução e convergência.
   - Use as convenções de unidade existentes e valide grandezas e conversões nas fronteiras.
     Separe documentos técnicos de preferências de layout. Verifique salvamento automático,
     recuperação, concorrência, revisões e importação/exportação de documentos.
   - Já feito (IN-001 e MF-004 migrados): as três ferramentas em abas no mesmo projeto, o modo de
     cada documento preservado (`vistas` em `stores/workspace.ts`), e a Documentação reunindo os
     documentos por ferramenta com "Abrir o memorial". Também feito: memorial consolidado (ZIP com
     índice e procedência, `POST /api/v1/projects/{id}/memorial`), recusado com vínculo
     desatualizado ou quebrado. IN-002 migrado.
   - Já feito: conjuntos na integração. A seção desenhada para a peça volta com `secao.documento` e
     `secao.versao` (em `SecaoDaPeca`); o inspetor da peça diz se está em dia, se mudou (Atualizar
     ou Manter fixada) ou se quebrou; digitar A, I ou W deixa a seção manual e solta o vínculo.
     Memorial do conjunto em Word (`app/modules/conjuntos/memorial.py`,
     `POST /api/v1/assemblies/report/docx`, botão "Memorial"): premissas, esquema em PNG, peças,
     cargas, reações e máximos por caso, e o modelo das tabelas com método, reações afins,
     deslocamentos e a solução global; versão do documento, motor e limitações. O consolidado
     traz o Word de cada conjunto e recusa a peça com seção desatualizada (CA-005).
   - Já feito: importação e exportação do projeto (`app/modules/pacote.py`,
     `GET /api/v1/projects/{id}/export` e `POST /api/v1/projects/import`, botões Exportar e Importar
     na Visão geral). O arquivo `gbenger-studio/projeto/v1` leva documentos com versão e revisões e
     as seções salvas do catálogo que eles citam; importar nunca sobrescreve: cria projeto novo e
     troca os ids antigos pelos novos em todo o conteúdo. É também o backup do uso local (E8).
   - Entregue o memorial individual de cada módulo e a consolidação na área global Documentação.
     Identifique a avaliação, a revisão e a versão do motor que fundamentam cada emissão. Se
     houver resultado desatualizado, bloqueie a emissão como atual ou identifique a revisão
     histórica explicitamente. Preserve os formatos entregues e amplie Bibliotecas conforme
     os fluxos migrados.
8. **Refinamento (E8).**
   - Valide os modos de layout, a alternância entre documentos, a legibilidade em telas menores,
     o acesso por teclado e o desempenho das pranchetas e dos editores.
   - Meça latência, memória e responsividade com tamanhos crescentes de modelos e documentos.
     Calcule somente quando há mudança semântica. Inclua progresso e cancelamento onde o método
     permitir, invalide caches por dependência e descarte respostas de revisões antigas.
   - Prepare implantação reproduzível, migrações, configuração por ambiente, logs, backup e
     restauração. Verifique validação de expressões e arquivos, limites de processamento e
     isolamento de projetos em uso compartilhado. Valide PostgreSQL e o armazenamento de
     artefatos no ambiente de produção conforme o uso. SQLite segue disponível no desenvolvimento
     e no uso local. Avalie Docker e armazenamento de objetos por necessidade de implantação.
   - Já feito (uso local): registro em `<pasta de dados>/logs/studio.log` com rodízio
     (`app/registro.py`): `Server-Timing` em toda chamada, aviso de chamada lenta (> 2 s), erro não
     tratado com traceback, e `GET /api/v1/system/log` com o fim do arquivo. Backup e restauração
     pelo projeto em arquivo (E7, acima). Medição: `scripts/medir_desempenho.py` (tempo e memória
     com tamanhos crescentes). Ela achou o conjunto desenhado quadrático/cúbico (matriz densa e
     SVD sobre todos os subtrechos: 20 vãos em 2 s, 100 vãos com mais de 300 MB, mecanismo de 100
     vãos em 105 s); agora a rigidez é esparsa, uma LU (`splu`) resolve todos os casos e o
     mecanismo sai por iteração inversa: 200 vãos e 3 casos em 1,3 s e 84 MB, mecanismo em 0,1 s
     (`tests_studio/test_desempenho.py`).
   - Não feito, por decisão de uso local: Docker, PostgreSQL de produção, armazenamento de objetos e
     isolamento entre usuários. Entram quando houver implantação compartilhada.
   - VPS (Hostinger, `srv2238535.hstgr.cloud`, Ubuntu): serviço `gbenger` com
     `scripts/servir_online.py` (usuário `studio` e senha em `/etc/gbenger/studio-password`) atrás
     do Caddy, dados em `/var/lib/gbenger`. Para atualizar com o commit atual, da raiz:
     `powershell -File scripts/atualizar_vps.ps1` (chave `~/.ssh/gbenger_hostinger_ed25519`). Ele
     compila a tela, monta o pacote só com o que está no git e roda `scripts/vps_ativar.sh`: guarda
     os dados em `/var/backups/gbenger/<release>`, troca `/opt/gbenger/app`, confere a saúde e
     volta sozinho se falhar. Atualizada em 10/12/2026 para o commit 414a1e0 (Estruturas, fases 1 a 5).

**Critério de fechamento do R0 (páginas 28–29 do PDF).** Demonstre, na matriz, os fluxos de criar,
salvar e reabrir projetos e documentos, alternar ferramentas, usar os três motores e as funções
originais migradas, compartilhar referências e invalidar resultados quando a fonte muda. Registre
evidência reproduzível, tolerâncias, hipóteses, avisos, divergências e limites. A expansão para
outras disciplinas fica depois dessa entrega, conforme as prioridades de evolução do PDF.

**Situação do fechamento (10/12/2026).** As 21 linhas das funções originais (MF, AD, DS) e as
duas de integração (IN) estão `migrado` na matriz, com evidência em teste:
- criar, salvar e reabrir projetos e documentos, alternar ferramentas: IN-001 e MF-004;
- três motores e funções originais: MF-001 a MF-014, AD-001, DS-001 a DS-006;
- compartilhar referências e invalidar quando a fonte muda: IN-002 (Montador e peça do conjunto,
  Atualizar ou Manter fixada, referência quebrada, memorial consolidado recusado).
Evidência reproduzível: `uv run pytest -n 4` no backend (6182 passam, 0 falham no Windows desde
esta data), `pnpm test` e `pnpm e2e` no frontend, e `python scripts/conferir_matriz.py`.
Tolerâncias: `backend/tests_studio/paridade.py` (1e-9 relativo; uma unidade da última casa
exibida). Divergência registrada: as figuras de referência foram gravadas no Linux, com a
DejaVuSans. No Windows o núcleo usa a Segoe UI, e a comparação pixel a pixel só roda quando a fonte
é a das referências (`paridade.fonte_das_referencias`); números, tabelas e legendas são sempre
comparados. Também do fechamento: dois defeitos do Windows corrigidos, que antes eram as "10
falhas antigas" (banco que não descartava por conexão aberta, e leituras sem UTF-8).
Limites que ficam abertos e registrados:
- a política do vínculo hoje é uma só: dinâmico com aviso, Atualizar e Manter fixada. A cópia
  independente explícita não existe; digitar A, I ou W na peça solta o vínculo;
- ciclos entre documentos não ocorrem (a seção não depende de nada); os ciclos de subfluxos são
  detectados na conferência do conjunto (CA-001);
- CA-002 segue `parcial` no escopo do Adendo A (pressão, distribuída e deslocamento como fontes;
  problema fora do plano), assim como a P5;
- E8 sem Docker, PostgreSQL de produção e uso compartilhado (decisão de uso local).

## 9. Arquitetura de navegação e painéis

A revisão do protótipo em tema claro define três níveis de navegação. A estação atual já tem
projetos, abas de documentos, painéis redimensionáveis e recolhíveis, tema claro e estado do
Montador por documento. A revisão descreve a interface-alvo e as mudanças de organização a fazer
sobre os recursos existentes.

### 9.1. Áreas globais, ambientes e modos

| Nível | Pergunta | Organização |
|---|---|---|
| Global | Onde quero trabalhar? | Tela de entrada com as áreas; Projetos, Bibliotecas e Documentação servem a todas |
| Área | Qual ferramenta preciso usar? | Os módulos da área no trilho e todas as ferramentas na primeira tela dela |
| Modo do documento | Que parte do trabalho estou fazendo? | Abas próprias da ferramenta ativa |

| Área global | Responsabilidade |
|---|---|
| Projetos | Página inicial com projetos recentes, arquivos, documentos, revisões e resumo por tipo de documento. Um projeto pode reunir os cálculos, desenhos e seções de um equipamento, instalação ou estrutura. |
| Áreas de trabalho | Estruturas metálicas, Elementos de máquinas, Fluidos e térmica e Fórmulas ([ADR 0011](documentation/adr/0011-entrada-por-areas.md)). |
| Bibliotecas | Gestão dos dados, componentes e metodologias reutilizáveis em projetos. |
| Documentação | Organização e exportação de memoriais, relatórios e registros que reúnem documentos do projeto. |

Configurações, ajuda e perfil ficam em comandos auxiliares. Calcular, salvar, registrar revisão e
exportar são comandos do contexto ativo. Modelo, Resultados e Exploração aparecem no documento
da ferramenta a que pertencem.

**Atualização de 22/12/2026:** o programa começa pela **tela de entrada**, com um retângulo por área, e
o trilho mostra só os módulos da área aberta. Código em `frontend/src/modules/inicio/` (áreas, desenhos
e a primeira tela de cada uma), `layouts/Cabecalho.tsx` (a barra única) e `layouts/endereco.ts` (a tela
no endereço). Os módulos dizem a área em `areas`, no manifesto. Leia o ADR 0011 antes de criar uma área.

**Atualização de 11/12/2026:** o trilho de Engenharia passa a ser **por módulo**, com as
ferramentas do módulo no explorador, cadeado quando bloqueado e busca por Ctrl+K. Está no §2 de
[`documentation/plano_de_modulos.md`](documentation/plano_de_modulos.md). O texto abaixo descreve a
organização anterior, que continua valendo para os modos de cada ferramenta.

Engenharia deve aceitar futuras ferramentas agrupadas por disciplina dentro da mesma área global.
As possibilidades incluem engenharia geral (fórmulas e unidades), geometria (desenhos e seções),
estruturas (vigas, pilares e treliças), ligações (placas de base, chumbadores, parafusos e soldas),
elementos de máquinas (eixos, rolamentos, engrenagens e molas), fluidos (tubulações, bombas e redes),
térmica (condução, convecção, radiação e trocadores) e equipamentos (vasos e transportadores).

### 9.2. Modos de cada ferramenta

| Ferramenta | Abas contextuais |
|---|---|
| Montador de fórmulas | Modelo, Resultados, Exploração e Memorial |
| Análise sobre desenho | Desenho, Análise, Resultados e Memorial |
| Desenhar seção | Geometria, Propriedades, Análise e Memorial |
| Análise integrada de conjuntos mecânicos (Adendo A, após R0) | Modelo, Resultados, Exploração e Memorial |
| Análise estrutural futura | Modelo, Carregamentos, Resultados, Exploração e Memorial |
| Redes de tubulações futuras | Modelo, Cenários, Resultados, Exploração e Memorial |
| Transferência térmica futura | Modelo, Condições térmicas, Resultados, Exploração e Memorial |

Cada ferramenta define os próprios modos e painéis. Em Desenhos, **Desenho** reúne prancheta,
fundos e escalas, **Análise** organiza a configuração e as entradas das marcas, e **Resultados** reúne
suas verificações e limites. Em Seções, **Geometria** edita o esboço, **Propriedades** apresenta
grandezas com identificação do motor, e **Análise** reúne esforços, mapas e verificações da seção.

### 9.3. Montador de fórmulas

| Modo | Responsabilidade e organização |
|---|---|
| Modelo | Construção do problema. Biblioteca de blocos e explorador à esquerda, fluxo na prancheta, equações, condições e hipóteses no painel complementar, e variáveis, incógnitas e materiais no inspetor. Casos de carga ficam num painel expansível de entradas. Consistência e erros ficam no status e nas mensagens. |
| Resultados | Interpretação da solução. Subabas Resumo, Condições, Casos de carga, Equacionamento e Diagnóstico. Reúne indicadores, verificações, resultados por caso e envoltórias, o passo a passo, hipóteses, limitações, erros e avisos. |
| Exploração | Investigação de alternativas. Subabas Sensibilidade, Paramétrica, Otimização, Catálogos e Comparação. Reaproveite a sensibilidade, as curvas e varreduras, a busca em faixas, a seleção de catálogos e a comparação A/B já entregues. |
| Memorial | Editor técnico em blocos para o cálculo ativo, com objetivo, premissas, entradas, equações, tabelas, figuras, resultados e revisão. Disponibiliza os comandos de exportação individual. |

O Equacionamento pode aparecer no painel de Modelo e detalhado em Resultados. As duas vistas leem
a mesma avaliação do motor. Em Resultados, identifique separadamente a grandeza requerida, a dimensão
adotada, a utilização com o valor adotado, as hipóteses, o critério governante e o atendimento às
condições. O cálculo requerido e a verificação do adotado têm significados próprios. A comparação
entre casos cadastrados pertence a Resultados. A comparação de alternativas de projeto pertence a
Exploração.

Sensibilidade, varreduras, buscas e comparação operam sobre uma cópia do estado de trabalho. As
mudanças passam para o documento somente pelo comando explícito **Aplicar solução ao modelo**. A
referência A/B deve continuar disponível durante a investigação. Croquis, valores e gráficos do
protótipo ilustram a organização da interface. Nas telas entregues, exiba os dados da avaliação real.

### 9.3.1. Fórmulas de artigos (20/12/2026)

Módulo próprio, Fórmulas, para aplicar fórmulas de qualquer assunto (estudos, custos, contabilidade) e
enviá-las às áreas que vão usá-las. Decisões no [ADR 0010](documentation/adr/0010-formulas-de-artigos.md).

- **Backend:** `backend/app/calculo/formulas/artigos/`. `leitor` e `entrada` leem; `blocos` registra
  Fórmula de artigo e Comparar no motor; `folha` aplica as ações; `painel` diz o que a tela mostra;
  `casos` faz tabela e gráfico; `faixa` vai do resultado desejado para as incógnitas (aba Testar faixa);
  `salva` fecha a folha em bloco; `relatorio` gera Word, Excel e o registro.
- **Parte Geral** (`geral.py`): números sem unidade física, com rótulo livre (R$, %) e centavos.
- **Módulo:** `app/modules/formulas/` (`api.py`, `biblioteca.py` com as áreas de destino).
- **Rotas:** `/api/v1/formulas/articles` (`read`, `cases`, `range`, `repeated-letters`, `areas` e a
  biblioteca) e `/api/v1/formulas/received` (o que cada área recebe).
- **Frontend:** `modules/formulas/formulas-de-artigos/` usa o `Canvas` do Montador; `Recebidas.tsx` é a
  ferramenta Fórmulas recebidas de cada módulo de destino;
  `modules/formula-studio/lib/folha.ts` faz os dois modos de tela.
- **Testes:** `test_formulas_de_artigos.py`, `test_formulas_salvas.py`, `test_relatorio_das_formulas.py`,
  `test_faixa_das_formulas.py`, `test_formulas_gerais.py`, `test_areas_das_formulas.py`,
  `tests/unit/formulas-de-artigos.test.ts` e `e2e/formulas-de-artigos.spec.ts`.
- **Próximas rodadas:** ler print (IA externa primeiro, interna na VPS depois), recortar do PDF, tabelas e
  curvas, somatórios e integrais.

### 9.4. Bibliotecas e documentação

| Grupo | Tipos de material reutilizável |
|---|---|
| Dados de engenharia | Materiais e suas propriedades, perfis comerciais, componentes, catálogos e dados de fabricantes |
| Metodologias | Fórmulas, blocos e conjuntos com versões que possam ser inseridos em outros projetos |
| Geometria | Seções personalizadas desenvolvidas pelo usuário |
| Apoio técnico | Referências normativas e bibliográficas, modelos de documentos, memoriais e relatórios |

Bibliotecas é a área de gestão. A seleção de componentes dentro de Exploração e a inserção de
blocos ou conjuntos no Modelo consultam essas fontes no contexto da tarefa. Um conjunto de placa
de base, por exemplo, pode ser salvo como metodologia versionada e inserido em outro projeto com
esforços, dimensões e materiais daquele trabalho.

| Memorial no módulo | Documentação global |
|---|---|
| Usa a avaliação e a revisão do cálculo, desenho ou seção ativos. | Reúne documentos e revisões do projeto. |
| Edita o relato e o equacionamento específicos e exporta o documento individual. | Organiza e exporta o relatório consolidado, com a procedência dos dados e aviso de referências desatualizadas. |

Um memorial consolidado pode reunir as premissas do projeto, materiais da biblioteca, desenhos,
propriedades das seções, cálculos de dimensionamento, verificações e conclusões. Inclua dados,
equações, gráficos, imagens e tabelas por referência ao documento de origem.

### 9.5. Documentos abertos e organização dos painéis

Abas de documentos ficam em uma faixa própria, abaixo da navegação global e acima dos modos.
Uma montagem, um desenho e uma seção do projeto podem ficar abertos ao mesmo tempo. Ao trocar a
aba ativa, recupere o modo, zoom, seleção, parâmetros, organização dos painéis e estado de edição
do documento. Salvar e fechar afetam o documento indicado. O estado de visualização e o conteúdo
técnico salvo têm ciclos de persistência distintos.

O layout equilibrado segue o protótipo aprovado, com explorador/biblioteca, modelo, painel
complementar e inspetor. Em uma tela de 1920 px, use 15% / 35% / 30% / 20% como ponto de partida.
Em telas menores, recolha painéis para preservar a legibilidade. Os três modos iniciais são
**Equilibrado**, **Modelagem** e **Análise**. Os painéis devem permitir redimensionar, recolher,
arrastar, encaixar, maximizar um painel para trabalhar em tela cheia, dividir a área entre
documentos, salvar e restaurar layouts e usar modo foco. Parta do redimensionamento e do
recolhimento existentes e entregue os demais gestos de forma incremental.

### 9.6. Tecnologia e critérios para a primeira versão

React e TypeScript sustentam a aplicação. React Flow permanece na prancheta de fórmulas, Zustand
guarda o estado da estação, Plotly apresenta gráficos científicos, KaTeX renderiza as equações e
FastAPI expõe o núcleo de engenharia. Avalie Dockview para encaixe e abas sobre a base atual de
`react-resizable-panels`, TanStack Table para tabelas técnicas, MathLive para edição matemática e
Konva.js para futuras ferramentas gráficas. Decida a adoção após testes de integração, desempenho
e acessibilidade em fluxos reais, incluindo teclado, foco e restauração de layout. As pontes dos
editores legados e a paridade com o original continuam sendo parte da migração.

A primeira versão prioriza quatro áreas globais, três ferramentas de Engenharia com cerca de
quatro modos cada, três layouts e quatro painéis redimensionáveis no layout equilibrado. Os
módulos usam um núcleo computacional, um sistema de projetos e um sistema de bibliotecas
compartilhados. Expanda as bibliotecas, a documentação consolidada e os recursos avançados de
otimização conforme a migração. A navegação deve acomodar essa expansão sem criar uma área global
por disciplina.

Valide a navegação com Playwright ao alternar entre documentos de ferramentas diferentes e
restaurar o estado de cada um. Nas entregas correspondentes, teste a edição de casos em Modelo e
a conferência em Resultados, a exploração em cópia até a aplicação explícita e a procedência da
revisão num memorial consolidado. Registre as funcionalidades entregues na matriz de equivalência
e use as referências de cálculo para comprovar a paridade.

### 9.7. Variáveis do projeto (10/12/2026, pedido 3)

A "segunda camada de integração" entre os documentos: uma tabela por projeto (documento do tipo
`variables`, sem mudar o banco) com nome, conta, unidade e descrição. Exemplo do pedido:
`F = 10 kN`, `F_pino = 25% * F`, `F_braco = F - F_pino`, `M_braco = F_braco * 300 mm`.

- **Conta** (`frontend/src/lib/variaveis.ts`, sem `eval`): `+ − * / ^`, parênteses, `25%`, `1/4`,
  unidade colada no número (`2 kN`, `300 mm`, `30°`), `raiz`, `sen/cos/tan` (pedem ângulo com
  unidade), `asen/acos/atan/atan2`, `min/max` (argumentos com `;`), `exp/ln/log`, `pi`. A base é
  N, mm e s, e a grandeza é conferida (força + comprimento é erro; um número sozinho vale na
  unidade da linha). Ciclo, nome repetido e "usa variável com erro" ficam na linha.
- **Campo com variável**: em Montador (valores da montagem) e no conjunto desenhado (intensidade da
  força, momento, distribuída e "resiste a"), digitar `=` abre a lista; `=F_pino` ou `=F/4` leva o
  valor na unidade do campo (kN, kN·m, kN/m…). O documento guarda em `conteudo.variaveis` a conta,
  o valor de cada variável usada e o resultado na base. O selo `=F_pino` ao lado do campo põe a conta
  para editar; digitar um número solta da variável. Vínculo cujo campo mudou por outro caminho
  (desfazer, arrastar) é descartado ao salvar.
- **Mudou**: o documento mostra "As variáveis do projeto mudaram: 2,5 → 3 kN" com **Atualizar**
  (e **Soltar da variável** quando ela saiu ou tem erro). "Usada em", na tabela, lista os campos e
  quais estão a atualizar. O memorial consolidado traz a tabela em Word e é recusado (409) com campo
  desatualizado ou quebrado: o servidor só compara o valor gravado de cada variável usada.
- Ainda não recebem variável: a planilha de casos do Montador, o modo Avançado do conjunto e as
  medidas de peças e nós. Entram pela mesma `useEntradaComVariavel` e uma chave no documento.

### 9.8. Vigas e eixos (10/12/2026, pedido 1)

A página `vigas_eixos` do programa antigo virou uma ferramenta de consulta (documento `beam`, sem
mudar o banco), com o mesmo núcleo (`beam_script`, `beam_analysis`, `beam_charts`, `desenho_da_viga`).

- **Contrato**: a prancheta guarda um modelo JSON (barra, seção, material, apoios, rótulas, cargas,
  combinações). O servidor escreve esse modelo na linguagem de texto do original, uma linha por item
  (`backend/app/modules/vigas.py`, `linhas`), e o interpretador do núcleo valida e resolve. Erro de
  linha volta com o id do item, e a prancheta pinta o culpado ("B fora da barra", "mola sem
  rigidez", "a barra não fica de pé"). O caminho inverso (`/beams/from-text`) lê o texto e devolve o
  desenho; seção ou material que o desenho não sabe representar ficam como linha de texto.
- **Prancheta** (`Prancheta.tsx`): apoios Pino, Rolete, Engaste, Deslizante, Trava axial e Mola;
  rótula; força, momento, distribuída trapezoidal (dois cliques), axial com excentricidade, axial
  distribuída e torque. Um clique põe e abre o valor ali mesmo, com o sentido. Arrastar move e
  encaixa nos pontos que existem e na grade de ≈ L/60 (Alt solta). As pontas da distribuída mudam o
  trecho, e a ponta da barra muda L, levando junto o que estava nela. Delete apaga, e Ctrl+Z/Ctrl+Y
  desfazem 80 passos. As reações aparecem em verde no desenho, com a cadeia de cotas embaixo.
- **Diagramas** (`Diagramas.tsx`): V, M, flecha, rotação, N, T, σ (sup. e inf.) e von Mises, na
  mesma escala de x da prancheta. A linha do mouse lê todos os diagramas no mesmo x, e cada um marca
  o máximo e o mínimo. N e T entram sozinhos quando a barra tem axial ou torque. "M do lado
  tracionado" inverte o momento.
- **Resultados**: reações com o equilíbrio conferido e o grau hiperestático; extremos (um clique leva
  à consulta); escoamento por von Mises; flecha contra L/n; flambagem no plano e fora dele; seção
  crítica. A consulta numa seção dá esforços, σ, τ e von Mises; com "a barra gira", também a fadiga.
  Ela abre no Montador as contas que servem ("Barra retangular: achar a altura", "Eixo: achar o
  diâmetro", fadiga, coluna), com o mesmo `useLevarAoMontador` do conjunto. Com combinações, a
  envoltória de V e M mostra qual combinação governa.
- **Casos**: cada carga tem um caso (vazio = Permanente). Uma combinação pesa os casos, e os
  diagramas de cima usam as cargas sem fator.
- **Variáveis**: o valor de cada carga (e o do fim do trecho) aceita `=nome`, chave `id:valor` /
  `id:valor2`. O aviso "mudou → Atualizar" é o mesmo das outras ferramentas.
- **Saídas**: Word da barra (esquema, reações, equilíbrio, extremos, verificações, envoltória,
  diagramas e o texto do modelo) e o memorial consolidado; barra que não resolve fica de fora.
  Os 9 modelos prontos do original estão no menu e fazem a volta desenho → texto → desenho nos testes.
- Provas: `backend/tests_studio/test_vigas.py` (biapoiada 55/55, contínua 37,5/125/37,5, ELU 198
  kN·m, erros por item, volta dos 9 exemplos), `frontend/tests/unit/viga.test.ts` e
  `frontend/tests/e2e/vigas.spec.ts` (clique, valor, arrasto 45/35, erro e desfazer, comprimento,
  consulta, distribuída em dois cliques, texto, Word, recarregar).

### 9.9. Estruturas: Vigas e eixos e Conjuntos juntos (10/12/2026)

(A tela de Vigas e eixos descrita em §9.8 saiu na fase 5; o servidor de vigas continua, usado por
Estruturas para a barra reta, o texto, os modelos do original e o Word.)

Pedido: uma ferramenta só, como um Ftool, sempre 2D (regra de projeto, nada em 3D). Plano em 5 fases,
um commit por fase: (1) modelo e motor únicos no servidor; (2) uma ferramenta "Estruturas" no trilho
no lugar de Conjuntos e Vigas e eixos; (3) N, V, M e deformada desenhados nas barras; (4) detalhe da
barra (diagramas alinhados, consulta, tensões, fadiga, Montador); (5) Word, modelos prontos, texto, e2e.

Fase 1 (feita): o `Portico` (conjunto v2) ganhou forma da seção e material por peça (a linguagem do
original: A, I, W, E e densidade saem do interpretador), força ao longo da peça (`direcao="local"`)
com excentricidade, distribuída axial, torque, apoio deslizante (e rolete a 90° = trava axial), peso
próprio, combinações com envoltória e governantes, segunda ordem e L/n. `app/modules/estrutura.py`
prepara (forma → seção, peso → carga), resolve pelo pórtico plano, combina os casos e, se todas as
peças estão numa linha reta, converte para `ModeloDaViga` (`para_viga`) para o detalhe pelo núcleo de
vigas (`/assemblies/frame/detail`). `de_viga` (e `/assemblies/frame/from-beam`) leva a viga antiga
para a estrutura. Os dois motores concordam (`tests_studio/test_estrutura.py`: inclinadas, peças ao
contrário, rótula, mola, deslizante, axial excêntrica, os 9 exemplos de viga). O M de cada peça é no
eixo dela (peça desenhada de j para i: M com o sinal trocado; V e N iguais). Torque só vale na barra
reta: num pórtico vira pendência no torque.

Fase 2 (feita): "Estruturas" no trilho abre os documentos `assembly` e `beam` (sem migração do banco;
a viga antiga vira estrutura ao abrir, com os vínculos de variável mapeados, e é gravada como
estrutura; o memorial trata `beam` com `portico` como estrutura). Reações e o item que impede a conta
aparecem no desenho já no Montar. Paleta com deslizante (S) e torque (T); painel com forma/material
da peça, direção da força (local) e excentricidade, distribuída axial, trilho do deslizante, peso
próprio, 2ª ordem, L/n e combinações (no seletor de casos). Deslizante com trilho ao longo de uma
barra reta não tem par no núcleo de vigas: vira pendência.

Fase 3 (feita): diagramas nas barras (modo Forças). Cada peça mostra o valor nos extremos (maior
positivo e menor negativo, sem rótulo para ruído abaixo de 2 % do maior); parado sobre uma peça, lê
N, V, M e δ no ponto (`lib/diagramas.ts`, interpolação dos pontos do motor); escala do diagrama e da
deformada (0,25× a 8×) e o fator real de ampliação da deformada no canto. A deformada passou a usar o
maior deslocamento ao longo das peças (antes só o dos nós, e numa biapoiada ela saía da tela).
"Envoltória" no seletor (com combinações): curva do maior (azul) e do menor (vermelho) em cada ponto,
com a nota de que N, V e M da envoltória não são simultâneos e a tabela dos governantes; verificação
usa uma combinação por vez (a envoltória não alimenta nenhuma conta). Seção: o cartão
"f_y ÷ von Mises" diz o coeficiente pedido e fica vermelho se não atende (a tabela de verificações
já reprovava; só o cartão não comparava). Testes intermitentes investigados (Rev. 04, AT-06): as
Variáveis gravavam cada mudança em paralelo com a mesma versão e, com o servidor lento, a segunda
voltava 409 ("Não gravado"): agora gravam em fila. E2E de exportação ia para Projetos antes de a
montagem nova abrir (ela puxava a tela de volta). E os e2e que criam projeto seguiam antes de o
servidor responder ("Nova estrutura" sem projeto aberto leva a Projetos): agora esperam o campo do
nome esvaziar, que é quando o projeto já está aberto. Suíte e2e passou inteira com 4 workers, duas
vezes seguidas.

Fase 4 (feita): detalhe da peça (modo Forças, peça selecionada). Diagramas N, V, M e δ alinhados
com máx e mín, cursor e clique para fixar a seção; "Consulta numa seção" (s digitado, clicado ou
escolhido entre as seções notáveis: pontas e extremos de M, V e N) com N, V, M, T, flecha, σ, τ, von
Mises, ponto governante, fadiga (peça girante: σa, σm, τ) e as contas do Montador daquela seção.
Servidor: `POST /assemblies/frame/bar-section` (`estrutura.secao_da_peca`). Barra reta: núcleo de
vigas na linha toda (com torque). Pórtico: a peça isolada (`_isolada`), engastada na ponta j, com o
que as ligações fazem sobre ela num caso à parte (`__ligacoes`) somado à seleção numa combinação
(`__selecao`); pelo equilíbrio, N, V e M são os do pórtico, e tensões e fadiga saem do núcleo do
original sem fórmula copiada. A flecha vem do pórtico. Valores no eixo da peça (de i para j); a
posição devolvida é a estação do núcleo mais perto (≈1 mm). Limites: com 2ª ordem, a peça isolada é
de 1ª ordem (N, V e M podem diferir um pouco do pórtico); só A e I (sem forma) o núcleo recusa as
tensões (falta Q e t) e a mensagem pede a forma. Na envoltória, a peça selecionada mostra o maior e
o menor de N, V, M e δ ao longo dela. Testes: `test_estrutura.py` (pórtico com coluna nos dois
sentidos, C1, C2 e combinação; barra reta desenhada ao contrário; recusa e dica) e e2e. Suíte e2e
com 4 workers: 4 rodadas; 3 inteiras e 1 com "Failed to fetch" ao salvar versão na biblioteca do
Montador (montador.spec.ts:57). É erro de rede entre a tela e a API (via proxy do Vite), não de
conta; causa não achada, fica em aberto para investigar.

Fase 5 (feita): o Word da estrutura ("Memorial da estrutura") traz as combinações (reações e máximos
de cada uma) e quem governa na envoltória; se a estrutura é barra reta, inclui o memorial do núcleo
de vigas do original (`vigas.escrever_barra`, que agora escreve num Word aberto; `vigas.memorial`
usa o mesmo). Painel sem seleção: os 9 modelos de barra do original (de `/beams/examples`, abertos
como estrutura) e "Barra reta em texto" (`POST /assemblies/frame/text`, `estrutura.texto`): a
estrutura na linguagem do original, para copiar, ou colar um texto e desenhar (`/beams/from-text`
→ `/assemblies/frame/from-beam`); num pórtico, diz por que não há texto. Ida e volta testada nos 9
exemplos (mesmas reações). A tela antiga (`frontend/src/modules/vigas/`) saiu; os editores de seção,
material e combinações foram para `conjuntos/EditoresDaBarra.tsx`. As 5 fases de Estruturas estão
feitas.

Especificação "Engineering Dependency Graph", Revisão 04 (10/12/2026, PDF do usuário): avaliada
contra o código. Bate: Montador (blocos, incógnita, sensibilidade, catálogo), Seção (contorno e
malha, fy/FS), variáveis com desatualizado/quebrado, seção da peça com documento e versão, números da
mão francesa (teste em `test_portico.py`). Falta: "Verificar no Montador" cria uma cópia, não um
vínculo (AT-03); o modo Avançado já calcula a capacidade por um parâmetro (base da etapa F) e deve
ficar. Ordem combinada: fases 4–5 de Estruturas (etapa B), depois vínculos persistentes (C),
execução em cadeia (D) e o painel da Análise integrada (E).

## 10. Análise integrada de conjuntos mecânicos (Adendo A)

O Adendo A (páginas 34–49 do PDF) complementa as decisões de arquitetura, Montador, integração,
implementação, testes e produção do R0. Prepare a fundação nesta fase e entregue o módulo depois da
paridade dos três ambientes iniciais. O novo módulo pertence a Engenharia. Ele usa o Montador como
fonte executável das verificações locais, combina componentes e interfaces físicos e resolve
incógnitas do conjunto com rastreabilidade.

### 10.1. Conhecimento, física e geometria

| Representação | Responsabilidade |
|---|---|
| Matemática | Subfluxos versionados, expressões e critérios de cada componente. Portas públicas declaram grandeza, unidade, referencial, direção, domínio e origem. |
| Física | Vínculos, graus de liberdade, apoios, fontes de ações, carregamentos, leis de interface, equilíbrio e compatibilidade. |
| Geométrica | Dimensões, seções, regiões críticas, eixos, posições e orientação. A representação pode vir de tabelas, de um desenho 2D ou, futuramente, de uma visualização 3D. |

A identidade estável da instância liga as três representações. A hierarquia deve admitir conjunto,
subconjunto, componente, região/seção, modelo de análise e condição. Uma definição de biblioteca
gera instâncias parametrizadas com materiais, regiões, carregamentos e critérios próprios. Uma
peça admite várias seções ou pontos de análise e uma ligação pode ser verificada como componente
independente. Mantenha a versão usada em cada projeto quando houver uma nova versão na biblioteca.
O modelo em tabelas e esquema 2D precisa ser plenamente calculável.

Separe o grafo visual, o grafo de dependências matemáticas e o modelo físico. Um fio matemático
referencia informação. Uma interface física declara quais movimentos e esforços são transferidos,
em qual ponto e referencial e segundo qual lei. Modele interfaces rígidas, articulações, apoios e
rolamentos conforme seus graus de liberdade. Molas usam leis explícitas de força–deslocamento ou
momento–rotação. Soldas e parafusos precisam de um modelo de transferência e critérios locais.
Contato com separação e atrito fica para evolução quando exigir análise não linear.

### 10.2. Ações, resolução física e incógnitas globais

- **Ações e combinações.** Modele fontes conhecidas, variáveis e derivadas com unidade, ponto,
  direção, referencial, distribuição, domínio e procedência. Inclua forças, momentos, pressões,
  ações distribuídas e deslocamentos impostos quando o método se aplicar. Identifique regime,
  fase e histórico quando forem relevantes, sobretudo em fadiga. Permita ações independentes e
  correlacionadas por um parâmetro comum. Use coeficientes definidos pelo engenheiro ou por regra
  validada. Preserve os vetores simultâneos de cada caso, inclusive nas envoltórias.
- **Equilíbrio e interfaces.** Declare sinais e referenciais. Transporte os esforços ao mesmo
  ponto antes de somar forças e momentos (`M_O = M_P + r_OP × F`). Verifique ação e reação nas
  interfaces, equilíbrio por componente e equilíbrio global. Se o equilíbrio for insuficiente
  para determinar a distribuição, exija compatibilidade e rigidez aplicáveis. Dados insuficientes
  produzem diagnóstico de indeterminação e bloqueiam a conclusão.
- **Orquestração por caso.** Valide tipos, unidades, entradas, vínculos e domínio. Classifique o
  problema, resolva a física, alimente os subfluxos locais do Montador, consolide condições e
  resíduos e registre a revisão. Comece com relações analíticas e equilíbrio determinado. Evolua
  para rigidez linear (`K u = f`) e sistemas implícitos selecionados (`R(x) = 0`). Verifique
  singularidade, escalas, tolerâncias, convergência e raízes admissíveis. Alterações que afetem a
  distribuição exigem recalcular as reações e os esforços antes de reavaliar a resistência.
- **Solução global.** Resolva carga máxima na trajetória definida, dimensão comum, restrições
  simultâneas ou candidatos comerciais, com objetivo e domínio explícitos. Quando houver várias
  incógnitas, devolva a região admissível ou a solução para o objetivo declarado. Identifique todas
  as condições ativas por componente, região, caso e critério dentro da tolerância. Use utilização
  `U = S/R` quando `R > 0` e a razão for apropriada. O menor limite individual só resolve o caso
  de limites superiores monotônicos sobre uma carga comum. Nos demais casos, avalie a interseção
  de restrições, intervalos disjuntos, candidatos discretos e inviabilidade.
- **Estados e interpretação.** Distinga válido, desatualizado, indeterminado, incompatível, fora do
  domínio, sem convergência e sem solução admissível. Separe situação computacional, atendimento a
  um critério e validade física. Capacidade admissível considera os limites e fatores adotados.
  Início do dano ou escoamento e colapso progressivo só podem ser relatados com método físico
  correspondente. Resultado parcial precisa identificar o que foi avaliado e o que falta.

### 10.3. Arquitetura, dados e persistência

Mantenha a implantação como monólito modular Python/FastAPI. O orquestrador de conjuntos usa o
motor de geometria/seções para propriedades e referenciais, um serviço de física para equilíbrio,
compatibilidade e interfaces, o Montador para subfluxos e critérios e um solucionador global para
casos, restrições e incógnitas comuns. Todos compartilham unidades, materiais, seções, persistência
e procedência. Implemente adaptadores e serviços em `backend/app/` preservando `backend/core/`.

| Contrato conceitual do PDF | Dados a preservar |
|---|---|
| `Assembly` e `ComponentInstance` | IDs, revisões, instâncias, definição versionada, parâmetros globais e locais, referencial, interfaces, casos e modelos vinculados. |
| `SectionRegion` | Posição e orientação, dimensões, propriedades, material, origem e revisão geométrica. |
| `PhysicalPort` e `Interface` | Instâncias e portas dos dois lados, tipo, ponto, referencial, graus de liberdade e lei física. |
| `ActionSource` e `LoadCase` | Vetor ou expressão, unidade, ponto, distribuição, variável, correlação, regime, combinação e procedência. |
| `AnalysisModel` e `Criterion` | Subfluxo versionado, portas, domínio, hipóteses, equações, condições e referências. |
| `Parameter` e `Reference` | Escopo, valor ou incógnita, tipo, dimensão, limites, origem, vínculo ou valor fixado. |
| `SolveRequest` e `Result` | Revisão de entrada, snapshots, trajetória, método, resultados por caso, condições ativas, resíduos, tolerâncias, avisos e estados. |

Adapte nomes e armazenamento ao repositório. Avalie os grupos `/assemblies`, `/interfaces` e
`/load-cases` e as operações de validar, resolver, rastrear e explorar conjuntos na API versionada,
conforme os fluxos entregues. Valide expressões, unidades, vetores, pontos, referenciais e domínio
no backend. Interprete apenas a gramática matemática autorizada, com limites de processamento.
Registre entradas, saídas, revisões e versões efetivamente usadas. Descarte resultados atrasados
de revisões antigas e sinalize dependências invalidadas.

### 10.4. Experiência da ferramenta de conjuntos

Use a arquitetura da seção 9 e o tema claro de alta densidade para o layout de referência. O
esquema físico ocupa o centro por padrão. Vistas 2D e 3D, quando disponíveis, compartilham a seleção
da instância. Em **Modelo**, organize Componentes, Interfaces, Fontes e casos e Verificações como
subabas. Na árvore, navegue de montagem a instância, região, verificação e equação. Selecione uma
peça para destacar ações e interfaces ou uma condição para destacar sua região e o caminho de carga.
Permita abrir o subfluxo matemático por duplo clique.

**Resultados** reúne capacidade global, condições por componente, região e caso, equacionamento,
resíduos e avisos. **Exploração** inclui curvas de utilização por carga e dimensão, sensibilidade
por parâmetro e fonte, cenários, comparação de alternativas e, quando validado, catálogos e mapa
admissível entre fontes independentes. Exiba a trajetória, o caso e a mudança de governante.
Preserve o modelo de referência até aplicar explicitamente uma alternativa. **Memorial** registra
premissas, esquema, equações, resultados, revisão, procedência e limitações.

### 10.5. Fases de produção e critérios de avanço

| Fase do Adendo | Entrega | Critério de avanço |
|---|---|---|
| P0 · Fundação | Auditar as três ferramentas e os contratos atuais. Separar desenho, dependências, física e cálculo. Preparar tipos e unidades, escopos e subfluxos versionados na base compartilhada. | Contratos testados e paridade preservada. Começa agora, em paralelo à migração. |
| P1 · Migração R0 | Completar a migração do Montador, da Análise sobre desenho e de Desenhar seção conforme o roteiro R0. | Regressão e persistência dos três fluxos aprovadas segundo a seção 8. |
| P2 · Conjunto analítico | Instâncias, árvore, esquema 2D, tabelas editáveis, múltiplas fontes e interfaces simples de equilíbrio determinado. | Reproduzir o caminho de carga e as reações do exemplo de cinco componentes sem 3D. Depende de P1. |
| P3 · Solução global | Incógnita comum, restrições por caso, condições governantes, rastreamento, curvas e comparação. | Capacidade e mudanças de governante verificadas para as trajetórias de referência. |
| P4 · Acoplamento elástico | Rigidez linear, compatibilidade e equações implícitas selecionadas. | Distribuição, resíduos, tolerâncias e singularidades validados. |
| P5 · Expansão | Mapas multivariáveis, catálogos e métodos adicionais. Avaliar visualização 3D opcional, inclusive eventual importação STEP para identificação de peças. | Demanda de uso demonstrada e evidência de validação de cada método. |

Ficam fora do MVP de conjuntos o CAD paramétrico 3D completo, a inferência de vínculos por STEP,
contato e atrito não lineares generalizados, plasticidade, colapso progressivo e FEA 3D genérico.
Uma geometria importada fornece representação. Materiais, contatos, cargas e leis de interface
exigem dados e idealizações explícitos. Publique ferramentas com funcionamento comprovado e
mantenha a versão Streamlit disponível durante a migração.

### 10.5.1. Onde o Adendo A está (06/12/2026)

- Contratos: `backend/app/schemas/conjuntos.py` (`Conjunto`, `Instancia`, `Regiao`, `PortaFisica`,
  `Interface`, `Fonte`, `CasoDeCarga`, `ModeloDeAnalise`, `Criterio`, `Parametro`, `Referencia`,
  `PedidoDeSolucao`, `ResultadoDoConjunto` com os sete estados). Formato `gbenger-studio/conjunto/v1`.
- Unidades: `app/modules/conjuntos/unidades.py`, na base do Montador (N, mm, rad), com rigidez de
  mola linear e rotacional. Mesmas potências não bastam (momento ≠ rigidez rotacional).
- Física da P0: `app/modules/conjuntos/fisica.py` (cadeia de referenciais, transporte
  `M_O = M_P + r_OP × F`, resultante de forças e momentos).
- Conferência: `app/modules/conjuntos/validacao.py` e `POST /api/v1/assemblies/validate`; as versões
  dos subfluxos vêm da biblioteca de conjuntos do Montador (versão mais nova só avisa).
- Testes: `backend/tests_studio/test_conjuntos_p0.py`, com a viga biapoiada de referência (reações
  35λ e 25λ kN pela resultante) e invariância sob rotação e translação.
- P2 (CA-002, parcial):
  - equilíbrio no plano (ux, uy, rz) em `app/modules/conjuntos/equilibrio.py`;
    `POST /api/v1/assemblies/solve` e `GET /api/v1/assemblies/examples`
    (`fixtures/exemplos/*.conjunto.json`);
  - uma incógnita por grau transferido em cada interface, no referencial dela (esforço do lado
    b sobre o lado a); três equações por corpo; `lstsq` com posto: posto < incógnitas é
    hiperestático, resíduo é mecanismo ou falta de apoio; os dois saem `indeterminado` com o
    motivo;
  - cada fonte é resolvida com fator 1 e os casos somam (linear): a parte ligada a um parâmetro
    (λ) sai como coeficiente, e o valor só aparece quando o parâmetro tem número;
  - subfluxo que falta na biblioteca vira aviso, não bloqueia: o equilíbrio não usa os modelos,
    só os critérios da P3 usam;
  - documento `assembly` no projeto (`{formato: "gbenger-studio/conjunto/v1", conjunto}`);
    o memorial lista o tipo, ainda sem arquivo próprio;
  - frontend `frontend/src/modules/conjuntos/`: modos Modelo e Resultados, árvore, esquema SVG
    (arrastar só muda `esquema`, que não entra na assinatura, e não pede `/solve`), tabelas
    Componentes, Interfaces, Fontes e casos e Parâmetros, conferência ao lado e o botão
    "Carregar exemplo";
  - testes: `backend/tests_studio/test_conjuntos_p2.py`, `frontend/tests/unit/conjunto.test.ts`
    e `frontend/tests/e2e/conjuntos.spec.ts` (35λ e 25λ kN; F = 80 dá 65λ kN; salvar e
    reabrir; mover sem conta).
- Conjuntos v2, montar desenhando (fechado em 10/12/2026):
  - o conjunto é um pórtico plano de peças: `app/modules/conjuntos/portico.py` (rigidez direta,
    3 GDL por nó, pino libera a rotação, mola como rigidez; mecanismo aponta o modo livre) e
    diagramas N, V, M e flecha por peça; contrato em `schemas/portico.py`, formato
    `gbenger-studio/conjunto/v2`;
  - o documento `assembly` guarda os dois: `portico` (v2, modos Montar e Forças) e `conjunto` (v1,
    modo Avançado, com tabelas, λ e casos combinados). `Esquema.tsx` continua, porque é o desenho
    do modelo v1 no Avançado; a `Prancheta.tsx` desenha só o v2;
  - não há conversor do v1 para o v2: pela regra 8 (seção 1), nada de migração antes da 1.0. Um
    documento antigo abre com o pórtico vazio e as tabelas intactas no Avançado;
  - "Verificar no Montador" leva os esforços da peça (barra, eixo, coluna) ou da ligação (pino,
    chapa) para uma montagem nova (`app/modules/conjuntos/verificacao.py`);
  - testes: `backend/tests_studio/test_portico.py` e `frontend/tests/e2e/conjuntos.spec.ts` (viga
    biapoiada desenhada; viga Gerber com engaste, pino e rolete: R_A = R_C = 5 kN, M_A = 5 kN·m,
    M = 0 no pino; salvar e reabrir).
- P3 (CA-003, 10/12/2026), solução global em `app/modules/conjuntos/trajetoria.py`, chamada no fim
  de `equilibrio.resolver`:
  - cada `Criterio` ganhou `solicitacao` (S): `forca_na_interface` (resultante no plano),
    `momento_na_interface` ou `momento_maximo` (peça reta entre as portas extremas, cortes antes e
    depois de cada carga pontual). `limite` é R. `modelo` (subfluxo) ficou opcional: um critério
    com R dado à mão não precisa dele;
  - as reações são afins na incógnita t, e cada S(t) é convexo; então S ≤ R é um trecho fechado
    (raiz de reta ou de parábola, sem iteração). Interseção dos trechos de todos os critérios e
    casos e do domínio (mínimo do parâmetro, ou 0; máximo, se houver). Objetivo máximo ou mínimo;
    governam os que tocam a solução (pode haver empate); sem trecho, `sem_solucao_admissivel`;
  - a incógnita é a da `Trajetoria` do pedido, ou a única incógnita usada pelas fontes. Sem
    incógnita, verifica U nos valores dados; várias incógnitas sem trajetória ficam para a P5;
  - o resultado traz `capacidade` (valor, trecho, governantes, condições com S, R, U, trecho e
    rastreamento, curvas U(t), ações na solução) e `condicoes_ativas`;
  - tela: subaba Verificações no Avançado (tabela de critérios) e, em Resultados, a solução, a
    tabela de condições com a trilha de S, as curvas (Plotly do Montador) e a comparação com uma
    referência A (guardar, comparar, voltar);
  - testes: `backend/tests_studio/test_conjuntos_p3.py` (os três cenários de trajetória da
    tabela 10.6, empate, casos, domínio, verificação, sem solução), `frontend/tests/unit/conjunto.test.ts`
    e o e2e "P3" em `conjuntos.spec.ts`;
  - falta: R vir do subfluxo do Montador (hoje é dado), fontes distribuídas no momento máximo.
- P4 (CA-004, 10/12/2026), rigidez linear no modelo das tabelas (`_Rigidez` em
  `app/modules/conjuntos/equilibrio.py`):
  - entra sozinha quando há mola (ou com `metodo: "rigidez_linear"`); as peças são corpos rígidos
    (u = ux, uy, rz na origem global), mola linear cede em ux/uy e mola rotacional em rz; as
    demais interfaces são rígidas (aᵀu = 0, a força é o multiplicador). A coluna ``a`` de
    equilíbrio da interface é também a cinemática (trabalhos virtuais): K = Σ k·a·aᵀ;
  - antes do teste de posto, o giro é escalado pelo maior braço e K pela maior rigidez (sem isso,
    a restrição de giro some no ruído e o conjunto parece mecanismo);
  - diagnósticos: ligações rígidas redundantes (pede mola ou o conjunto desenhado) e mecanismo;
    `metodo: "implicito"` é recusado com o motivo;
  - o resultado traz `metodo` e `deslocamentos` (afins em λ, como as reações); a P3 roda por cima;
  - tela: coluna Rigidez na tabela de Interfaces ("200 kN/mm"), deslocamentos nos Resultados e o
    exemplo `fixtures/exemplos/duas_molas.conjunto.json`; o botão de exemplo ganhou o id no
    `data-testid` (`carregar-exemplo-<id>`);
  - testes: `backend/tests_studio/test_conjuntos_p4.py` (as duas molas da tabela 10.6, centro de
    rigidez, compatibilidade com giro, mola rotacional, redundância, mecanismo, critério numa
    mola com λ) e o e2e "P4".
  - na prancheta do Montar, a faixa "o que falta" passou a flutuar sobre o desenho: ela mudava de
    altura e movia a prancheta sob o cursor (e fazia o e2e do pino falhar às vezes).
- Conjunto desenhado, ligações e cargas (10/12/2026, pedidos 6 e 7 do usuário):
  - o ponto sobre uma peça fica exatamente na linha dela (antes `Math.round` tirava a ponta de uma
    peça inclinada da linha e ela não se ligava); a dica ao lado do cursor diz onde vai encaixar
    ("termina no meio de Peça 1: liga a ela") e o anel tracejado marca a ligação em T;
  - `Peca.articulada_i/j`: a ponta gira livre só naquela peça (escora de mão francesa, biela); o
    pino no nó continua soltando todas as peças que terminam ali;
  - `Resistencia` ("resiste a": força resultante e momento) opcional no apoio e no nó; cada caso
    traz `usos` (esforço ÷ capacidade), mostrado em Forças com ✓/✗;
  - cargas com dois cliques: força (ponto e direção, de 15 em 15°, Shift solta), momento (ponto e
    o giro do mouse dá o sentido), distribuída (início e fim na peça; o mesmo ponto duas vezes =
    peça inteira); o valor abre num campo ao lado da carga;
  - casos de carga no Montar: barra com os casos (as cargas novas entram no ativo, as outras ficam
    apagadas), "+ caso", duplo clique renomeia, × tira o caso e as cargas; o caso de cada carga no
    painel dela;
  - modelos prontos (biapoiada, balanço, mão francesa, pórtico) no painel sem seleção;
  - testes: `test_portico.py` (mão francesa à mão, ponta articulada contra pino no nó, usos) e os
    e2e "liga no meio da peça inclinada…" e "começa de um modelo pronto…".
- Modo Avançado mais simples (10/12/2026, pedido 8): passos numerados com o número de linhas de
  cada um e uma frase do que o passo pede; no lugar do texto em código, campos
  (`EditoresDoAvancado.tsx`): portas com nome, x e y; lado da ligação com peça e porta (ou chão);
  "o que passa" com Fx, Fy e Mz (3D: Fz, Mx, My) ou "do tipo"; rigidez com número e unidade;
  fator de cada carga por caso; multiplicador escolhido da lista de parâmetros. Os editores montam
  o mesmo texto que `aplicar*` já lia, então o contrato e as conferências não mudaram.
- Próximo: P5 (mapas multivariáveis, catálogos e métodos adicionais), só com demanda demonstrada
  (critério da tabela 10.5).

### 10.6. Referências de cálculo e aceitação do Adendo

Use a viga biapoiada de 2,0 m das figuras A.6 e A.7. Aplique `F` a 0,5 m de A e `Q` a 1,5 m de A.
As reações de referência são `R_A = 0,75F + 0,25Q` e `R_B = 0,25F + 0,75Q`. Para `F, Q ≥ 0`,
compare o momento máximo entre os pontos de carga com `0,5·max(R_A, R_B)`. As cinco condições
didáticas usam limites de 28 kN·m para a viga, 70 kN para o pino A, 49 kN para a chapa A, 45 kN
para o pino B e 60 kN para a chapa B. São referências de teste com resistências hipotéticas.

| Cenário obrigatório | Resultado de referência |
|---|---|
| Viga com `F = 40λ` e `Q = 20λ` em kN | `R_A = 35λ` e `R_B = 25λ` em kN, com verificação de equilíbrio global. |
| Cinco verificações na trajetória comum | `λ = 1,40`, chapa A governante, `F = 56 kN`, `Q = 28 kN`, total de 84 kN. |
| Chapa A reforçada para 63 kN | `λ = 1,60`, viga governante, total de 96 kN. |
| `Q = 20 kN` fixo e `F` livre | `F ≈ 58,67 kN`, chapa A governante, total de aproximadamente 78,67 kN. |
| Duas molas paralelas com `F = 100 kN`, `k₁ = 200` e `k₂ = 100 kN/mm` | Forças de aproximadamente 66,667 e 33,333 kN e deslocamento comum de 0,3333 mm. |

Teste também invariância de resultantes e momentos sob rotação e translação do referencial,
apoio insuficiente e rigidez singular, incompatibilidade de portas, conversão dimensional,
empates, restrições não monotônicas ou inviáveis, alterações de dimensões/rigidezes, invalidação
por revisão, casos sem carga, sinais invertidos, valores fora do domínio, subfluxos quebrados e
cancelamento. O fluxo completo do MVP deve passar sem visualização 3D. Verifique balanços de
forças e momentos, método, unidades, referencial, hipóteses, tolerâncias, procedência e condições
pendentes. Só aceite uma análise como completa com componentes relevantes modelados, interfaces
definidas e resolução válida. Registre os testes na matriz à medida que as funcionalidades forem
entregues.

## 11. Plataforma modular e migração do restante (11/12/2026)

O plano está em [`documentation/plano_de_modulos.md`](documentation/plano_de_modulos.md). Ele
contém a vistoria do original, a estrutura do site, as regras, as frentes, o roteiro de cada página
e o mapa das 68 páginas. As decisões estão nos ADRs 0006 a 0009. Cada página tem uma linha na
matriz, com os prefixos PJ, BI, CV, ME, EM, EL, AA, FL e TE; a plataforma usa o prefixo PL.

Resumo:
- **Estrutura:** GBEnger Studio → plataforma (sempre liberada) + 9 módulos:
  - `calculo` e `estruturas`, já migrados;
  - `cargas`, `modelo`, `metalica`, `maquinas`, `analises`, `fluidos` e `termica`.
- **Liberação:** vale no servidor (`exigir_modulo`). Começa com tudo liberado.
- **Contas:** uma por pessoa, e cada conta vê os próprios projetos.
- **Núcleo de cálculo unificado:** `backend/core/` (original) mais `backend/app/calculo/` (Studio). Os módulos não fazem conta.
- **Memorial:**
  - separado por componente (`memorial_trecho`) e geral (`project_report`, Word e PDF), os dois com o código do original e a partir do registro técnico v2;
  - em pt-BR por enquanto.
- **3D:** em WebGL (three.js), nunca SVG. O Montador e Estruturas ficam 2D.
- **Idioma:** a tela em pt-BR e inglês.
- **Frentes:**
  - onda 1: N, A1, A2, A3, M, V e L1;
  - onda 2: B, C, D, E, F1, F2, F3, G, H, I, J e L2;
  - todas em paralelo, cada uma na sua pasta.
- **Vistoria:** faltam 117 arquivos do núcleo (51 mil linhas). Cada frente copia o que a página usa.

Mudança feita junto com o plano: `scripts/conferir_matriz.py` aceita os novos prefixos de id.

### 11.1. Frente N — Núcleo de cálculo unificado

- `backend/app/calculo/` concentra a conta de Estruturas, Vigas, Conjuntos, Seções, Montador e
  Análise sobre desenho. As rotas e a orquestração de documentos e memoriais consomem essa camada.
  A antiga fachada de `app/engines` e a trava reentrante foram movidas para o mesmo pacote.
- O subprocesso das buscas, seu cancelamento e os caches de cálculo existentes ficam nessa camada.
  Foram preservadas as chaves e políticas de cache de cada cálculo.
- `capacidade.id`, versão, método, normas aplicáveis, campos com tipo e unidade e módulos usuários
  estão em `app/calculo/capacidades.py`. Uma lista de normas vazia indica que a capacidade em si
  não fixa uma norma. As unidades de campos compostos seguem os contratos de suas ferramentas.
- `app/calculo/registros.py` usa `core.technical_records.criar_registro_tecnico` para gerar o
  envelope v2, incluindo o método e a versão da capacidade e o `hash_calculo` do original.
  A emissão pelo fluxo das ferramentas, a persistência e os novos memoriais entram na frente M.
- **PL-004 parcial.** `backend/tests_studio/test_nucleo_unificado.py` verifica a fronteira de
  imports em `app/` e o contrato v2 do registro. O OpenAPI regenerado é idêntico ao anterior.
- No E2E de arrastar um bloco, o rastreamento mostrou duas assinaturas durante o salvamento
  inicial do modelo. O JSON do navegador devolve valores como `500000.0` em forma inteira
  (`500000`), e isso muda o hash. O teste agora espera a indicação de assinatura salva no motor
  antes de começar a contar chamadas do arraste. A assinatura continua a ser calculada pelo
  código original.
- Na primeira rodada E2E, atualizar o vínculo com uma seção terminou com "Erro ao gravar".
  O teste passou em 12 execuções focadas com rastreamento de falhas e na rodada completa de
  diagnóstico. A falha inicial ficou sem resposta HTTP registrada e a causa segue em aberto.
- Verificações finais: Ruff e mypy, 6.264 testes Python aprovados e 4 pulados, typecheck,
  247 unitários e 42 E2E no frontend com quatro workers, matriz válida e manifesto do núcleo
  conferido.

### 11.2. Frente A1 — Catálogo e navegação

- `GET /api/v1/platform/modules` entrega a plataforma e os nove módulos, com títulos em
  pt-BR e inglês, ícone, ordem, situação, prefixo público, ferramentas e dados de projeto
  consumidos. O catálogo inclui as 68 páginas do menu original e as entradas próprias do Studio.
- O catálogo leva as seções e os apelidos de `core/navegacao.py` pelo adaptador
  `app/calculo/metadados_de_navegacao.py`. As ferramentas planejadas são consultáveis no catálogo
  e na busca. Desenhar seção fica em Bibliotecas e Variáveis do projeto fica em Projetos.
- Para incluir um módulo, declare `MANIFESTO` em `app/modules/<id>/modulo.py` e, quando houver
  rotas, exporte `router` de `api.py` com os caminhos relativos a `/api/v1`. O servidor descobre
  os pacotes com `pkgutil`. Os prefixos legados de Cálculo, Estruturas e Plataforma continuam
  servidos pelos respectivos pacotes. Os 66 caminhos anteriores mantiveram o mesmo contrato.
- As ferramentas com tela exportam `telas` em `frontend/src/modules/<id>/modulo.tsx`.
  O registro encontra as telas por `import.meta.glob`, e a estação usa o catálogo da API para
  compor o trilho, o explorador por seção e a busca Ctrl+K. Os tipos de documento existentes
  preservam suas vistas, inclusive `beam` em Estruturas.
- **PL-001 migrado.** O teste de catálogo compara as páginas e os apelidos com o menu original
  e registra um pacote temporário com manifesto e rota. O E2E verifica grupos, ferramentas
  planejadas, busca por apelido e navegação para Estruturas e Desenhar seção.
- O diálogo trata Escape diretamente: no Chromium a tecla primeiro limpava o campo de busca
  e deixava o diálogo aberto. A verificação do teclado passou no teste isolado e na suíte.
- Verificações finais: Ruff e mypy, 6.266 testes Python aprovados e 4 pulados, typecheck,
  247 unitários e 43 E2E no frontend com quatro workers, matriz válida e manifesto do núcleo
  conferido.

### 11.3. Frente A2 — Liberação de módulos

- O registro dos roteadores aplica `exigir_modulo(id)` a todas as rotas de cada pacote.
  Montador, buscas e Análise sobre desenho são de `calculo`. Conjuntos e vigas são de
  `estruturas`. Seções pertencem à plataforma, sempre liberada.
- A política inicial `todos` permite todos os módulos. Com
  `GBENGER_POLITICA_DE_MODULOS=por_conta`, o servidor aceita apenas os ids autorizados
  por `liberacoes_da_conta`. Esse provedor fica vazio até ser ligado às sessões e às
  liberações persistentes na frente A3. O catálogo devolve `liberado` e `motivo_bloqueio`
  da mesma decisão que produz o 403.
- O trilho mostra cadeado. Explorador e busca indicam o bloqueio. Os atalhos para um
  destino bloqueado ficam desligados com o motivo. Abrir um documento bloqueado conserva a
  aba e exibe o nome e o motivo no lugar do editor. Projetos, documentos, revisões e backup
  continuam consultáveis.
- Gerar um ZIP novo do memorial consolidado reexecuta os cálculos. A emissão exige que
  os módulos dos documentos do projeto estejam liberados. Os documentos continuam listados
  em Documentação e os memoriais já baixados continuam disponíveis como arquivos.
- **PL-002 parcial.** A API e a tela aplicam a política, com testes de bloqueio das rotas,
  liberação seletiva, preservação dos dados e atalho desativado. O cadastro das liberações
  por conta entra com as contas na frente A3.
- Verificações finais: Ruff e mypy, 6.269 testes Python aprovados e 4 pulados, typecheck,
  247 unitários e 44 E2E no frontend com quatro workers, matriz válida e manifesto do núcleo
  conferido. O OpenAPI manteve os 67 caminhos e documentou o 403 em 41 operações.

### 11.4. Frente M — Registros e memoriais

- A tabela `registros` guarda snapshots técnicos v2 por projeto, documento, versão, capacidade
  e componente. Usa a criação de tabelas da versão de desenvolvimento. O botão **Registrar no
  projeto** avalia a versão salva. Um novo pedido para a mesma versão devolve os registros já
  gravados. Montador, Desenhar seção e Estruturas têm o comando.
- O Montador e a Seção usam os dados de registro do original. Estruturas guarda os esforços por
  peça no pórtico ou as reações por componente no modelo de tabelas, além do resultado global
  desse modelo. A viga antiga também pode registrar. As entradas, resultados, método, versão do
  documento, procedência do motor e `hash_calculo` acompanham o registro.
- A situação `atual` ou `superado` é derivada da versão, da existência do documento e dos vínculos
  com seção e variáveis. O memorial geral usa os registros atuais e traz o motivo da omissão
  dos cálculos e figuras que precisam ser atualizados. O Word separado pode ser emitido para
  o histórico, com o motivo e sem a figura do registro superado.
- Montador, Estruturas e Desenhar seção emitem o memorial separado em Word a partir da versão
  registrada. Estruturas permite escolher a peça quando há mais de um componente. Documentação
  reúne esses mesmos trechos e o memorial geral em Word e PDF, em pt-BR, incluindo o perfil para
  incorporar em outro documento. As rotas usam `memorial_trecho`, `memorial_do_projeto.juntar` e
  os geradores de `project_report`, com provedores de esquemas de Estruturas e avisos em
  `report_plugins`. O esquema usa o modelo do pórtico da versão registrada. As prévias de
  memorial das ferramentas e o ZIP legado continuam disponíveis.
- A seleção de seção e de cota no Montador agora aguarda os documentos de origem. Com a consulta
  atrasada, o catálogo oferecia a opção antes da revisão do documento e a escolha perdia o vínculo.
  O E2E segura a consulta para cobrir a corrida e aguarda o resultado de limpar a prancheta antes
  de inserir o bloco.
- O pacote `projeto/v1` leva os registros. Ao restaurar, os ids de documentos e registros são
  atualizados e o hash v2 é atualizado para os novos vínculos. Pacotes anteriores podem ser abertos.
- `memorial_do_projeto.py` e `project_records.py` foram acrescentados literalmente do commit
  `7d2e5b2` pelo copiador com `--somente-novos`. Essa opção conserva os arquivos que já estavam
  no manifesto, incluindo os que têm correção autorizada.
- **PL-005 migrado.** Os testes cobrem o registro nas três ferramentas, o histórico e a emissão.
  **PJ-007 parcial.** O memorial geral já usa a composição do original. As demais fontes de
  dados do projeto e os outros módulos entram nas suas frentes.
- A rodada inicial de E2E na árvore isolada reaproveitava o `node_modules` por junção.
  O Vite bloqueou as fontes do KaTeX fora da árvore e uma página recarregou durante um
  teste. A instalação local eliminou os bloqueios de fontes. A origem exata da recarga
  ainda não foi confirmada. A rodada com cache frio e as suítes com dependências locais
  concluíram o cenário das três ferramentas.
- Verificações finais passaram em Ruff, mypy, typecheck, matriz e manifesto, com 6.271 testes
  Python aprovados e 4 pulados, 247 unitários de frontend e 45 E2E com quatro workers.
  OpenAPI e tipos foram regerados com quatro rotas novas e uma adição ao pacote de projeto.

### 11.5. Frente V — Cena 3D em WebGL

- O Núcleo entrega o JSON nativo de `core/cena_3d` em `/api/v1/modelo/scenes`. A resposta inclui
  os contornos e as bases da seção calculados pelo Núcleo para varrer o perfil sem refazer suas
  regras na tela. O exemplo e a emissão Word usam as rotas do módulo Modelo estrutural.
- **Modelo estrutural → Modelo em 3D** abre uma cena de exemplo ou um arquivo JSON no formato do
  Núcleo. O componente comum da plataforma usa three.js com WebGL 2, órbita, zoom, vistas
  predefinidas e seleção de barras e painéis. O canvas desenha apoios, cargas, reações e
  perfis varridos. Os rótulos são texto HTML projetado na tela. Montador e Estruturas mantêm o 2D.
- Os perfis iguais são instanciados na GPU. A tela exibe o maior cenário do teste original,
  de 2.500 colunas, com 110.000 triângulos e duas chamadas de desenho. O teste automatizado
  mede do envio do JSON ao primeiro quadro e verifica a geometria exibida.
- A cena é independente do renderizador. O adaptador aceita WebGPU por opção do componente e
  volta ao WebGL quando a inicialização de WebGPU falha. O Studio abre em WebGL 2.
- O Word recebe um PNG de `core/cena_3d_png` gerado da mesma cena e da orientação da câmera. O
  teste compara o PNG dentro do Word com a saída do Núcleo. Os renderizadores do Núcleo mantêm
  o limite de faces na projeção PNG para os memoriais.
- **PL-006 migrado.** **ME-008 parcial.** A visualização está disponível, e os fluxos de
  importação e vínculo do modelo estrutural no projeto entram na frente E.
- Na suíte com quatro workers, o Chromium com WebGL por software chegou ao primeiro quadro
  das 2.500 colunas em 920 ms. A verificação de navegador foi em WebGL.
- Passaram Ruff, mypy, typecheck, build, matriz e manifesto do núcleo, com 6.273 testes Python
  aprovados e 4 pulados, 247 unitários de frontend e 47 E2E. O OpenAPI e os tipos gerados
  incluem as três rotas novas da cena.

### 11.6. Frente L1 — Idioma da plataforma

- A plataforma usa i18next com catálogos em pt-BR e inglês. Configurações → Idioma permite escolher
  explicitamente ou seguir o navegador. A primeira preferência de navegador com tradução é usada.
  O padrão para idiomas sem catálogo é pt-BR. O seletor atualiza a interface e o atributo `lang` sem
  recarregar. A preferência fica no navegador até a introdução das contas na frente A3.
- Menus, navegação, busca, explorador, Projetos, Bibliotecas, Documentação, Configurações e os
  controles comuns de registro e 3D usam os catálogos. Os títulos de módulos e ferramentas vêm
  dos manifestos. A busca aceita os dois títulos e os apelidos originais em qualquer idioma.
- As falhas HTTP da API incluem `codigo`, `mensagem` em pt-BR e `parametros` de interpolação. O campo
  `detail` conserva o formato anterior. A tela usa o código para traduzir mensagens conhecidas e
  exibe os diagnósticos livres do núcleo em português. Word e PDF usam os geradores em pt-BR.
- **PL-007 parcial.** Os dois catálogos atendem à plataforma e, na L2, aos controles principais de
  Variáveis, Desenhar seção, Estruturas, Análise sobre desenho e Montador. Pranchetas, painéis
  especializados e textos do motor ainda têm trechos em português.
- Verificações finais passaram em Ruff, mypy, typecheck, build, matriz e manifesto do núcleo, com
  6.275 testes Python aprovados e 4 pulados, 247 unitários de frontend e 50 E2E com quatro
  workers. OpenAPI e tipos foram regerados para as respostas de erro. Os 74 caminhos e
  seus contratos de sucesso foram preservados.

### 11.7. Frente A3 — Contas e projetos por dono

- O Studio online usa contas individuais. As senhas são gravadas com `hashlib.scrypt` e sal
  individual. O servidor guarda o hash do token, com expiração de 12 horas. O navegador
  recebe cookie `HttpOnly`, `Secure` e `SameSite=Strict`. Sair revoga a sessão no servidor.
- O atalho `GBEnger Studio.bat` abre a conta de administrador local via loopback. O acesso
  online usa o formulário de login e preserva a verificação de origem das gravações.
- O administrador vê todos os projetos. Cada usuário vê os seus, incluindo os documentos,
  registros, memoriais e backups a que tem acesso. A cópia de projeto usa a conta que
  importa como dona. Buscas em andamento pertencem à conta que as iniciou.
- A Administração lista e cria contas e guarda as marcações de módulos por conta. A
  política começa em Todos e pode passar para Por conta pela tela. O idioma escolhido
  online fica na conta. A conta local única usa a preferência do navegador.
- SQLite da instalação segue a regra 8. A estrutura anterior fica guardada em
  `descartados/` e os arquivos `projeto/v1` permitem restaurar na conta de administrador.
  O [roteiro da VPS](documentation/restaurar_projetos_vps.md) cobre a exportação, a criação
  da primeira conta com `scripts/criar_conta.py` e a importação. O push é separado do deploy.
- **PL-002 e PL-003 migrados.** O administrador alterna a política e grava as liberações
  na plataforma. O servidor reúne autenticação, autorização de projeto e bloqueio de módulo.
- Ruff, mypy, typecheck, build, matriz e manifesto do núcleo passaram. O backend aprovou
  6.278 testes e pulou 4. O frontend aprovou 247 unitários e 52 E2E com quatro workers.
  OpenAPI e tipos foram regerados para as rotas de conta, propriedade e mensagens.
- O build foi servido localmente atrás de um proxy HTTPS de teste. O ensaio confirmou
  cookie, saída, troca de conta, idioma por conta e acesso à Administração.

### 11.8. Frente B — Projeto e documentos

- A Visão geral reúne prioridades, agenda, notificações, trabalho recente e favoritos por conta
  neste navegador. A carteira guarda planejamento, tarefas, responsáveis, escopo, critérios
  e checklist. As revisões controladas preservam o cadastro e a base técnica da data.
- O painel usa as regras de integridade e validação do original. A validação mostra casos de
  aceite, permite converter achados em checklist e usa o fluxo original de situações do projeto.
  O roteiro indica o próximo passo e sugere verificações a partir dos dados gravados.
- A base técnica é um documento único por projeto. Usa os padrões Anglo e o motor do original
  para pressão do vento, deslocamento e vibração. A tela usa a cena da frente V. O Word da base
  usa o PNG das mesmas primitivas. A emissão da verificação registra altura, pisos, critério e
  fontes efetivamente utilizados.
- Vínculos dinâmicos acompanham revisões. Vínculos fixados mantêm o valor da fonte na revisão
  escolhida. Uma cópia guarda só a grandeza. Cada execução ordena as dependências, rejeita
  ciclos e grava as revisões das fontes. Se uma delas muda, o painel marca o resultado e os
  memoriais distinguem os registros atuais dos superados. A primeira capacidade desse fluxo
  é o limite de deslocamento da base. As ferramentas das frentes seguintes passam a consumir
  os dados conforme suas próprias entregas.
- Capítulos externos usam os modelos do original, guardam grandezas e fonte e podem ser
  duplicados como rascunho. Ao registrar um capítulo informado, ele fica disponível em
  Documentação e entra no memorial geral do projeto.
- Dados e vínculos usam documentos versionados e viajam com o pacote projeto/v1. O banco
  mantém a estrutura anterior. PJ-001 a PJ-006 e PJ-008 têm evidências na matriz.
- O oráculo vem de `migration/gerar_referencias.py --projeto-documentos`, no commit
  original 7d2e5b2. Os motores e os modelos de checklist novos vieram pelo manifesto.
- O backend aprovou 6.281 testes e pulou 4. Ruff e mypy passaram. A prova local adicional
  confirmou 53 de 53 casos de aceite, os três modos de vínculo e o PNG no Word da base.
  A matriz conferiu e o manifesto reconheceu 231 arquivos idênticos e 5 correções autorizadas.
- O frontend passou no typecheck, no build de produção, em 247 unitários e em 54 E2E com
  quatro workers. Os testes de navegador cobrem a atualização da base, a reexecução do
  documento, o registro da revisão e o memorial do cálculo externo. O ajuste que retirou a
  segunda ação de abertura dos projetos da Visão geral preservou os fluxos de liberação e backup.
- OpenAPI e os tipos foram regerados para os contratos da frente.

### 11.9. Frente C — Bibliotecas

- Perfis e materiais consultam o catálogo do Núcleo, inclusive as tabelas Gerdau, com
  filtros, procedência, CSV, desenho do perfil e manutenção por administradores.
  Perfis cadastrados a partir de um esboço continuam editáveis em Desenhar seção.
- O projeto tem um documento único de materiais com propriedades, condição de fornecimento,
  fonte, evidência, lote e vínculos com componentes. A avaliação de rastreabilidade usa
  `materials_registry`. A comparação reúne referências do catálogo e materiais gravados.
- Normas técnicas oferece fichas de referência e inclusão na matriz do projeto. A biblioteca
  recebe PDFs da conta pelo limite de envio da estação. A extração e busca usam
  `standards_library` e levam ao número da página. PDFs com pouca cobertura indicam a
  necessidade de OCR. Arquivos e índice ficam na pasta de dados da conta.
- O guia traz 48 capítulos do original, com tabelas e resultados gerados dos motores de
  origem por `migration/gerar_guia_original.py`. A imagem 2D vem do original e o exemplo
  de deslocamento usa a cena WebGL da plataforma.
- O assistente recomenda a sequência pelo núcleo, converte dados de entrada e grava a
  identificação, o roteiro e o checklist. Quando o módulo recomendado está planejado,
  abre o painel do novo projeto com o roteiro gravado para uso posterior. O conversor
  usa o mesmo motor e mostra as equivalências na grandeza selecionada.
- Configurações edita as preferências por conta neste navegador. O nome filtra a agenda.
  O backup portátil agrega os pacotes projeto/v1 visíveis à conta e a restauração preserva
  projetos existentes. A cópia física do SQLite fica disponível no modo local.
- BI-001 a BI-007 e PJ-009 têm evidências na matriz. As referências de cálculo e consulta
  são gravadas com `migration/gerar_referencias.py --bibliotecas` a partir do commit
  original 7d2e5b2. A estrutura de banco permanece a mesma.
- Os PDFs importados pertencem à biblioteca pessoal da conta. Os pacotes de projeto
  incluem a referência normativa vinculada e os dados do projeto.
- A referência de rastreabilidade exclui a data de execução do oráculo. O teste verifica
  a data da resposta em separado. No Montador, o E2E aguarda as posições do layout e o
  ajuste da câmera antes de selecionar os blocos com Ctrl.
- Ruff e mypy passaram. O backend aprovou 6.287 testes e pulou 4. O frontend passou no
  typecheck, no build e em 247 testes unitários e 57 E2E com quatro workers.
- OpenAPI e os tipos foram regerados. A matriz conferiu e o manifesto reconheceu 261
  arquivos idênticos ao original e 5 correções autorizadas.

### 11.10. Frente D — Cargas e vento

- **Cargas do esqueleto** distribui peso de piso, sobrecarga, guarda-corpos, escadas, equipamentos
  e cargas lineares pela grade de eixos. Também importa a geometria do SolidWorks e distribui
  pelas chapas e suas vigas de apoio. Confere as resultantes, identifica guarda-corpos nas bordas,
  permite corrigir os trechos, exporta CSV e envia as ações ao plano.
- **Vento em estruturas abertas** calcula por grade regular ou barra a barra, com dados manuais ou
  geometria importada. A grade mostra forças por nível, pórtico e nó, além de cargas distribuídas
  e aplicação simplificada. O cálculo por barras registra as resultantes e os coeficientes por direção
  e oferece a aplicação por nível quando a geometria permite.
- **Vento em edificações** usa o motor NBR 6123:2023 do original para pressões por zona, vedações,
  efeitos globais e pórtico transversal. A seleção de caso traz esforços, reações, deslocamentos
  e diagramas N, V e M. As ferramentas com cena usam o visualizador WebGL. As plantas e os diagramas
  de tela saem em SVG, com dados dos mesmos motores.
- **Plano de cargas** é um documento único por projeto. Edita ações, peso próprio e cargas
  características, gera combinações normativas, confere a cobertura Anglo e exporta CSV e XLSX.
  A integração SolidWorks gera o CSV do gerenciador de casos e confere as correspondências
  ao preencher um CSV salvo pelo programa. **Casos e combinações** guarda em outro documento único
  os vetores, os fatores, os casos ativos e o envelope por componente.
- Cada ferramenta mantém um documento de trabalho com versões quando há projeto aberto.
  A base técnica pode fornecer vento e sobrecarga. O plano guarda a revisão da fonte de cada ação
  recebida. Uma mudança na fonte sinaliza atualização pendente e impede registrar o plano até
  recalcular ou reenviar a ação. Os vínculos viajam no pacote projeto/v1. O banco usa a mesma estrutura.
- Os registros técnicos v2 entram no memorial geral e permitem emitir o Word separado.
  O oráculo de CV-001 a CV-005 é gerado com `migration/gerar_referencias.py --cargas-e-vento`
  no commit 7d2e5b2 do original.
- Ruff e mypy passaram. O backend aprovou 6.293 testes e pulou 4. O frontend passou no
  typecheck, no build, em 247 testes unitários e em 60 E2E com quatro workers.
- OpenAPI e os tipos foram regerados. A matriz conferiu e o manifesto reconheceu 266
  arquivos idênticos ao original e 5 correções autorizadas.

### 11.11. Integração para publicação na VPS

- A base das frentes até D (68fee27) recebeu os nove commits publicados em
  `codex/frente-m` até 9eec763. A combinação mantém a navegação traduzida, os atalhos
  de painel, o desenho paramétrico e as novas peças da Análise sobre desenho.
- A mola helicoidal de compressão aparece em Verificações. As regras redondas das
  peças de eixo continuam nos blocos a que se aplicam. O servidor de desenvolvimento
  prepara a dependência do Word na partida para preservar as telas abertas.
- O ativador protege os dados e, em um SQLite anterior às contas, exporta e valida os
  projetos enquanto o serviço está parado. A volta à versão anterior só substitui os
  dados se a troca da aplicação já tiver ocorrido, depois de validar o backup.
- A VPS tinha dois projetos e 12 documentos antes da troca para contas individuais.
  O ensaio de importação validou esses arquivos na versão integrada.
- A integração passou em Ruff, mypy, 6.371 testes de backend (4 pulados), typecheck,
  build, 306 testes unitários do frontend e 72 E2E. A matriz e o manifesto conferiram.

### 11.12. Comprimento da senha na criação de contas

- O mínimo autorizado para novas contas é de 10 caracteres e o máximo é de 256.
  A API e o script de criação compartilham a validação. O formulário usa o mesmo
  intervalo nos dois idiomas. O teste verifica a recusa com 9 caracteres e o login
  com uma conta criada com 10.
- O script de contas oferece `--trocar-senha` para uma conta existente. A troca verifica a
  senha atual, mantém a conta e encerra as sessões anteriores no mesmo commit.
- Ruff, mypy, 6.373 testes de backend (4 pulados), typecheck, 306 testes unitários e
  72 E2E passaram. A matriz e a integridade do Núcleo conferiram.

### 11.13. Frente E — Modelo estrutural

- As nove páginas ME-001 a ME-009 estão disponíveis. O documento único Modelo estrutural
  guarda as importações, a origem ativa e os ajustes do projeto. A troca de origem conserva as
  remessas do SolidWorks e do Robot. As rotas aplicam a liberação do módulo e o acesso ao projeto.
- **Enviar do Robot** reconhece as tabelas enviadas em arquivos, mostra a conferência e permite
  escolher fontes alternativas e unidades. A revisão e as configurações das barras acompanham a
  remessa. **Esforços do modelo** lê também os CSV de forças, reações, fixações, apoios,
  esqueleto, malha e gerenciador do SolidWorks. A página consulta casos, diagnóstico, envoltória,
  verificações, deslocamentos de serviço do Robot e o quadro de fundações e emendas do SolidWorks.
- **Reações nas bases** mostra locação, ação e reação por caso, eixos da fundação ou do modelo
  e a planilha para o engenheiro civil. **Pilares do modelo** verifica as barras do SolidWorks,
  com hipótese de base e travamentos, desenho e CSV.
- **Nomes das barras** usa a classificação e o gerador do original, com ajustes de papel, nome
  e perfil, planta por nível, macro e relatório de renomeação. **Sensores do modelo** importa e
  ajusta o quadro, apresenta a conferência e os extremos por caso e combinação. **Lista de
  material** lê e edita os itens da lista de corte, agrupa massas por perfil e espessura, compara
  com o peso do modelo e exporta CSV e XLSX.
- **Modelo em 3D** usa a geometria da origem ativa com o visualizador WebGL da frente V. A vista
  inclui perfis, apoio, cargas e reações conforme os dados importados. No SolidWorks, as cores
  podem representar tipo, perfil, vento, força normal ou aproveitamento. O exemplo e a abertura
  de uma cena JSON continuam disponíveis.
- O modelo lê o plano de cargas da frente D e os critérios de vento da base técnica. A origem
  pode copiar a geometria de um documento de cargas. A passagem aos próximos módulos está em
  documentos_projeto.mapa(projeto, incluir_modelo=True), com as chaves esperadas pelos motores
  originais. As consultas salvas guardam os ids e as versões das fontes e ficam superadas
  quando o modelo, a base ou as cargas mudam. Podem emitir Word separado e participar do
  memorial geral. O pacote projeto/v1 restaura tanto o modelo quanto os vínculos.
- Gere as referências com migration/gerar_referencias.py --modelo-estrutural no original
  fixado. O pórtico analítico do teste01 cobre esforços, apoios, pilares e nomes. As tabelas
  do Robot, os sensores e a lista de corte cobrem as demais importações. A comparação de
  grandezas usa tolerância absoluta de 10⁻⁵ na unidade da coluna para absorver o arredondamento
  do JSON do original. O E2E importa um esqueleto, confere a planta, abre a cena do projeto e
  baixa o Word registrado.
- Passaram Ruff, mypy, typecheck, build, matriz e manifesto. O backend aprovou 6.376 testes
  e pulou 4. O frontend aprovou 306 testes unitários e 73 E2E com quatro workers. OpenAPI e
  tipos foram regerados. O manifesto reconheceu 277 arquivos idênticos e 5 correções
  autorizadas.

### 11.14. Frente F2 — Ligações e bases

- Disponibilizei EM-013 a EM-019 em Estrutura metálica. Ligações estruturais reúne nove
  arranjos do original. Projeto de parafusos oferece a junta mecânica e a ligação
  estrutural, incluindo fadiga axial opcional, forças por parafuso e escolha da menor bitola
  que atende ao caso estrutural.
- Emenda de pilar verifica mesas, alma e disposições construtivas. Ligação rígida oferece
  as chapas 4E e 4ES. Nós de treliça tubular verifica nós T/Y, X e K/N de seções circulares
  ou retangulares. As três páginas apresentam os desenhos 2D do Núcleo e uma cena WebGL
  esquemática dos perfis da conexão.
- Ligação de contraventamento tem verificação e dimensionamento da chapa de nó com forças
  de interface, parafusos, soldas e desenho em escala. Placas de base inclui as combinações
  de cálculo, verificações de ancoragem, figuras e a comparação com placa deformável.
- Placas de base pode trazer cada pé e seus esforços da frente E, inclusive os do Robot
  com eixo forte confirmado. Emenda de pilar traz os perfis e esforços das emendas
  reconhecidas no SolidWorks. Um documento vinculado guarda os ids e as versões das fontes.
  A troca de uma fonte marca os registros como superados.
- Cada ferramenta aceita mais de um documento por projeto. A revisão gravada emite Word
  separado, entra no memorial geral e viaja no pacote projeto/v1. A prévia emite Word e CSV.
- O oráculo é gerado com migration/gerar_referencias.py --ligacoes-metalicas a partir de
  7d2e5b2. A suíte compara as verificações e o teste de navegador calcula chapa de cabeça,
  grava a verificação e baixa o Word registrado.
- Passaram Ruff, mypy, typecheck, build, 306 unitários, 74 E2E, matriz e manifesto. A
  rodada geral de backend aprovou 6.395 testes, pulou 4 e apontou um erro na preparação
  do teste de repasse do Robot. O teste passou a informar o perfil e o eixo forte no
  modelo antes do repasse. A rodada específica da F2 passou com 20 testes.

### 11.15. Frente F3 — Fadiga e incêndio

- **Fadiga da estrutura** aceita ciclos da vida útil calculados pela frequência ou
  informados diretamente. A lista editável verifica os detalhes da Tabela H.1 com suas
  dimensões e tensões. A tela mostra as verificações e as curvas S–N do original.
- **Estrutura em incêndio** calcula pilares, tirantes e vigas com o perfil de catálogo
  ou soldado. Aceita TRRF, exposição, propriedades da proteção, temperatura informada
  ou calculada e esforços característicos nas unidades do elemento. A seleção da
  proteção carrega as propriedades iniciais do catálogo. A tela apresenta as curvas
  e os fatores de redução do original.
- As duas ferramentas reutilizam os documentos e registros da F2, com CSV,
  Word separado e participação no memorial geral. Os gráficos da tela e do Word
  usam as mesmas imagens do Núcleo. As tensões de fadiga e os esforços característicos
  de incêndio são informados na tela.
- O oráculo gerado com migration/gerar_referencias.py --fadiga-incendio cobre contagem
  de ciclos, pilar protegido, viga sem proteção e tirante com temperatura informada.
  O teste compara as grandezas e verifica a presença dos PNGs exibidos no Word.
- A validação conjunta de F2 e F3 aprovou 6.402 testes no backend, com 4 pulados.
  O frontend aprovou 306 unitários, 75 E2E e o build. Ruff, mypy, typecheck, matriz
  e manifesto passaram. Os contratos OpenAPI e os tipos gerados estão atualizados.

### 11.16. Frente G — Elementos de máquinas

- **Cálculo de peças** usa uma tela genérica para os 69 casos do catálogo original. Busca
  por nome e apelidos, navega por área e grupo e destaca os mais usados. Campos condicionais
  e tabelas seguem os metadados dos casos. Os croquis originais mostram cotas editáveis no
  desenho e na lista. O estudo da medida usa o motor original para sugerir valores na faixa.
- Resultados exibem verificações, tensões, tabelas, gráficos e figuras. Repasses entre casos
  carregam as entradas de destino. Equilíbrio de peça abre em Vigas e eixos. O catálogo de
  materiais preenche as resistências nos casos que as usam.
- **Ajustes e tolerâncias** calcula zonas, afastamentos e folgas de furo e eixo, avalia aperto
  e montagem, compara os ajustes ISO recomendados e calcula cadeias por pior caso e por
  estatística, com contribuição e probabilidade fora dos limites.
- As duas ferramentas gravam documentos versionados, geram registros técnicos e participam
  do memorial geral. Também emitem CSV e Word. Os motores de ajuste e cadeia foram copiados
  do commit `7d2e5b2` sem alterações. A frente atualiza EL-001 e EL-002.
- O oráculo de `migration/gerar_referencias.py --maquinas` cobre os 69 casos e duas entradas
  alteradas, além de limites de ajuste, aperto, escolha e cadeia. Os testes de navegador
  cobrem o croqui, o memorial registrado, as zonas e a exportação da cadeia.
- O frontend passou em typecheck, build e 306 testes unitários. A rodada de navegador
  aprovou 76 cenários. O cenário restante passou no reteste após usar o seletor da
  própria indicação de variável na ficha da Análise sobre desenho.
- A rodada final do backend aprovou 6.597 testes, com 4 pulados. Ruff, mypy,
  matriz e verificação de integridade do Núcleo passaram.

### 11.17. Frente H — Análises avançadas

- **Análise estática** calcula o estado plano, tensões principais, von Mises e margens ao
  escoamento e à ruptura. Usa valores informados, do catálogo ou dos materiais do projeto.
- **Círculo de Mohr** apresenta estados planos e espaciais, rotação de eixos, tensões e direções
  principais, invariantes, tração no plano e os critérios de von Mises, Tresca e Rankine.
  Cálculo de peças repassa estados de tensão para Mohr e Estática. Mohr também repassa o
  estado plano para Estática.
- **Análise de fadiga** usa Norton ou Shigley, fatores de Marin, geometrias de tamanho,
  entalhe manual ou por Neuber, Goodman, Soderberg, escoamento inicial e estimativa tensão–vida.
  A análise da peça abre a ferramenta de fadiga estrutural da F3 quando se quer verificar o
  Anexo H da NBR 8800. São cálculos de aplicações diferentes.
- **Análise de sensibilidade** usa o catálogo original de modelos, variação OAT e simulação
  de Monte Carlo reproduzível, com distribuições por variável e critério de aceitação.
  Registros técnicos compatíveis do projeto podem preencher as entradas. A exploração do
  Montador continua disponível pela mesma capacidade já utilizada na aba Exploração.
- As quatro ferramentas gravam documentos versionados e emitem CSV e Word. Fadiga também
  emite PDF direto. Os relatórios do projeto usam os registros gravados.
- Os cinco motores novos foram copiados sem alterações de `7d2e5b2`. O oráculo
  `migration/gerar_referencias.py --analises` compara tensões, tração no plano, fatores e vida
  de fadiga, OAT e Monte Carlo. A matriz foi atualizada nos itens AA-001 a AA-004.
- A versão final passou em 6.612 testes de backend, com 4 pulados. O frontend passou
  em 306 unitários, 81 cenários de navegador e no reteste dos seis cenários de G e H
  com o build final. Ruff, mypy, typecheck, matriz e manifesto do Núcleo passaram.

### 11.18. Frente F1 — Barras e vigas: Vigas de piso (12/12/2026)

- **Vigas de piso (EM-001)** abre em Estrutura metálica › Barras e vigas. A conta refaz 250 ms
  depois da última mudança, como na página original; cada conta leva de 17 a 49 ms. Os campos,
  os campos escondidos e as mensagens de erro são os da página. Os limites de campo que o motor
  não confere (cargas, comprimento de apoio e base do equipamento) estão em `_fora_dos_campos`.
- Os resultados mostram as cinco métricas, o desenho da viga, as verificações com ajuda por
  coluna, o perfil mais leve da família com o botão Adotar e o CSV. O desenho sai em SVG por
  `components/Desenho2D.tsx`, que porta para React o `svg_da_cena` do original. A página não
  tem 3D: ela só usa `svg_da_cena`, de `cena_3d_svg`, para o esquema 2D da viga, e o plano
  marcava "sim". Vale conferir assim as outras páginas da F1 marcadas com 3D.
- Com projeto aberto, cada viga é um documento `floor_beam` com versões. A tela grava, apaga e
  troca de viga. O explorador abre uma viga específica pela `useDocumentoPedido`, em
  `projeto-consultas.ts`, mesmo com a tela já aberta. O registro técnico v2
  (`metalica.viga_de_piso` 1.0) entra no memorial geral e no Word separado e viaja no pacote
  projeto/v1. A base técnica fornece a sobrecarga e o critério Anglo iniciais.
- A API fica em `/api/v1/steel/floor-beams`. Os erros de entrada voltam como
  `mensagem_da_operacao`, uma mensagem por linha, e aparecem iguais nas duas línguas da tela.
- Para as próximas páginas da F1 ficam prontos `components/Desenho2D.tsx`,
  `modules/metalica/comum.tsx` (campos com ajuda, métricas, situação colorida e a tabela de
  verificações de oito colunas), `app/calculo/metalica/` e `app/schemas/metalica.py`.
- O oráculo sai de `migration/gerar_referencias.py --viga-de-piso` no commit 7d2e5b2, com 10
  casos e as entradas inválidas. Os testes comparam a entrada do motor, o resultado, as
  verificações, o desenho, o perfil mais leve, o CSV e o registro.
- Os motores já estavam no núcleo. O manifesto passou a mapear a página e guarda o sha com LF
  de `backend/normas_pdf/LEIA-ME.md`. O `.gitattributes` marca `backend/normas_pdf/**` como
  `-text`, para o arquivo não mudar de final de linha no checkout do Windows.
- A cópia dos testes do original (`migration/manifesto_testes.json`) é de 02/12/2026, de antes
  de `viga_de_piso` entrar no núcleo. Por isso `tests/test_viga_de_piso.py`,
  `test_vibracao_piso.py`, `test_viga_de_piso_pagina.py` e 4 testes de
  `test_figuras_no_memorial.py` ficaram de fora. Rodar o `copiar_testes.py` de novo traria os do
  motor, mas ele reescreve a pasta `backend/tests` inteira; isso fica para uma frente própria.
- No desenvolvimento, com a pasta no OneDrive, o Vite às vezes carrega duas cópias de um módulo
  (com e sem `?t=` na URL) sem que o arquivo tenha mudado. Uma store do zustand, como a
  `useDocumentoPedido`, se divide em duas, e o explorador deixa de falar com a tela. Reiniciar
  o Vite resolve; o build de produção não tem o problema.
- Ruff e mypy passaram. O backend aprovou 6.428 testes e pulou 4. O frontend passou no
  typecheck, no build, em 306 testes unitários e em 74 E2E com quatro workers. OpenAPI e os
  tipos foram regerados, só com acréscimos. A matriz conferiu e o manifesto reconheceu 266
  arquivos idênticos ao original e 5 correções autorizadas.

### 11.19. Integração de E, F1, F2 e F3 para a VPS

- A integração inclui E, F2, F3 e as duas ferramentas de F1 disponíveis no ponto de integração, Vigas de piso e Flambagem de colunas. A segunda foi integrada a partir de uma cópia dos arquivos de trabalho da outra IA.
- Os módulos usam o catálogo da versão integrada. A API e os tipos foram regerados, e os arquivos do Núcleo foram conferidos pelo manifesto.
- A validação integrada aprovou 6.736 testes de backend, 306 unitários de frontend e 77 E2E. Flambagem de colunas também abriu e executou o cálculo em navegador local.

### 11.20. Publicação de G e H na VPS

- O release `560ad25` preserva Vigas de piso e Flambagem de colunas da F1 e acrescenta
  as frentes G e H. Foram aprovados 6.946 testes de backend, 85 de navegador,
  build, Ruff, mypy, matriz e integridade do Núcleo.
- A ativação concluiu com o serviço saudável e as rotas de projeto protegidas por
  sessão. O banco ativo tinha uma conta e zero projetos, documentos e registros
  antes e depois da atualização. Backup em `/var/backups/gbenger/r1797210891759/dados.tar.gz`.
- Os bytes originais de `backend/normas_pdf/LEIA-ME.md` foram gravados no Git para
  que um novo checkout preserve o SHA do manifesto. O pacote ativado já continha esses bytes.

### 11.21. Frente F1 — Flambagem de colunas (13/12/2026)

- **Flambagem de colunas (EM-002)** abre em Estrutura metálica › Barras e vigas. A API fica em
  `/api/v1/steel/column-buckling` (catálogo, conta, desenhos, comparação das três normas, CSV,
  Word e colunas do projeto, tipo de documento `column_check`). A conta refaz 250 ms depois da
  última mudança. Os 10 tipos de seção, a tabela de travamentos, a barra composta com
  espaçadores, a flexocompressão, a mão-francesa e o critério Anglo seguem `column_ui.py`.
- O motor `coluna_word` entrou no núcleo pelo `copiar_nucleo.py`. O copiador também reescreve os
  arquivos com correção autorizada (6 desde 15/12/2026); depois de rodá-lo é preciso devolvê-los com
  `git checkout -- backend/core/{analise_desenho,memorial_estrutura,montador,montador_casos,montador_registro,montador_sensibilidade}.py`.
- `app/modules/metalica/api.py` passou a só juntar as rotas; Vigas de piso foi para
  `vigas_de_piso_api.py` e a coluna está em `colunas_api.py`.
- A curva e os desenhos são os PNG do núcleo (matplotlib), no tamanho em que a página mostra.
  O comparador de cenários (até 4) e os painéis abertos ficam só na sessão do navegador, como no
  `st.session_state` do original.
- Não migrados: o botão "Verificar a barra de travamento", que abre a contenção lateral
  (EM-010, motor `contencao_lateral` ainda fora do núcleo), e o capítulo do guia já escolhido;
  o atalho abre o guia geral.
- `modules/metalica/comum.tsx`: o campo numérico só fica vermelho fora da faixa (o passo das
  setas não conta mais), as dicas aceitam negrito e quebras de linha, e entraram `Marcador` e
  `CampoTexto`. Vale também para Vigas de piso.
- Ruff e mypy passaram; o backend aprovou 6.707 testes e pulou 4; o frontend passou no typecheck, no build, em 306 unitários e em 76 E2E.
- O oráculo sai de `migration/gerar_referencias.py --flambagem-colunas` (53 casos e 4 erros);
  `tests_studio/metalica/test_flambagem_colunas.py` tem 277 testes.

### 11.22. Frentes I e J — Montador de fluidos, térmico e de processos (13/12/2026)

- **FL-001, TE-001 e TE-002** abrem o Montador do Studio com a parte `fluidos`, `termico` ou
  `processos` (`PARTE_FLUIDOS`, `PARTE_TERMICA`, `PARTE_PROCESSOS` do núcleo). O servidor já
  tratava a parte em todas as rotas; `app/calculo/formulas/montador.py` só passou a servi-las.
- A parte fica no conteúdo do documento `formula` (`parte`), como o formato já previa. A store
  `stores/formulas.ts` guarda a parte de cada documento e a manda em toda chamada (conta,
  biblioteca, buscas, exploração, comparação, importar, exportar, Word e Excel). A biblioteca
  da prancheta é a da parte do documento ativo (`useCatalogoDaParte`); `chaveDoCatalogo`
  virou o prefixo `["catalogo"]`, e invalidá-lo refaz a biblioteca de todas as partes.
- A ferramenta de cada parte (`modules/fluidos` e `modules/termica`) abre a
  `PortaDoMontador.tsx`: as montagens da parte no projeto, o botão de montagem nova (abre no
  primeiro modelo, como a página) e a lista dos modelos prontos.
- O gerador de referências ganhou `--parte`; as 31 referências estão em
  `fixtures/referencias/montador_{fluidos,termico,processos}` e
  `test_regressao_montador.py` compara cada modelo com a página original, como nos sólidos.

### 11.23. Frente I — Rede de tubos (FL-002, 13/12/2026)

- Motores copiados para o núcleo pelo copiador (`rede_de_tubos`, `tanques_e_linhas`,
  `circuito_fechado` e `calor_no_tempo` no mapa PAGINAS): `animacao`, `rede_de_tubos`,
  `rede_no_tempo` e os das páginas seguintes de I e J.
- Os componentes JS do original (prancheta da rede, prancheta do circuito e o tocador de cenas)
  são copiados por `migration/copiar_componentes_js.py` para `frontend/src/components/original/`,
  com `desmontar` no fim. `ComponenteOriginal.tsx` os hospeda numa sombra com o mesmo contrato do
  `st.components.v2` (`data`, `parentElement`, `setTriggerValue`) e as cores do Studio nas
  variáveis `--st-*`. Os botões e as dicas desses componentes ficam em português (são do original).
- Servidor: `app/calculo/fluidos/rede_de_tubos.py` (mesmos passos da página), rotas em
  `/api/v1/fluids/pipe-network` (catálogo, conta, dia, CSV, redes do projeto) e o documento
  `pipe_network` (gerenciado; o registro gera a rede e, com o dia simulado, o dia). O dia leva ~2 s:
  rota própria e cache de 4 entradas, como o `st.cache_data(max_entries=4)` da página.
- Diferença assumida: a tabela de tanques do original volta ao padrão a cada mudança no desenho
  (a chave do `data_editor` leva a revisão); no Studio o que foi mudado fica, pelo nome do
  reservatório. O `id` da cena sai do `hash()` do Python e muda a cada processo também no original.
- Referência: `gerar_referencias.py --rede-de-tubos` roda a página (AppTest) em 11 casos e o motor
  do dia com tanques em 3; `test_rede_de_tubos.py` compara tudo.
- Teste e2e da Análise sobre desenho (`pecas-da-analise.spec.ts`): confere o selo da variável; o
  `getByText("=F_pino")` achava às vezes dois elementos.

### 11.24. Frente J — Circuito fechado (TE-003, 13/12/2026)

- Servidor: `app/calculo/termica/circuito_fechado.py` (os passos da página: `circuito_do_desenho`,
  `problemas`, `circuito_cenas.calcular` com cache de 4 entradas), rotas em
  `/api/v1/thermal/closed-circuit` (catálogo com os `CAMPOS` de cada peça, conta, circuitos do
  projeto) e o documento `closed_circuit` (gerenciado; o registro é o `cc.registro` da página).
- Tela: `CentroDoCircuitoFechado.tsx`, com a prancheta do circuito e o tocador do original. O painel
  do item selecionado é montado pelos campos que o servidor manda; as células e os cabeçalhos das
  tabelas foram para `modules/fluidos/pecas.tsx`, usados também pela Rede de tubos.
- O perfil do dia (`data_editor` do original) não é preenchido pelo AppTest: a referência
  `dia_constante` usa o perfil que a página põe ao ligar (o ar de projeto e a carga 1); o Studio
  manda os 24 valores e, vazio, vale o ar de projeto.
- Referência: `gerar_referencias.py --circuito-fechado` (11 casos, ~1,8 MB);
  `test_circuito_fechado.py` compara tudo. O catálogo de módulos passa Fluidos e Térmica a
  "em migração".

### 11.25. Frente J — Calor no tempo (TE-004, 13/12/2026)

- Servidor: `app/calculo/termica/calor_no_tempo.py` com as duas abas da página (a peça de uma
  dimensão e a seção), rotas em `/api/v1/thermal/transient-heat` e o documento `transient_heat`
  (as duas abas no mesmo documento; o registro é o da aba gravada). Com as quatro ferramentas, o
  módulo Térmica fica "disponível".
- As métricas saem com o texto da página (`rotulo`/`texto`, para o teste) e com o que as forma
  (`chave`, `nome`, `alvo`, `codigo`), para a tela montar o mesmo em inglês.
- As faces vazias valem o padrão da situação (parede, maciça, oca, seção), como o primeiro valor
  do `number_input` do original; mudada, a face fica, como a chave `cnt_fa`/`cnt_fb` da página.
- Diferença assumida: a "seção desenhada na página Desenhar seção" do original (o desenho da sessão)
  é, no Studio, uma seção desenhada gravada no projeto (documento `section`), lida pelo esboço.
- Ruído do original: a conta da seção muda nos últimos dígitos (~1e-13) de uma execução para outra
  no próprio original, e numa seção que não muda de temperatura a "maior diferença" (nula) e as
  cores da escala (de 20 a 20 °C) são ruído. O teste compara a seção com tolerância e, nesse caso
  degenerado, não compara o instante da maior diferença nem as cores; `hash_calculo` da seção
  também não se repete.
- Referência: `gerar_referencias.py --calor-no-tempo` (15 casos, ~5 MB); `test_calor_no_tempo_studio.py`.

### 11.26. Frente I — Tanques e linhas no tempo (FL-003, 13/12/2026)

- Servidor: `app/calculo/fluidos/tanques_e_linhas.py` com as quatro abas da página (nível com os
  vasos comunicantes, temperatura do tanque, partida da linha, água quente chegando), rotas em
  `/api/v1/fluids/tanks-and-lines` e o documento `tanks_and_lines` (as quatro abas no mesmo
  documento; o registro é o da aba gravada, com a capacidade da conta feita: nível, vasos, térmico,
  partida ou tubo). Com as três ferramentas, o módulo Fluidos fica "disponível".
- As métricas seguem o molde do Calor no tempo (`rotulo`/`texto` da página e `chave`/`alvo`/`codigo`
  para a tela em inglês). "Bomba na linha" guarda o valor por evento (`com_bomba`), como a chave
  `lnp_bomba_<evento>` da página, que volta ao padrão quando o evento muda.
- 3D: o plano e a matriz diziam "sim"; a página e os motores não têm 3D (as cenas são as do
  tocador). Corrigido para "não", como na EM-001.
- Referência: `gerar_referencias.py --tanques-e-linhas` (21 casos, ~2 MB); `test_tanques_e_linhas.py`.
  O `id` da cena sai do `hash()` do Python e não é comparado.

### 11.27. Frente L2 — Primeira etapa da tradução das telas técnicas

- Variáveis do projeto ganhou traduções para a tabela, as confirmações, a ajuda e os controles de
  criação e uso em campo. Desenhar seção ganhou traduções para os modos, a importação, os
  controles de geometria e a emissão do memorial.
- Estruturas ganhou traduções para a navegação entre modos, a barra de casos de carga, os estados
  da solução e os principais controles. Na Análise sobre desenho, foram localizados os controles
  de abertura do fundo, gravação e marcação. No Montador, foi localizada a barra da montagem.
- `frontend/tests/e2e/idioma-ferramentas.spec.ts` abre as cinco ferramentas em inglês e usa os
  controles traduzidos. A PL-007 segue parcial. Mensagens das pranchetas, editores e painéis
  especializados ainda têm trechos em português.

### 11.28. Frente F1 — Contenção lateral (EM-010, 14/12/2026)

- Molde padrão: seis páginas da F1 (Contenção lateral, Forças localizadas, Monovia, Viga mista,
  Aberturas na alma e Terças) seguem `components/pagina_padrao.py` do original. O molde virou
  `app/calculo/metalica/padrao.py` (a `Ferramenta` com a entrada do motor, a `conta` da página,
  as opções e a capacidade; resultado, registro, resumo e Word comuns), `app/modules/metalica/padrao_api.py`
  (as rotas de catálogo, conta, Word e cálculos do projeto, uma vez por ferramenta) e
  `frontend/src/modules/metalica/PaginaPadrao.tsx` (projeto, resultado, fórmulas, gráfico do
  aproveitamento, memorial e registro; cada página só escreve os campos). Textos comuns em
  `steel.page.*` (com as ajudas `AJUDA_PADRAO` do original).
- Campos escondidos: como a página, a tela guarda o valor de todos os campos e o servidor usa o
  padrão nos que o caso não mostra (`_normalizar` de cada ferramenta).
- 3D: o plano e a matriz diziam "sim"; o esquema (`core/desenho_contencao_lateral.esquema`) é um
  `Desenho2D` desenhado à mão, mostrado em SVG como no original. Corrigido para "não".
- Flambagem de colunas → "Verificar a barra de travamento": o resultado da coluna traz
  `contencao` (caso pilar, N_Sd, maior trecho e número de travamentos da linha de maior rigidez,
  sem arredondar) e o botão abre a Contenção lateral preenchida (`usePreenchimento`).
- Referências: `gerar_referencias.py --contencao-lateral` (14 casos; o gerador
  `_referencias_de_pagina_padrao` serve às outras cinco páginas do molde) e
  `--botao-da-contencao` (o botão clicado na página da coluna); `metalica/test_contencao_lateral.py` e o
  teste do botão em `test_flambagem_colunas.py`.
- O original também oferece o PDF só deste cálculo; no Studio, o PDF sai pelo memorial geral.

### 11.29. Frente F1 — Verificações de barras e vigas

As nove ferramentas restantes da F1 têm cálculo, visualização, documento de projeto, registro técnico
e exportação em Word e CSV no Studio. A verificação de barras usa o motor NBR 8800 do original.
Treliças e pórticos usam o solver matricial original com resultados tabulados e esquema da deformada.
Perfis, combinações, ligações e bases continuam disponíveis nas ferramentas correspondentes.

Os testes da API comparam as tabelas com os motores copiados e conferem o registro e o Word. Os
testes de navegador exercitam o pórtico e a monovia. A matriz mantém as nove linhas como parciais
até a paridade de interface e dos fluxos complementares, em especial a seleção de esforços do Robot
para aberturas e os vínculos do contraventamento com a base técnica e o vento do modelo.

### 11.30. Frente F1 — Fontes do projeto e exportações específicas

Aberturas na alma pode buscar esforços simultâneos do Robot no centro de cada abertura, pelo
apoio esquerdo e estado-limite selecionados. A revisão e a procedência acompanham o documento.
O Contraventamento recebe os parâmetros da base técnica e calcula o vento barra a barra a partir
do esqueleto salvo no projeto. Ambos conferem as revisões na prévia, exportação e gravação.

A escada em grade ganhou o CSV do catálogo e o PDF do núcleo. O contraventamento exporta o CSV
do vento por barra. Treliças e pórticos exportam deslocamentos, reações e esforços em arquivos
separados. A página original rodou em dez cenários de Forças localizadas, Monovia, Viga mista,
Aberturas na alma e Terças. As referências cobrem os resultados e os desenhos nesses cenários.
A interface usa a bancada do Studio, de forma que a matriz ainda indica paridade parcial.

### 11.31. Frente F1 — Resultados, desenhos editáveis e chapa de nó

As cinco páginas do molde padrão exibem situação, verificação governante, grupos, fórmulas e gráfico
de aproveitamento. O PDF individual usa o gerador original, também na contenção lateral. A monovia
exibe os quatro indicadores do original. Os dados de entrada identificados nas cotas do desenho
podem ser alterados ali e conferidos com uma nova execução do cálculo.

O contraventamento mostra as forças da diagonal governante e preenche a ligação da chapa de nó,
como no original. Com vento barra a barra, também permite adotar as cotas trazidas do esqueleto.
A escada em grade mostra o esquema cotado e as reações, os diagramas e a deformada da longarina
governante. O CSV por tabela da análise plana usa kN e kN·m com as mesmas unidades do original.

A escada marinheiro tem três referências novas da página original, com e sem gaiola e com dois
lances. As referências são geradas por `migration/gerar_referencias.py --barras-e-vigas`. A matriz
mantém como parcial a equivalência das interfaces que ainda têm fluxos ou vistas complementares.

### 11.32. Modelo do Robot e do SolidWorks até o memorial (15/12/2026)

A cadeia recebimento → tratamento → verificação → registro → memorial foi revista nas duas origens.
Os registros do modelo saem com a origem do original (`robot_integracao.registrar` no Robot e
`memorial_modelo.com_origem_solidworks` no SolidWorks), sob um item só do escopo, com os registros
extras de deslocamentos e fundações. A página **Esforços do modelo** mostra o diagnóstico do
SolidWorks com o que corrigir e as correções de um clique (nomes e bases), a tabela das barras
(filtro, busca, sugestões de comprimentos, seção e material do Robot, aviso quando o perfil da
verificação difere da seção do Robot), os parâmetros por tipo e a norma, e a síntese da verificação
com o detalhe da barra. O painel "Do modelo ao memorial" que mostrava os seis passos deu lugar à
sequência da seção 11.41.

O memorial geral (`POST /api/v1/projects/{id}/report/{docx,pdf}`, opções em `GET .../report-options`)
tem os perfis da Central de relatórios do original (menos o Anglo, que pede o molde Word da Anglo),
a identificação do documento, a concepção e análise estrutural com "Sugerir a partir do projeto e do
modelo" (`core/rascunho_memorial.py`, copiado pelo copiador, mais as premissas e casos do modelo) e
a escolha dos cálculos. As escolhas ficam em `configuracao_memorial` do cadastro. Os capítulos do
modelo do original (`memorial_estrutura.capitulos`, antes só no perfil Anglo) entram como provedores
do Studio em `app/calculo/memoriais.py`: materiais, geometria com figuras, carregamentos, grupos de
barras, plano de bases e deslocamentos. Os casos e as combinações saem uma vez, na base de projeto;
as tabelas repetidas dos cálculos são omitidas como no perfil Anglo (`LEGENDAS_NA_BASE`).

Corrigidos no núcleo com autorização em 15/12/2026 (defeitos 11 e 12 de
`documentation/defeitos_encontrados.md`): a mesma seção do modelo saía em duas famílias de
"Materiais dos perfis", e "Propriedades das seções" punha o nome da seção do Robot com os valores do
perfil da verificação. Agora cada seção tem uma família e as propriedades do perfil que ela é; a barra
verificada com outro perfil ganha a coluna Perfil, a linha desse perfil e uma nota (os esforços vêm do
modelo, as resistências do perfil verificado).

### 11.33. Placas de base dos pés do modelo (15/12/2026)

A página **Placas de base** (`frontend/src/modules/metalica/PlacaDeBase.tsx`, ligada em
`CentroDaVerificacao.tsx`) traz o que o original faz com várias bases de uma vez. A origem do perfil
e das combinações é "Preenchimento manual", "Um pé do modelo" ou "Placa padronizada (vários pés)",
com a família das combinações ELU (normal, especial ou de construção, excepcional) e o quadro dos pés
(pé, pilar, perfil, combinações, N máx., N mín.) e dos que ficaram de fora. A placa padronizada é a
mesma placa em todos os pés com o mesmo perfil de pilar: as combinações de todos entram juntas, cada
uma com o nome do pé (`placa_base_pilares.bases_do_projeto` e `casos_com_o_pe`). A página abre na
padronizada do ELU normal com mais pés.

Os repasses (`repasses_da_base` em `app/calculo/ligacoes_metalicas.py`) mantêm a chave antiga de um
pé no ELU normal (`Nó 1`) e somam `Nó 1|ELU especial ou de construção`, `padronizada:W 250 x 32,7`
e `padronizada:W 250 x 32,7|…`, com `detalhes` para a tela. A entrada da base ganha `pes` e
`combinacoes_completas` (`EntradaDaBase`, subclasse da do núcleo). O resultado mostra o pé a pé
(`resumo_por_pe`, com "não passa em …"), que também abre as tabelas do memorial; o registro leva o
contexto `pés_com_esta_placa` e o título "— 2 pés (Nó 1, Nó 4)", como no original. Indicadores:
situação, caso, aproveitamento, t_p,min e o que governa; o PDF do memorial da base sai pelos
arquivos da verificação.

**Base mais leve que atende**: `POST /api/v1/steel/checks/placa_de_base/lightest` e
`.../projects/{id}/source-lightest` (`bp.buscar_base_mais_leve`, todas as combinações e todos os pés)
dão a base, a massa contra a atual, os campos para adotar e as tentativas; "Adotar e calcular"
aplica e recalcula. **Dispensas do responsável técnico**: o resultado lista `dispensaveis`
(`bp.dispensavel` das linhas que reprovam) e a tela pede a justificativa escrita de cada uma
(`dispensas` da entrada; a linha passa a ALERTA com o texto). **Memorial com todas as combinações**:
`combinacoes_completas` põe o Anexo A.

Na sequência da estrutura entrou o passo **Placas de base**: os pés com pilar e combinações
no ELU normal, cobertos por uma placa gravada e atual (do pé ou padronizada) e registrada na versão
gravada; placas desatualizadas pela mudança do modelo e pés sem dados aparecem no passo. Testes:
`test_placa_padronizada_com_os_pes_do_modelo_pe_a_pe_e_memorial`,
`test_base_mais_leve_e_dispensas_do_responsavel` e `frontend/tests/e2e/placas-de-base.spec.ts`.

No memorial geral, a seção **Placas de base por pé** (`placas_de_base_por_pe` em
`app/calculo/memoriais.py`, depois de "Plano de bases e forças nos pés") diz qual placa registrada
atende cada pé: os tipos de placa (perfil, dimensões, chumbadores, tipo de base, pés, situação) e a
placa de cada pé com a situação, o aproveitamento e a combinação que manda (do pé a pé na
padronizada), com notas dos pés sem placa e dos que têm mais de uma. Só sai com placa registrada;
entra nos perfis completo, estrutural, cálculos e outro documento. Teste:
`test_memorial_geral_diz_qual_placa_atende_cada_pe`.

Observado e não mexido: no Word, as tabelas do memorial da base saem no corpo e de novo em
"Resultados registrados" (comportamento do núcleo, igual para todas as tabelas da base). E
`frontend/tests/e2e/idioma.spec.ts` ainda espera "Planned" em Forças localizadas na alma, que já
foi integrada em 14/12/2026.

### 11.34. Publicação da frente M com o main na VPS (15/12/2026)

- O main (47 publicações, entre elas a tela de cálculo com inspetor e painel inferior) foi
  juntado à `codex/frente-m` em `f443b21`. O modelo volta a ter na nova tela a sequência do
  modelo ao memorial, o diagnóstico com correções, a tabela das barras, os parâmetros e a
  síntese. Na placa de base, a origem (à mão, um pé ou a placa padronizada) fica nos dados da
  tela, o quadro dos pés no centro, as dispensas num grupo do inspetor e o Pé a pé na aba Tabelas.
- `7578720` tipa a chave da cota em `flambagem_colunas.py`: o erro de mypy veio do main.
  `alembic/env.py` tem um I001 do Ruff desde o primeiro commit; a conferência roda o Ruff em
  `app` e `tests_studio`.
- Validação: 7.381 testes de backend (4 pulados), 322 unitários de frontend, build, Ruff, mypy,
  matriz, Núcleo (321 idênticos e 6 autorizados) e os E2E de placas de base, modelo estrutural,
  ligações metálicas, fontes metálicas e registros e memoriais. Telas conferidas em 1920 e 2560.
- Release `r1797333598790` (commit `7578720`) ativo com saúde ok, projetos protegidos (401)
  e o mesmo pacote da tela do build local. Backup em
  `/var/backups/gbenger/r1797333598790/dados.tar.gz`.
- A VPS está à frente do `origin/main`: publicar de novo a partir do main antes de juntar a
  `codex/frente-m` nele tiraria do ar as placas de base dos pés e o quadro do memorial.

### 11.35. Emenda padronizada do modelo (15/12/2026)

- A Emenda de pilar traz do modelo as emendas do Robot (antes só as do SolidWorks), uma a uma ou
  padronizadas: as emendas com o mesmo par de perfis (de cima / de baixo) formam um grupo, como em
  `core/emendas_padronizadas.py`. O grupo leva a envoltória (todas as combinações com o nome da
  emenda, o maior K·L e o maior N_c,Rd) e, em `emendas_do_grupo`, cada emenda com os próprios
  perfis, pilar e combinações. As famílias de ELU além do normal entram quando o modelo as tem.
- A caixa Emenda padronizada mostra as talas que o original sugere para a envoltória; o botão as
  leva para os campos e calcula (as talas continuam editáveis). A tabela "Emenda a emenda", em
  Tabelas e no memorial, confere cada emenda com a tala da página; o registro fica "padronizada
  (n emendas)" com as emendas que usam a tala.
- O idioma `idioma.spec.ts` não falha mais (o main ajustou o teste); o I001 do `alembic/env.py`
  foi corrigido e o Ruff passa no backend inteiro.
- Fundações: Reações nas bases já leva a planta com as reações, a figura dos eixos e o quadro por
  caso, sem combinar; não faltou ligação do modelo para elas.
- Publicado na VPS: release `r1797351477220` (commit `0281ead`), saúde ok, projetos protegidos
  (401) e o mesmo pacote da tela do build local. Backup em
  `/var/backups/gbenger/r1797351477220/dados.tar.gz`. O `main` foi avançado até este ponto.


### 11.36. Arrancamento de rosca e rasgamento do pino (15/12/2026)

- Arrancamento de rosca (`core/elementos_parafusos.py`): inserto helicoidal pela rosca STI
  (d + 1,299·P, DIN 8140) com tabela dos insertos comerciais; parede fina pelo C₁ de Alexander
  (VDI 2230), recusada abaixo de 1,4·d; comprimento engrenado "Pelo furo" (menos 1 passo do
  chanfro e 2 da ponta); tabela "Quem cede primeiro", força resistente com FS e linha Força × FS.
- Pino ou parafuso ao corte (`core/elementos_pinos.py`): furo com folga d₀ no rasgamento e na
  seção líquida (esmagamento no pino), pinos em fila com rasgamento entre furos e espaçamento
  mínimo, bordas mínimas da EN 1993-1-8 (Tab. 3.9 pino, Tab. 3.3 parafuso). Furo e fila são
  opcionais para o Montador, que chama a conta direto.
- Pendente: com a tela em inglês, as mensagens de `exigir` aparecem só como "Check the project
  data"; o croqui não mostra inserto, parede, folga nem fila.
- Validação: 5.875 testes de backend (4 pulados), Ruff e mypy nos arquivos; telas conferidas em 1920.
- Publicado na VPS: release `r1797352854839` (commit `d0e0276`), saúde ok, projetos protegidos
  (401). Backup em `/var/backups/gbenger/r1797352854839/dados.tar.gz`. O `main` foi avançado até
  este ponto.

### 11.37. Excluir projeto e montagem, material por peça e rosca que empurra (15/12/2026)

- Excluir pela tela (`65e5548`): Visão geral (lixeira na lista e na tabela, botão no projeto
  aberto, botão direito), Explorador (botão direito e Del) e menu Projeto. Sempre pergunta; o
  projeto lembra de exportar. Só os tipos criados pelo usuário (montagem, desenho, seção,
  estrutura, viga) oferecem exclusão; os das ferramentas saem com o projeto.
- Material do catálogo (`8cadc1b`): o seletor fica marcado com "Aplicado: ..." e solta quando o
  valor é editado; um seletor por peça (`sy_chapa_MPa`, `sy_eixo_MPa`...), só dos campos visíveis.
- Arrancamento de rosca na compressão (`f976256`): campo "Sentido da força". Filetes iguais nos
  dois sentidos; corpo escoa (S_y·A_t) ou flamba (d₃, engaste na rosca, Euler/Johnson, K do
  AISC 2,1/0,8/0,65); pressão da ponta plana no apoio; torque para girar sob carga (μ = 0,15);
  engrenamento mínimo mira o escoamento. Croqui vivo com L_e, L_l e d_p.
- Validação: 5.880 testes de backend (4 pulados), 322 unitários, e2e de projeto e de elementos.
- Publicado na VPS: release `r1797354984489` (commit `f976256`), saúde ok, projetos protegidos
  (401). Backup em `/var/backups/gbenger/r1797354984489/dados.tar.gz`. O `main` foi avançado até
  este ponto.

### 11.38. Resultados do SolidWorks (20/12/2026)

- Ferramenta nova em Análises avançadas: lê os CSVs do Simulation e o STL, mostra a tensão na peça em
  3D, verifica conforme o tipo de análise (linear: fy/FS; não linear: deformação plástica e carga de
  verificação) e emite o memorial em Word. Guia em `documentation/resultados_fea.md`.
- Deformada com animação, reações, diferença entre rodadas, forças, círculos de Mohr, abertura entre
  faces e convergência de malha aparecem quando os dados existem.
- Macro v2: a superfície sai das faces livres dos elementos (na v1 saía com rasgos), só as etapas de
  pico, alívio e subida vão por padrão, e o estudo se preenche com peças, materiais, cargas no tempo,
  vínculos, contatos e malha. O resultado conta só as peças marcadas em "Verificar".
- Verificações de rampa e de ciclos: início do escoamento, alívio sem escoar, acomodação, baixo ciclo,
  deslocamento imposto, tensão sem carga e qualidade da malha. Aba "Peças e ciclos" e 3D por peça.
- Regime nos ciclos: cada ponto sai como sempre elástico, acomodou, escoa nos dois sentidos ou soma
  deformação, na aba, no 3D e no memorial. Sem o pico da carga nos arquivos, a conclusão é BLOQUEADO.
- A macro v2 rodou inteira no SolidWorks do usuário (2 etapas em 28 s). Pendente: testar com um CSV de
  análise linear.
- Publicado na VPS: release `r1797792887179` (commit `6348178`), saúde ok, projetos protegidos (401),
  2 projetos e 4 documentos mantidos. Backup em `/var/backups/gbenger/r1797792887179/dados.tar.gz`.
  O `main` foi avançado até este ponto.
- Melhorias de 20/12/2026, commits `c3e4e10` a `bf48582`, publicadas na VPS no release `r1797814834080`
  (commit `778a8bc`; backup em `/var/backups/gbenger/r1797814834080/dados.tar.gz`). O `main` foi avançado até este ponto:
  - cada arquivo é lido uma vez e os números saem em bloco (49 CSVs: de 17 s para 4,5 s);
  - o 3D manda a forma da peça uma vez: trocar de etapa baixa 0,6 MB em vez de 6,2 MB;
  - as abas das telas de cálculo quebram linha; o uso acima de 999 % aparece como "> 999 %";
  - o Word sai em cerca de 4 s em vez de 11 s, desenhando cada vista numa passada só;
  - critérios do projeto C1 a C7 do memorial Rev. C (`criterios.py`): abertura da boca por par de
    nós, acomodação, residual, sobrecarga pelo método TES, pinos, engajamento com giro livre,
    protótipo e equilíbrio nos picos, com aba, campos no inspetor e capítulo no memorial;
  - linearização na espessura (`linearizacao.py`): membrana, flexão e pico numa linha de um nó a
    outro, como no Anexo 5-A da ASME VIII-2, por analogia. A macro ganhou `I` e o número da etapa
    (`P;I34`), que grava todos os nós dessa etapa. Essa mudança na macro ainda não rodou no
    SolidWorks do usuário.

- Parecer pelo escopo (21/12/2026, itens 01 e 03 do plano FEA Rev. A, com os testes T01, T02, T05, T06
  e T08): `parecer.py` dá a cada regra ID, natureza e revisão (`FEA-R1`). Sem escopo (peça, uso, modos
  de falha), nada é obrigatório e o parecer fica INCOMPLETO. O limite plástico de 5 % é analogia e só
  decide com justificativa; falha local e fadiga ficam pendentes sem método; C1 a C7 só valem para a
  peça do projeto. Vínculo imposto declarado como montagem ou operação, com justificativa, deixa de
  bloquear. Tela (grupo Escopo do estudo, vínculos, justificativa das peças fora, regra e próxima ação
  na tabela) e Word (capítulo Escopo do estudo, quadro com regra e papel no parecer). Publicado na
  VPS no release `r1797855810794` (commit `10fb636`; backup em
  `/var/backups/gbenger/r1797855810794/dados.tar.gz`; 2 projetos e 7 documentos mantidos). O `main`
  foi avançado até este ponto. Próximos itens do plano: 02 (inventário e unidades), 04 (pendências acionáveis), 05
  (comparador de malhas).
- Consolidação (21/12/2026), três itens, cada um com testes:
  - inventário, unidades e cobertura (`inventario.py`, commit `284080a`): aba Arquivos com a unidade
    lida e a usada por arquivo, pontos por grandeza e etapa, superfície coberta; "Unidades" (FEA-89)
    bloqueia número que não cabe na unidade e "Peças sem resultado" (FEA-02) impede aprovar (T03);
  - convergência de malha (`convergencia.py`, commit `0a22558`): Richardson e GCI de Celik (2008) com
    três malhas, no máximo e na média de cada esfera; máximo divergente com média convergente vira
    singularidade. Exigível pelo escopo (FEA-41). Rodadas sem carga informada passaram a ser comparáveis;
  - casos de referência (`referencia.py` e `casos_de_referencia/`, commit `f0f9cf1`): placa com furo
    em três malhas, viga em balanço e barra elastoplástica em ciclos, com o esperado de fórmula. O
    memorial ganhou "Verificação do programa" e a aba Arquivos roda os casos sob pedido. Os arquivos
    são sintéticos; quando houver os mesmos casos rodados no SolidWorks, entram no lugar deles.
  - Validação: 7.654 testes de backend (4 pulados), 342 unitários, typecheck, build e 3 e2e da
    ferramenta; tela conferida em 1920 e 2560. Publicado na VPS no release `r1797858926193` (commit
    `367a135`; backup em `/var/backups/gbenger/r1797858926193/dados.tar.gz`; 2 projetos e 7 documentos
    mantidos; os três casos de referência atendem lá, em 4,1 s). O `main` foi avançado até este ponto.
- Consolidação, segunda parte (21/12/2026; itens 4 a 6 da lista):
  - roteiro para fechar o estudo: cada verificação e pendência com destino no inspetor; botão Resolver
    abre o grupo e foca o campo; capítulo "Roteiro para fechar o estudo" no Word (substitui Pendências);
  - modelos de escopo (`modelos.py`, tipo `fea_template`): o da chave Rev. C vem com o programa; os
    gravados valem em todos os projetos da conta; o estudo guarda o modelo aplicado e mostra as mudanças;
  - aceite e revisões: só parecer fechado; o Word do aceite é guardado e volta byte a byte; o estudo
    aceito não é regravado nem excluído; nova revisão aponta para a de origem (T08 do plano).
  - O explorador do projeto passou a usar o nome do tipo quando falta o nome curto (antes mostrava
    `shortType.fea_study`).
  - Validação: 7.661 testes de backend (4 pulados), 342 unitários, typecheck, build e 3 e2e da
    ferramenta; tela conferida em 1920 e 2560 com o estudo da chave.
  - Publicação: a primeira tentativa (`r1797871106614`) não subiu a tempo e voltou sozinha à versão
    anterior. O serviço não escreve no release, e sem bytecode pronto a partida fria levava mais de 12 s.
    `vps_ativar.sh` agora compila o bytecode antes da troca e espera até 60 s pela saúde (commit
    `1503be1`). Publicado no release `r1797871298825` (backup em
    `/var/backups/gbenger/r1797871298825/dados.tar.gz`; 2 projetos e 7 documentos mantidos). O `main`
    foi avançado até este ponto.
- Ligação com a Análise de fadiga e as Juntas aparafusadas (21/12/2026; item 8 da lista):
  - ponto da fadiga por peça (`ligacoes.py`): pelo tensor do pico e do alívio (Goodman decide o ponto) ou,
    sem alívio, de zero ao pico; enviado com o registro da versão gravada; o resultado volta pelo
    `GET .../links` e entra no parecer por `escopo.fadiga_ligada`, conferido contra o ponto atual e no aceite;
  - parafusos (conectores que não são pino) vão às Juntas com um caso por pico; as juntas feitas com essas
    cargas voltam listadas na aba Forças;
  - a tela reabre o estudo ao voltar de outra ferramenta;
  - no estudo da chave, só há pinos: o envio às Juntas foi conferido com um pacote de teste com parafuso.
  - Validação: 7.667 testes de backend (4 pulados), 342 unitários, typecheck, build e 3 e2e; tela
    conferida em 1920 e 2560 com o estudo da chave. Publicado no release `r1797875395694` (commit
    `9e14fb7`; backup em `/var/backups/gbenger/r1797875395694/dados.tar.gz`; 2 projetos e 7 documentos
    mantidos). O `main` foi avançado até este ponto.
- Fadiga do SolidWorks (21/12/2026; item 2 da lista nova: usar o que o SolidWorks calcula em vez de refazer):
  - macro v3: exporta vida, dano, fator de carga, biaxialidade, eventos, método e curva S-N dos estudos de
    fadiga que usam o estudo aberto. Compilada contra a API do SolidWorks 2026 e rodada contra um Simulation
    simulado em 6 cenários. **Falta rodar no SolidWorks do usuário**: o formato de `GetFatigueForEntities` não
    está documentado, e a macro confere os valores contra os extremos do modelo antes de aceitar;
  - `fadiga.py`: vida contra a exigida, ressalvas, conferência do ponto na curva; a fadiga do SolidWorks decide
    no parecer, e a Análise de fadiga do programa vira a conferência à mão, com o ciclo do evento;
  - aba Fadiga, vida no 3D em escala logarítmica, capítulo no Word e quarto caso de referência.
  - Validação: 7.678 testes de backend (4 pulados), 342 unitários, typecheck, build e 4 e2e; tela conferida em 1920
    e 2560, em português e inglês, com dados sintéticos.
  - Publicado no release `r1797888565107` (commit `5104a7e`; backup em
    `/var/backups/gbenger/r1797888565107/dados.tar.gz`; 2 projetos e 8 documentos mantidos). O `main` foi
    avançado até este ponto.
- Fadiga com peça real e macro v5 (22/12/2026):
  - a v4 leu a fadiga de uma cantoneira real (9.282 nós, extremos iguais aos do modelo); a v5 exporta o estudo
    associado também pela aba da fadiga. A v5 rodou no SolidWorks pela aba do estudo; pela aba da fadiga, ainda não;
  - o ponto para a Análise de fadiga usa o ciclo do evento mesmo com curva S-N ASME (antes caía em zero ao máximo,
    com metade da amplitude); razão de carga digitada e não usada pelo evento vira aviso; a lei do material voltou
    a ser medida no estudo linear, em que a macro marca toda peça como elástica.
  - Validação: 7.703 testes de backend (4 pulados), 342 unitários, typecheck, build e 4 e2e.
  - Publicado no release `r1797942297405` (commit `0904cbc`; backup em
    `/var/backups/gbenger/r1797942297405/dados.tar.gz`; 2 projetos e 8 documentos mantidos).

### 11.39. Fórmulas de artigos (20/12/2026)

- Ferramenta nova em Cálculo e desenho (seção 9.3.1 e ADR 0010), com a aba Testar faixa: do resultado
  desejado para as incógnitas. A faixa vai no memorial em Word e na planilha.
- O memorial do projeto passou a levar a fonte das fórmulas e a faixa da folha.
- Validação: 7.590 testes de backend (5 pulados), 336 unitários e 128 e2e.
- Publicado na VPS: release `r1797797866792` (commit `6e9776d`, branch `claude/formulas-de-artigos`, que
  já contém a `codex/frente-m` até `0c9fac1`), saúde ok, projetos protegidos (401), 2 projetos e 4
  documentos mantidos. Backup em `/var/backups/gbenger/r1797797866792/dados.tar.gz`.
- A VPS está à frente do `main` e da `codex/frente-m`: publicar a partir deles antes de juntar esta
  branch tira as Fórmulas de artigos do ar.

### 11.40. Fórmulas como módulo à parte (20/12/2026)

- Fórmulas saiu de Cálculo e desenho e virou módulo próprio. Ganhou a parte Geral (números com rótulo,
  como R$ e %, e centavos) e o "Enviar para" ao salvar. Cada área de destino tem a ferramenta
  Fórmulas recebidas; Geral e as áreas escritas à mão ficam no próprio módulo (ADR 0010).
- Validação: 7.606 testes de backend (5 pulados), 340 unitários e 130 e2e (um da seção oscilou e passou
  3 de 3 sozinho).
- Publicado na VPS: release `r1797810666541` (commit `dc1990d`), saúde ok, rotas protegidas (401),
  projetos e documentos mantidos. Backup em `/var/backups/gbenger/r1797810666541/dados.tar.gz`.
- A VPS está à frente do `main` e da `codex/frente-m` de novo.

### 11.41. Estrutura metálica passo a passo (22/12/2026)

- Pedido do usuário: seguir a ordem de trabalho dele, sem ferramentas seguidas em lugares distantes. A lista de
  corte e o esqueleto entram, as cargas saem para o SolidWorks, os resultados voltam e o programa verifica.
- `app/modules/modelo/sequencia.py` monta as 15 etapas (11 com o Robot) e a situação de cada uma
  (`GET /api/v1/modelo/projects/{id}/sequence`). A tela só mostra: `modules/modelo/Sequencia.tsx` tem a página
  (no lugar do Roteiro do projeto), a lista no painel da esquerda, a faixa no alto das ferramentas e o cartão
  na tela do projeto. O ícone do trilho liga o passo a passo; o de um módulo devolve a lista de ferramentas.
- **Origem do modelo** recebe a lista de corte e o esqueleto num envio só e mostra a peça. **Rodar no
  SolidWorks** é nova: casos do plano, macro, envio dos resultados e o que já voltou, caso a caso.
- As cargas, o vento e o plano abrem com o esqueleto do projeto, já calculados. "Enviar ao plano" calcula,
  salva e envia num clique.
- O plano novo segue o eixo vertical do modelo. Antes nascia com Z para cima mesmo com a peça em Y: o peso e o
  vento em X saíam iguais, mas W90 e W270 saíam com o sentido trocado no `solidworks-casos.csv`. Plano gravado
  com o eixo antigo não é alterado; a etapa Plano de cargas avisa (`planAxis`).
- Placas de base deixou de mostrar o quadro das talas de emenda, que é só da Emenda de pilar.
- Testes: `backend/tests_studio/plataforma/test_sequencia_da_estrutura.py` e
  `frontend/tests/e2e/passo-a-passo.spec.ts`.
- Validação: 1.810 testes do Studio no backend (`tests_studio`; a pasta `tests`, do original, não foi repetida porque o núcleo não mudou), 342 unitários, typecheck, build e 133 e2e.
- Publicado junto com a 11.42.

### 11.42. Macro v10, avisos na sequência e memorial da estrutura (22/12/2026)

- A macro da lista de corte instalada é a v10 (defeito 14). A v9 rodou no SolidWorks do usuário; a v10 muda uma
  linha dela e só passou na simulação. A macro dos casos continua a v18: a v20 espera a rodada do usuário e o ok.
- "Enviar ao plano de cargas" e o download do `solidworks-casos.csv` também registram o cálculo; a consulta do
  modelo ganhou "Salvar e registrar". Etapa no plano sem registro atual avisa (`notInReport`).
- A tela Rodar no SolidWorks mostra os avisos do plano, com os erros primeiro. O guarda-corpo suposto nas bordas
  aparece com o total e o botão "Não tem guarda-corpo".
- **Memorial.** As cargas, o plano, os casos e a lista de material saíam com o formato interno (`inicio_m`, números
  com 15 casas). Agora têm quadros próprios (`app/calculo/quadros.py`), com uma linha por elemento e uma coluna
  por ação. As ações abrem a memória de cálculo (`ORDEM_DAS_ACOES`), antes das verificações que dependem delas.
- **Ressalva dos casos** (`Modelo._com_ressalva_dos_casos`): o cálculo feito sem todos os casos do plano, ou com caso
  fora dele, leva o aviso ao memorial. Antes saía "ATENDE" sem dizer que só parte dos casos entrou.
- **Escolha dos cálculos.** A lista gravada era de ids: o cálculo registrado de novo, com outro id, saía do memorial
  sem aviso. Agora grava também o que ficou de fora (`registros_fora`) e reconhece o cálculo por documento e
  componente; o que é novo entra.
- A tela do memorial tem "Antes de emitir" (o que sairia "[a preencher]", desmarcados e superados), os campos
  Conclusão geral e Recomendações e o arquivo com código e revisão no nome.
- Registros gravados antes disto continuam com o formato antigo até calcular e registrar de novo.
- No núcleo protegido, sem mexer (falta autorização): o cabeçalho "MECÂNICA TOOLKIT" do PDF e o autor do Word
  (`core/project_report.py`). `migration/verificar_nucleo.py` acusa 5 arquivos de 15 e 16/12 fora do
  `correcoes.json`: `cotas_dos_desenhos.py` e `elementos_{catalogo,molas_atrito,parafusos,pinos}.py`.
- Testes: `backend/tests_studio/plataforma/test_memorial_da_estrutura.py`, `test_sequencia_da_estrutura.py` e os e2e
  `registros-e-memoriais` e `passo-a-passo`.
- Validação: 7.699 testes de backend (4 pulados), 342 unitários, typecheck, build e 133 e2e.
- Publicado na VPS: release `r1797963266147` (commit `81c8b82`, igual ao `main`), serviço ativo, projetos
  protegidos (401), 2 projetos e 8 documentos mantidos. Backup em
  `/var/backups/gbenger/r1797963266147/dados.tar.gz`.

### 11.43. Pacote de entrega, perfil U sem aspas e cabeçalho do memorial (22/12/2026)

Pedido do usuário depois da 11.42 ("pode fazer tudo e subir pra main e VPS").

- **Pacote de entrega (ZIP):** botão na tela Documentação, ao lado do memorial em Word e PDF. Leva o memorial nos dois
  formatos (com o perfil, a identificação e os cálculos escolhidos na tela), a lista de material, o quadro das
  fundações, as reações nas bases e o `00-conteudo.txt` com a lista dos arquivos e as ressalvas. Com o código do documento, os
  nomes saem `MC-001_Rev0_…`. A tela diz antes o que entra, o que ainda não tem dados, os casos sem resultado, as
  reações preliminares e os itens sem peso. Rotas `GET` e `POST /projects/{id}/delivery-package`
  (`app/modules/entrega.py`, `modelo.planilhas_de_entrega`). As planilhas são as das telas do modelo, calculadas na hora com
  os dados atuais; as do módulo Modelo não entram se a conta não tem o módulo.
- **Perfil U sem aspas (defeito 13)** e **cabeçalho "GBEnger Studio" (defeito 15)** corrigidos no núcleo, com autorização. No
  Word, a marca é trocada em `memoriais._com_a_marca`. Comparados 11.238 nomes de perfil antes e depois: só mudaram os U.
- O defeito 16 (I e W sem aspas) e o nome antigo nos outros relatórios ficaram para a 11.44.
- Testes: `tests_studio/plataforma/test_pacote_de_entrega.py`, `test_correcoes_do_nucleo.py` e o e2e
  `registros-e-memoriais`.
- Validação: 7.716 testes de backend (4 pulados), 342 unitários, typecheck, build e 133 e2e.
- Publicado na VPS: release `r1797966996207` (commit `e86946b`), serviço ativo, projetos protegidos (401), 2 projetos
  e 8 documentos mantidos. Backup em `/var/backups/gbenger/r1797966996207/dados.tar.gz`.

### 11.44. Macro v20 dos casos, perfis I e W sem aspas e nome antigo (22/12/2026)

Pedido do usuário depois da 11.43 ("Pode subir tudo pra vps e main com as correções e macros mais novas").

- **Macro dos casos v20 (defeito 17):** o botão "Baixar macro de casos" entrega a v20 no lugar da v18. Os esforços vêm do
  resultado que o cálculo grava em cada caso e só valem se fecharem com as reações; cada elemento é conferido com os
  deslocamentos. No fim ela diz se as contas fecham e monta a pasta `<estudo>-para-conferir`, que não vai para o programa (a
  etapa "Rodar no SolidWorks" avisa). A macro da lista de corte já era a v10.
- **A v20 ainda não rodou dentro do SolidWorks:** passou em 26 cenas de bancada, com os resultados reais do teste01
  (SOLIDWORKS 2026 SP3.2). Falta a rodada do usuário no estudo da mesa; o formato do resultado no 2024 não foi visto.
- **Perfis I e W sem aspas (defeito 16):** `W 8 x 22,5` e `I 6 x 18,6` saem com a bitola certa. Massa que não é de nenhuma
  bitola fica sem perfil. `W 8 x 15` é kg/m e `W8X15`, como o americano escreve, é lb/ft. Comparados 11.238 nomes antes e
  depois: 3.177 mudaram, todos de I, W, HP e S; 60 trocaram de bitola e os outros eram massas que não existem.
- **Nome antigo (defeito 15):** fadiga, degraus, cargas, elementos finitos e o autor dos arquivos sem responsável trazem
  "GBEnger Studio". O memorial em Word não precisa mais da troca que o Studio fazia depois de gerar.
- Testes: `tests_studio/test_correcoes_do_nucleo.py` (defeitos 15, 16 e 17) e `tests/test_malha_do_modelo.py`.
- Validação: 7.745 testes de backend (4 pulados), 342 unitários, typecheck, build e 133 e2e.
- Publicado na VPS: release `r1797989049192` (commit `1d259db`), serviço ativo, projetos protegidos (401), 2 projetos
  e 10 documentos mantidos. Backup em `/var/backups/gbenger/r1797989049192/dados.tar.gz`.

### 11.45. Tela de entrada, croquis novos e Cálculos (22/12/2026)

- **Entrada por áreas** (ADR 0011): o programa começa nos retângulos, e cada área tem a primeira tela dela.
- **Croquis.** Os 69 casos de Cálculo de peças são desenhados no frontend (`modules/maquinas/croquis/`), com o kit
  `components/desenho/tracos.tsx`, o mesmo dos desenhos da entrada. O backend manda só `cotas` e `geometria`. As figuras
  prontas do núcleo tomam as cores do tema (`components/desenho/cores.ts` e `.desenho-no-tema`).
- **Cálculos** (ADR 0012), a quinta área: contas rápidas de qualquer assunto, no lugar de boa parte do Excel.
  - Motor em `frontend/src/lib/calculo/`. O texto é a conta; `bonita.ts` é o desenho dela (fração, expoente, raiz) e o
    que cada tecla faz. Regra que não se quebra: digitar como no Excel dá a mesma conta do Excel.
  - Tela em `modules/calculos/`: `Contas.tsx` (uma por linha), `Estudo.tsx` com `Matriz.tsx` e `Grafico.tsx`, e
    `Tabela.tsx` (fórmula por coluna, teclado do Excel, só as linhas à vista são desenhadas).
  - Servidor em `app/modules/calculos/`: um JSON por caderno em `data_dir/cadernos/<conta>/`, com versão (409 quando
    outra janela salvou antes). O excluído vai para `excluidos/`. Entra no backup junto com o resto de `data_dir`.
  - **Excel.** `lib/calculo/excel/formula.ts` escreve a fórmula do Excel; `importar.ts` lê a planilha e confere com os
    valores guardados nela. Depois de mexer em `formula.ts`, rode `scripts/conferir_no_excel.py` (Windows com Excel): ele
    recalcula 439 fórmulas no Excel de verdade. Foi assim que apareceu que um nome `L`, `C` ou `L1C1` impede o arquivo de
    abrir no Excel em português.
- Testes: `tests/unit/{motor-de-calculo,conta-bonita,tabela-do-caderno,excel-do-caderno,croquis}.test.*`, os e2e `calculos`,
  `calculos-tabelas` e `tela-de-entrada`, e `tests_studio/plataforma/test_cadernos*.py`.
- Em aberto: gráfico direto de uma tabela, texto e memorial em Word do caderno, e as fórmulas salvas do módulo Fórmulas
  como funções nos Cálculos.
- Validação (já com a `main` em `64bd0a2`): 1.897 testes do Studio no backend (1 pulado; a pasta `tests`, do original, não
  foi repetida porque este ramo não mexe no núcleo), 583 unitários, typecheck, build, 146 e2e e 439 fórmulas no Excel.
- Publicado na VPS em 23/12/2026: release r1798024765528, commit 63c19a1.

### 11.46. Canais americanos e dois perfis U do catálogo (23/12/2026)

- **Defeito 18:** nome C que não é de nenhuma bitola do catálogo (`C4X4.5`, `C10X30`) fica sem perfil.
- **Defeito 19:** `U 10" x 30,80` e `U 12" x 29,76` tinham a altura trocada; agora `U 10" x 29,76` e `U 12" x 30,80`.
- Validação, já com a tela de entrada e os Cálculos: 7.795 testes de backend (4 pulados), 583 unitários, typecheck, build e 146 e2e.
- Publicado na VPS: release `r1798027546056` (commit `76ce1e5`). O backup da troca já tinha 1 projeto e nenhum documento;
  os 2 projetos e 10 documentos anteriores estão em `/var/backups/gbenger/r1798024765528/dados.tar.gz`.

### 11.47. Memorial da estrutura desenhada e apoio distribuído (23/12/2026)

Pedido do usuário: o memorial da página Estruturas não trazia os dados da seção desenhada; e a ferramenta de apoio distribuído.

- **Memorial** (`app/calculo/conjuntos/`): `memorial.py` faz as contas e os blocos, `desenho.py` as figuras,
  `secoes_usadas.py` acha o desenho de cada seção e `memorial_word.py` monta o Word. Traz a seção com cotas e propriedades, o
  esquema, os diagramas, o equilíbrio, cada verificação com a conta escrita, o mapa de tensões, as hipóteses e a conclusão.
  - A seção desenhada só entra se a geometria dela for a que a peça usa. Se o desenho mudou depois, o memorial avisa.
  - A rota `/assemblies/report/docx` recebe `documento` para achar o projeto e as seções (só os que a conta pode ver).
  - O registro ("Memorial separado") e o memorial geral saem das mesmas contas. Cada figura é gravada uma vez, no
    primeiro registro que a usa (`figuras_studio`), e os outros a citam em `figuras_usadas`.
  - O registro da estrutura passou de "Calculado" para Atende, Atenção ou Não atende.
- **O memorial confere mais que a tela:** na seção desenhada, o U da página é só tensão normal e flecha. O memorial confere
  também cisalhamento e tensão combinada, e uma nota diz isso. Levar as duas para o U da tela depende do usuário.
- **Apoio distribuído** (tecla B, `Portico.apoios_distribuidos`): base elástica de Winkler num trecho da peça, com rigidez
  `k` por milímetro de peça (N/mm²) através e ao longo dela. `k` padrão de 1.000 N/mm²; o painel calcula o de um calço (E·b/h).
  - A base segura nos dois sentidos, não descola. Quando a reação troca de sentido no trecho, sai um aviso.
  - Com ele a barra reta não passa pelo núcleo de vigas (que não conhece a base): torque e fadiga ficam de fora.
  - Conferido com a solução de Hetényi e com a flambagem em base elástica.
- Testes: `tests_studio/test_apoio_distribuido_studio.py`, `test_memorial_da_pagina_estruturas.py`, `tests/unit/apoio-distribuido.test.ts`
  e o e2e `estruturas`.
- Validação, num contêiner Linux: 1.858 testes do Studio no backend passaram (1 pulado) e 81 falharam, os mesmos 81 da versão
  anterior ali (comparam a imagem ou a última casa com o que foi gerado no Windows); 592 unitários, typecheck, build e 147
  e2e. A pasta `tests`, do original, não foi repetida: o núcleo não mudou.
- Publicado na VPS com a 11.48, release `r1798047266172` (a chave dela só existe no computador do usuário).

### 11.48. Análise de peças: módulo e tela próprios (23/12/2026)

- **Pedido do usuário:** tirar os Resultados do SolidWorks das Análises avançadas, com tela própria e o máximo de espaço
  para trabalhar. Decisão e medidas na ADR 0013; guia em `documentation/resultados_fea.md`.
- **Módulo `pecas`** (`backend/app/modules/pecas/`, `/api/v1/part-analysis`) e área própria, a terceira da entrada. As contas
  não mudaram. Conta liberada só para `analises` precisa também de `pecas`.
- **Tela da área** (`modules/inicio/casas/Pecas.tsx`): soltar os arquivos e os estudos de todos os projetos, com figura.
- **Bancada** (`frontend/src/modules/pecas/`): a peça no centro (48 % da tela em 1920×960, antes 23 %), os dados por
  partes, os resultados ao lado ou embaixo, divisórias que se arrastam e "só a peça".
- **Corrigido no caminho:** Ctrl+S logo depois de digitar era ignorado enquanto a tela recalculava; o enquadramento
  usava a caixa da peça, e a escala cobria parte dela; estudo sem nome era salvo como "Resultados do SolidWorks" e agora
  leva o nome do modelo.
- Depois de mexer em `aberto.ts` com o Vite rodando, reinicie-o: ele pode servir duas cópias do arquivo, e a tela fica
  com dois estudos abertos ao mesmo tempo.
- **Validação, já com a 11.47 junta:** servidor 7.829 testes, unidade 605 e telas 148, sem falha; `ruff`, `mypy`,
  tipos e build limpos. O teste do polígono livre falhava uma vez em doze por medir o desenho no meio da troca; agora
  espera, e passou em vinte repetições.
- **No ar** em 23/12/2026: `main` e VPS no commit `6c26dce`, release `r1798047266172`.

### 11.49. Estruturas metálicas começam pelos projetos, com foto (23/12/2026)

- **Pedido do usuário:** o padrão da Análise de peças (trabalhos guardados em cartões com foto) também em Estruturas
  metálicas, com a foto tirada do 3D da própria estrutura. Decisão na ADR 0011.
- **Tela da área** (`modules/inicio/casas/ProjetosDeEstrutura.tsx`): a lista de corte e o esqueleto soltos ali criam o
  projeto com a peça dentro e abrem o passo a passo. Se já existe projeto com o nome da peça, a tela pergunta se atualiza
  o modelo dele ou cria outro. O cartão traz a foto, as etapas feitas, a próxima e se as barras atendem; o de quem só tem
  um cálculo avulso volta para ele.
- **Foto** (`backend/app/calculo/foto_da_estrutura.py`, `/api/v1/modelo/structures/{id}/picture`): a cena do Modelo em
  3D, pintada pelo aproveitamento quando a verificação das barras está em dia. Sem modelo, as peças da tela Estruturas ou
  de Barras, treliças e pórticos, com a seção de verdade. O servidor desenha em cerca de 0,1 s e guarda na memória dele:
  `protecao_http.py` proíbe o navegador de guardar o que a API manda, e isso não deve ser afrouxado.
- **"Barras atendem"** só aparece com a verificação registrada, em dia e com todos os casos do plano. Uma etapa de
  verificação reprovada reprova o projeto.
- **Tela que falha** (`components/Protecao.tsx`): avisa e oferece recarregar, em vez de deixar o programa em branco. Vale
  para a aba que ficou aberta durante uma publicação.
- `nucleo.executar` passou a ler o catálogo de perfis uma vez por conta, e não a cada consulta.
- **Validação:** servidor 7.841 testes na rodada completa, com uma falha: a rota nova importava o `core` direto, e
  `test_so_o_nucleo_importa_core` acusou. Corrigida, passou, com mais um teste (foto do modelo do Robot). Unidade 610 e
  telas 151, sem falha; `ruff`, `mypy`, tipos e build limpos.
- **No ar** em 23/12/2026: `main` e VPS no commit `16fcaa8`, release `r1798049829471`. Na VPS a lista sai em 12 ms e a foto
  em 0,3 s na primeira vez.

### 11.50. Perfil W pesado escrito com aspas (23/12/2026)

- **Corrigido, com autorização** (defeito 20, `core/esforcos_modelo.py`): `W 12" x 158` não era achado e `W 12" x 143`
  virava a bitola de baixo. Com as aspas, o W passou a ser procurado pela altura nominal, como já era sem elas. Nenhum
  documento do site usava essa escrita.
- **Excel da lista de material:** conferido, sem defeito. Os totais da aba Resumo já saem arredondados (`1 211 kg`).
- **Rascunho que nunca foi gravado:** a pasta do ramo `codex/vento-estruturas-abertas` (14/12, 132 commits atrás da
  `main`) tem 12 arquivos alterados sem commit, com a página Vento em estruturas abertas refeita: perfis do catálogo,
  identificação no memorial e resultados em abas. As telas mudaram depois; para aproveitar, é preciso refazer sobre a
  `main`. Não apagar essa pasta antes disso.
- **Validação:** servidor 7.843 testes e telas 151, sem falha; `ruff` e `mypy` limpos. Nada do frontend mudou.
  A bateria do servidor cai de 20 para 6 minutos com `-n 8`. As telas devem rodar uma bateria por vez: com três na mesma
  máquina (duas de outra sessão) a memória livre caiu a 0,5 GB e dois testes de `ligacoes-metalicas` falharam uma vez
  cada, num deles porque uma parte do programa não chegou do servidor de desenvolvimento. Repetidos, passaram (vinte
  vezes seguidas o da emenda de pilar).
- **No ar** em 23/12/2026: `main` e VPS no commit `362c68e`, release `r1798063417353`. Conferido no servidor:
  `W 12" x 143` e `W 12" x 158` dão a bitola certa.

### 11.51. Projetos e Documentação refeitos (23/12/2026)

- **Pedido do usuário:** as telas de projetos e de documentos pareciam antigas, pouco funcionais e contraintuitivas.
- **Lista de projetos** (`modules/overview/VisaoGeral.tsx`, `plataforma/projetos.ts`): cartões com a foto da estrutura ou o
  desenho da ferramenta, ou linhas; busca por nome, cliente, código e cálculo; ordem por mudança, nome, prazo e prioridade;
  "continuar o último cálculo"; soltar o arquivo importa. Substitui `Carteira.tsx` e `InicioDoProjeto.tsx`.
- **Página do projeto** (`plataforma/MolduraDoProjeto.tsx`): um menu lateral só, no lugar de cinco ferramentas soltas:
  Resumo, Dados, Base técnica, Variáveis, Planejamento, Tarefas, Checklist, Conferência, Cálculos externos, Vínculos,
  Memorial e entrega, Revisões. Criar ou importar um projeto já abre essa página.
- **Endereço de uma parte:** `ferramenta:modulo/ferramenta/parte`. Em `registro.ts` a tela diz `doProjeto` (abre dentro da
  página) e `de` (parte de outra ferramenta). No passo a passo da estrutura a mesma tela abre sem o menu lateral.
- **Rascunho** (`stores/rascunhos.ts`): o que se digitou em Dados e no Memorial continua ali ao trocar de parte, com aviso
  do que falta gravar. Fica só na memória da aba.
- **Memorial e entrega** (`modules/documentacao`): registrar ali mesmo, um a um ou todos os que faltam; emissão fixa ao lado;
  os textos gravam sem emitir. A tela guarda o que fica **de fora** do memorial, para o cálculo novo entrar sozinho.
- **Conferência:** cada achado com categoria conhecida leva à parte onde se resolve (`ONDE_RESOLVER`).
- **Validação:** unidade 614 e telas 152, sem falha; tipos e build limpos; o servidor não mudou. Testes novos em `tests/unit/projetos.test.ts` e `tests/e2e/pagina-do-projeto.spec.ts`.
  Conferido no navegador em 1920×1080 e 2560×1440, claro e escuro.
- **No ar** em 23/12/2026: `main` e VPS no commit `ecacb08`, release `r1798064136445`.

### 11.52. Bibliotecas refeitas (23/12/2026)

- **Pedido do usuário:** Bibliotecas no mesmo estilo de Projetos e Documentação (11.51).
- **Moldura** (`plataforma/bibliotecas/Moldura.tsx`): menu lateral com as nove bibliotecas em três grupos, em todas elas;
  lista de um lado e ficha do outro (`ListaEFicha`). Os itens do menu são os mesmos da página do projeto (`ItemDoMenu`).
- **Entrada** (`InicioDasBibliotecas.tsx`): cartões com desenho (seis novos em `inicio/desenhos.tsx`) e uma busca só, que acha
  perfil, material, norma, bloco, modelo e capítulo do guia, e abre já no item.
- **Catálogos:** tabela inteira, com ordem por coluna (sem o valor fica no fim) e a ficha com o desenho ao lado. Alongamento 0
  no catálogo quer dizer "não informado" e aparece como traço.
- **Blocos e modelos** (`Blocos.tsx`): substitui `modules/library/Biblioteca.tsx`; o modelo pronto abre montado no projeto.
- **Normas, guia, conversor, materiais do projeto e assistente** na mesma moldura; as equivalências do conversor são
  clicáveis e as normas já vinculadas ao projeto vêm marcadas na lista.
- **Escolhas** (`stores/escolhas.ts`): busca, filtro e item aberto continuam ao trocar de biblioteca. Só na memória da aba.
- **Validação:** unidade 614 e telas 153, sem falha; tipos e build limpos; o servidor não mudou.
  Conferido no navegador em 1920×1080 (claro) e 2560×1440 (escuro).
- **No ar** em 23/12/2026: `main` e VPS no commit `1a611b5`, release `r1798068219925`.

### 11.53. Vento em estruturas abertas refeita (24/12/2026)

- **Origem:** rascunho de 14/12 que nunca foi gravado, refeito sobre a versão atual com o ok do usuário.
- **Tela** (`modules/cargas/Edicao.tsx` e `CentroDeCargas.tsx`): dados na ordem do original, perfis W, HP, I e U do
  catálogo para pilares e vigas, identificação, "O que esta página não faz" e abas por assunto (`Tabela.chave`).
- **Perfil escolhido** (`_geometria_vento`): o vento usa a maior medida no pilar e a altura na viga. A medida resultante
  fica gravada na geometria.
- **Origem das barras** (`origem_barras`): "modelo" ou "digitadas". Vazio, de cálculo antigo, segue a regra de antes: barras
  digitadas valem sobre o arquivo. Aceitar o esqueleto do projeto troca a origem para "modelo".
- **Memorial:** leva obra, TAG, responsável e data. As contas do núcleo não mudaram.
- **Validação:** servidor e núcleo 7.845 e unidade 614, sem falha; telas 153 de 154 na rodada completa. O teste da monovia
  (`barras-e-vigas.spec.ts`) falhou uma vez, com o clique em "Registrar no projeto" sem efeito logo depois de salvar, e
  passou em 4 repetições; causa não provada. Conferido em 1920×1080 e 2560×1440.
- **No ar** em 24/12/2026: `main` e VPS no commit `9f66461`, release `r1798146072891`. Conta da grade repetida no servidor: mesmos valores.

### 11.54. Vento em estruturas abertas: o que o vento vê e as barras do modelo (24/12/2026)

- **O que o vento vê** (`app/calculo/vento_barras.py`, `desenho_da_frente`): a vista de frente do original, com a área de
  sombra de cada barra, os reticulados e a proteção. Alterna com o 3D no centro e segue a "Direção mostrada".
- **Aba "Barras do modelo"** (`modules/cargas/BarrasDoModelo.tsx`): tira uma barra do vento ou troca perfil, medida ou
  direção da alma. Fica em `ajustes_barras`, pelo nome da barra; o esqueleto do projeto não muda. Mudança de barra que não
  existe mais no esqueleto não entra na conta e vira aviso.
- **Plano, CSV e memorial** usam as barras já mudadas; o memorial descreve as mudanças no campo "Barras".
- As coordenadas não se editam aqui: vêm do modelo. O núcleo não mudou.
- **Validação:** servidor e núcleo 7.850, unidade 614 e telas 154, sem falha. Conferido em 1920×1080 e 2560×1440 com o
  esqueleto da mesa.
- **No ar** em 24/12/2026: `main` e VPS no commit `4feb6ff`, release `r1798151816598`. Conta do pórtico de teste, com e sem uma
  barra, repetida no servidor: mesmos valores e mesmo desenho.

### 11.55. Telas que abrem calculadas, contenção lateral no padrão e entrada dos Montadores (24/12/2026)

- **Abrem calculadas** as 18 verificações da Estrutura metálica (`CentroDaVerificacao.tsx`), as 4 análises avançadas
  (`CentroDeAnalise.tsx`), o vento em edificações e a grade do vento aberto (`CentroDeCargas.tsx`). A conta refaz sozinha a
  cada mudança (500 ms), com o resultado anterior à vista. Salvar, Word e CSV só valem com o resultado em dia. A nota
  "Valores iniciais de exemplo" some quando algo muda.
- **Espera antes da primeira conta:** o modelo do projeto e os valores que outra tela mandou (`preenchimento.ts`), para não
  calcular com os iniciais e trocar em seguida.
- **Desenhos que faltavam:** a barra isolada mostra a seção e a ligação estrutural mostra os parafusos (figuras que o núcleo
  já tinha); a junta mecânica é desenhada na tela (`JuntaMecanica.tsx`).
- **Contenção lateral** (`CentroDaContencaoLateral.tsx`, `ContencaoDesenhada.tsx`): no padrão das outras, com desenho próprio
  para os quatro casos. O molde antigo `PaginaPadrao.tsx` saiu; as abas ficaram em `ResultadoPadrao.tsx` e servem também a
  forças localizadas, monovia, viga mista, aberturas na alma e terças.
- **Entrada dos Montadores** de fluidos, térmico e de processos (`PortaDoMontador.tsx`): cartões com desenho, os de fluidos
  por assunto; um clique abre o modelo, mesmo sem projeto. Desenhos em `desenhosDosModelos.tsx`: modelo novo do motor sem
  desenho cai num genérico.
- **Barra isolada:** com os esforços zerados a tela diz "Sem carga", e não mais "Atende 0 %"; reprovada pela esbeltez, diz
  "Esbeltez KL/r > 200" no lugar de "Critério governante ∞" (o nome da linha muda também no memorial).
- O núcleo e as contas não mudaram.
- **Validação:** servidor e núcleo 7.884, unidade 618, sem falha; telas 158 de 159 na rodada completa. O que falhou era teste novo,
  com expectativa errada (barra com esbeltez 203); corrigido, passou com os outros três do arquivo. Conferido em 1920×1080 e
  2560×1440, nos temas claro e escuro e em inglês.
- **No ar** em 24/12/2026: `main` e VPS no commit `f65833a`, release `r1798167160890`. Conta da barra isolada em três casos,
  repetida no servidor: mesmos valores.

### 11.56. Materiais do projeto, Cálculos externos, Configurações e Fórmulas recebidas refeitas (25/12/2026)

- **Materiais do projeto** (`plataforma/bibliotecas/MateriaisDoProjeto.tsx`): lista de um lado e ficha do outro, com as
  propriedades, a origem, o índice de rastreabilidade e o que falta para subir a confiança. O cadastro abre no lugar da ficha,
  em partes que fecham, e pode partir de uma referência do catálogo. Comparação de até 3 lado a lado, embaixo da lista.
- **Cálculos externos** (`plataforma/CalculosExternos.tsx`): mesma forma. O modelo só preenche as linhas enquanto nada foi
  digitado. A tela agora remove (a rota já existia); se o cálculo está no memorial, a pergunta avisa que ele sai de lá.
- **Peças comuns** em `plataforma/FichaDoCadastro.tsx`: grupos que fecham, pé de gravar sempre à vista e a pergunta antes de
  perder o que não foi gravado.
- **Configurações** (`settings/`): cópia dos projetos em palavras simples, dados técnicos fechados. A cópia do banco SQLite só
  aparece onde o servidor a oferece; o 403 da VPS não vira mais aviso vermelho.
- **Favoritos e "Seu nome"** não tinham efeito nenhum. Agora os favoritos aparecem na tela inicial (`inicio/pecas.tsx`,
  `Favoritas`) e o nome entra como responsável nos novos materiais e cálculos externos.
- **Fórmulas recebidas** (`formulas/formulas-de-artigos/Recebidas.tsx`): cartões com a fórmula escrita, por assunto, que abrem
  mesmo sem projeto. Sem nenhuma, a tela mostra em três passos como elas chegam.
- **Pedido sem resposta** (`services/api.ts`, `tentarDeNovo`): consulta ou conta que não teve resposta do servidor é pedida de
  novo até duas vezes, em todas as telas; o que o servidor recusou não. Gravações não se repetem. A mensagem do navegador
  ("Failed to fetch") virou texto claro, nos dois idiomas. Não use mais `retry: false` nas consultas: a regra é a do `App.tsx`.
- Servidor, núcleo e contas não mudaram.
- **Validação:** servidor e núcleo 7.884, unidade 621 e telas 164, sem falha. Na rodada anterior, a primeira conta da contenção
  lateral ficou sem resposta ("Failed to fetch", causa não provada); foi o que levou à regra acima, com teste que derruba o
  primeiro pedido. Conferido em 1920×1080 e 2560×1440, nos temas claro e escuro e em inglês.
- **No ar** em 25/12/2026: `main` e VPS no commit `18c6c64`, release `r1798201569014`. Textos novos conferidos nos arquivos servidos.

### 11.57. Estruturas: flambagem lateral e o que ficou sem conferir (26/12/2026)

- **Pedido do usuário:** os sete itens de engenharia da lista de 26/12, os cálculos novos e as engrenagens. Este é o primeiro.
- **O erro:** com a seção desenhada ou digitada a tela só conhecia A, I e W, e aprovava peça que flamba. A chapa de 20 × 100 mm com
  1,5 m e 60 kN de compressão dava U = 0,13; com a flambagem fora do plano dá 1,03.
- **Seção completa** (`app/calculo/conjuntos/complemento.py`, `ComplementoDaSecao`): inércia do outro eixo, área de cisalhamento,
  J, C_w, Z e a assimetria. Vem sozinha do catálogo e do desenho; na seção digitada, os campos ficam no inspetor
  ("Outro eixo, cortante e torção").
- **Flambagem lateral** (`lateral.py`): Anexo G da NBR 8800, sem coeficiente e com teto em S_y·W (regra da página). C_b sai do
  diagrama de momentos de cada trecho. Peças seguidas e alinhadas valem como uma barra só fora do plano; ponta solta é balanço.
- **"Travamento fora do plano"**, por peça: só as pontas (padrão), a peça inteira ou a cada N mm. No desenho aparece um ×.
- **O que não deu para conferir aparece**: "U ≥ 0,33" em roxo no desenho, a lista do que falta no inspetor e "Atende, em parte"
  no memorial. A sugestão de seção usa as mesmas contas.
- **Defeito do Studio corrigido:** seção gravada de novo com o mesmo nome mantinha as propriedades antigas até reiniciar o servidor.
  O carimbo dos catálogos do usuário entrou na chave da memória (`nucleo.marca_dos_catalogos`).
- **Limites:** a carga entra no centro de cisalhamento; não há flambagem local; cantoneira e Z não têm flambagem lateral.
- **Validação:** servidor e núcleo 7.917, unidade 627 e telas 165. Um teste do espelho no GitHub caiu na bateria
  por coincidência de porta local e passou sozinho três vezes. A conta bate com o Anexo G do núcleo (W, HP e U)
  e com o retângulo de Timoshenko. Conferido em 1920×1080 e 2560×1440, em português e inglês.

### 11.58. Motor de estabilidade a partir do esqueleto, ainda sem tela (26/12/2026)

- **Onde parou:** o usuário pediu para fechar o que estava feito e continuar depois. O motor dos itens 3, 6 e 9 do pedido de
  26/12 está pronto e testado, mas **nenhuma tela, rota ou etapa do passo a passo o usa ainda**. Nada mudou no programa em uso.
- **Pórtico espacial** (`app/calculo/barras3d.py`): rigidez direta com 6 graus por nó, ponta articulada, braço rígido, barras que
  se cruzam encostadas, carga no meio da barra e modos de vibração. Se algo se move sem resistência, a mensagem diz perto de
  que barras.
- **Esqueleto como pórtico** (`app/calculo/estabilidade/esqueleto.py`): acha quem encosta em quem, os apoios e as pontas
  articuladas. Seção do catálogo; sem perfil reconhecido, estimada pela área e pela caixa, com aviso.
- **Segunda ordem** (`andares.py`): B₂ por andar e direção (NBR 8800, 4.9.4 e D.2.3), com a classe de deslocabilidade e 80 % da
  rigidez na média. Mão-francesa não vale como contraventamento: a diagonal tem de vencer 40 % da altura do andar.
- **Forças nocionais** (`nocionais.py`): FN0, FN90, FN180 e FN270 como casos do plano, 0,3 % da carga de cálculo de cada nível,
  nunca somadas ao vento.
- **Deslocamentos em serviço** (`servico.py`): lateral de cada andar (total e entre pisos) e flecha das vigas. O apoio é achado
  pelas forças: pilar que passa embaixo, diagonal que empurra para cima ou viga em que ela descarrega. No balanço, mede-se a ponta
  em relação ao apoio e o vão do limite é o dobro dele.
- **Vibração** (`vibracao.py`): frequências, tipo de cada modo, forma e comparação com a rotação do equipamento (Anglo, 5.7).
- **Comparado com outro solver, ainda não com o SolidWorks:** o teste01, resolvido pelo solver dos testes do original e gravado
  no formato do SolidWorks, dá os mesmos momentos: até 4 % de diferença nas vigas e praticamente nenhuma nos pilares. Falta
  comparar com um estudo rodado de verdade; `servico.deslocamentos` devolve essa diferença (`conferencia`) em qualquer projeto
  com forças importadas.
- **Nos quatro esqueletos de teste** (peso próprio e 5 kN/m em toda viga, base engastada): B₂ de 1,058 (es_v2), 1,120 (esquemático,
  média deslocabilidade: em X só há mão-francesa), 1,015 (estrutura bruta) e 1,025 (simulador).
- **Decisão:** a flecha sai deste pórtico, e não da integração dos momentos do SolidWorks; um motor só, com a comparação à vista.
- **Limites:** sem a deformação do cortante; a variação de temperatura não entra nos deslocamentos; a base é engastada ou
  articulada, sem meio-termo.
- **Validação:** 66 testes novos, com contas fechadas (pórtico de livro, pilares em balanço, viga biapoiada, contínua e em
  balanço, massa sobre dois pilares) e os quatro esqueletos. A flecha fica a menos de 1 % da tabela e quase não muda ao dividir
  mais as barras. Servidor e núcleo 7.979, sem falha; depois dessa rodada só o motor mudou, e os testes dele passaram de novo.
  Unidade e telas não rodaram: nada da interface mudou.

**O que falta do pedido de 26/12, na ordem** (cada um com testes, matriz, documentação, commit e push):

1. **Telas do motor (itens 3, 6 e 9).** Três ferramentas no módulo `modelo`: `estabilidade_do_modelo`, `deslocamentos_do_modelo` e
   `vibracao_do_modelo`. As rotas de consulta são genéricas, não precisa de rota nova. Pontos de entrada: `schemas/modelo.py`
   (`Consulta`, `TIPOS_RESULTADO`, `NOMES`, `Opcoes`), `calculo/modelo.py` (`consultar`), `calculo/capacidades.py`,
   `modules/modelo/{modulo,sequencia}.py`; na tela, `modelo/{CentroDoModelo,modulo}.tsx`, `plataforma/projeto-consultas.ts` e
   `inicio/casas/Estruturas.tsx`.
   - Passo a passo: estabilidade entre o plano e o ensaio, e deslocamentos depois das barras, as duas obrigatórias e só no fluxo do
     SolidWorks; vibração opcional.
   - Forças nocionais: marca gravada no plano de cargas, com botão na tela dele. Sem esqueleto, aviso. Tirar os códigos FN da etapa
     do piso (`situacao_do_plano`).
   - B₂: botão que leva o maior valor aos parâmetros das barras, desligado acima de 1,40; aviso quando o B₂ gravado num tipo for
     menor que o calculado.
   - Forma deslocada animada em WebGL, uma peça só para as três telas, sobre `cena-3d/palco.ts`.
   - Frequência natural também em Estruturas 2D (`calculo/conjuntos/portico.py`).
2. **Tração sem seção líquida (item 5).** Lista das barras tracionadas com a A_e necessária (N·γ_a2/f_u) e a razão com A_g; a etapa
   das ligações deixa de ser opcional enquanto houver barra tracionada sem conferir.
3. **Ligações com os esforços do modelo (item 4).** Hoje só placa de base e emenda recebem (`calculo/ligacoes_metalicas.py`,
   `repasses`). Falta viga–pilar e diagonais, agrupando as ligações iguais.
4. **Chapa de nó pela NBR 8800 (item 7).** Versão nova em `app/calculo`; o núcleo só tem a do AISC 360-16.
5. **Efeito de alavanca nas Juntas aparafusadas** (`calculo/juntas/`; hoje é limitação declarada em
   `documentation/juntas_aparafusadas.md`).
6. **Engrenagens por AGMA ou ISO 6336**, conferidas com exemplos publicados; hoje há só o pré-dimensionamento.
7. **Encaixe de engrenagens animado:** uma engrenagem gira e o usuário encaixa outras nela, tudo girando junto, em duas vistas ao
   mesmo tempo (superior e frontal). Cada par pode abrir a verificação do item 6.

Fora do pedido: sismo (NBR 15421) e as melhorias da 1.0.

### 11.59. Estruturas: leitura com o mouse e gravação (28/12/2026)

- **Pedido:** o usuário não conseguia ler os esforços ao passar o mouse nos gráficos da peça e desconfiava da gravação em
  Estruturas. As duas queixas foram reproduzidas e medidas antes de corrigir.
- **Leitura com o mouse:** a caixa de valores aparecia em cima dos gráficos e empurrava o gráfico 96 px para fora do cursor, sem
  parar. Agora há uma linha fixa no alto do painel (`leitura-nos-graficos`), com os valores no ponto do cursor ou na seção
  fixada com o clique, e o valor do próprio gráfico sai ao lado do cursor. Vale também para a envoltória.
- **Gráfico constante** não marca mais máximo e mínimo em pontos quaisquer. No **corpo livre**, os valores e os momentos das
  pontas cabem no quadro e a seta sai da peça na ponta tracionada.
- **Gravação** (`conjuntos/lib/rascunho.ts`): Ctrl+S, o disquete do topo e Projeto → Salvar não faziam nada em Estruturas, e
  recarregar a página perdia a mudança sem aviso. Agora os três gravam, e a estrutura grava sozinha 2,5 s depois da última
  mudança, ao trocar de aba do navegador e ao sair da tela. Uma gravação de cada vez por documento; sem resposta do servidor,
  avisa e tenta de novo.
- **Duas janelas no mesmo documento:** a gravação ficava presa. Agora uma faixa pergunta: abrir a versão da outra janela ou ficar
  com esta.
- **Seção desenhada:** voltava sem chegar à peça se a página fosse recarregada antes de "Salvar e voltar". Corrigido.
- **Decisão:** a posição das cotas arrastadas fica guardada no navegador (`workspace.ts`), e não no documento, para que mover uma
  cota não crie versão nova nem deixe desatualizado um registro já feito.
- **Não mexido aqui:** Desenhar seção e Análise sobre desenho, corrigidas na 11.61. O mecanismo falso é o defeito 22, corrigido na 11.60.
- **Para quem testa:** servidor do Vite aberto há muito tempo, com arquivos trocados por baixo, pode servir duas cópias do mesmo
  módulo (`contexto.tsx` e `contexto.tsx?t=…`), e o vínculo com variáveis parece quebrado. Reinicie o servidor antes de
  procurar o defeito.
- **Validação:** 171 testes de tela (6 novos, que falham no código anterior) e 627 de unidade passam; tipos conferidos; fotos em
  1920×1080 (claro, português) e 2560×1440 (escuro, inglês). Numa rodada anterior o teste da volta da seção falhou uma vez: a seção foi
  gravada no projeto, mas não entrou no catálogo, e a causa não foi achada. Não se repetiu nas 79 execuções seguintes, nem em
  1.154 gravações seguidas no catálogo. Os testes do servidor não rodaram: nada dele mudou.

### 11.60. Mecanismo falso em Estruturas corrigido (defeito 22, 28/12/2026)

- **Pedido:** o usuário autorizou a correção do defeito 22 e a publicação na VPS.
- **O que mudou** (`app/calculo/conjuntos/portico.py`): a divisão da peça que cai a menos de 5 % do trecho de um nó ou de uma carga
  não entra (`FOLGA_DA_DIVISAO`), e o ponto de cálculo só nasce depois de juntados os que coincidem. Nenhum critério mudou: o limite
  que separa estrutura estável de mecanismo continua 1e-10.
- **Medido:** na mesa com a escora deslizando, 26 avisos falsos viram 6. Em 1.190 estruturas sorteadas com nós e cargas de propósito
  perto das divisões, 398 viram 16, nenhum mecanismo de verdade se perde, e os resultados que já saíam ficam iguais (esforços a
  menos de 1 parte em 1 milhão, flecha até 0,03 %).
- **O que sobra:** carga a menos de uns 2 mm de um nó, peça de poucos milímetros e barra muito esbelta. Resolver isso pede mudar o
  limite de 1e-10, que é critério: só com nova autorização.
- **Testes:** 14 novos em `test_portico.py`, com as reações da mesa conferidas por uma conta à mão; 12 falham no motor antigo.
- **Validação:** servidor 2.117 e núcleo 5.882, sem falha; as 74 telas que usam o pórtico passam (a bateria
  inteira, 171, tinha passado horas antes, sem esta correção); Ruff e mypy limpos.
- **No ar** em 28/12/2026: VPS no commit `757f606`, release `r1798474554873`, com as seções 11.57 a 11.60 (a versão anterior era
  `18c6c64`, de 25/12). A mesa resolvida no próprio servidor, em 819, 936, 1052, 1060 e 1070 mm, dá as mesmas reações; 2 projetos e
  13 documentos no banco; sem erro no registro do serviço. O `main` recebeu o mesmo código no mesmo dia.

### 11.61. Gravação em Desenhar seção e Análise sobre desenho; apoio distribuído rígido (28/12/2026)

- **Pedido:** corrigir a gravação nas duas telas e dar ao apoio distribuído a opção de ser rígido, e não só mola.
- **Gravação comum às três telas** (`services/rascunho.ts` e `components/Gravacao.tsx`): o que era só de Estruturas virou uma peça
  só. Desenhar seção e Análise sobre desenho agora gravam sozinhas, com Ctrl+S, pelo disquete e pelo menu, ao sair da tela, e
  perguntam quando outra janela gravou antes. Só abrir o documento não grava nem cria versão. Tela nova com rascunho: descrever
  o documento num `TipoDeRascunho` e usar `useGravacao` e `AvisoDaGravacao`.
- **Salvar e voltar:** a versão do vínculo e o desenho que vai para o catálogo são os da mesma gravação. Levar os números do
  Montador para a análise grava antes o que faltava nela, em vez de recusar.
- **Apoio rígido, primeira versão (trocada na 11.62)** (`rigido` e `desliza` em `ApoioDistribuido`; documentos antigos continuam elásticos): o trecho não se desloca
  nem gira, por multiplicadores em todos os nós de cálculo dele, e não por um k enorme. Nó já preso por outro apoio não é preso de
  novo. A carga distribuída sobre o trecho volta ali mesmo, por metro; o resto entra em pontos (`concentradas`): nas bordas e sob
  as cargas de dentro. Entra na flambagem, na 2ª ordem, nas combinações, na consulta da seção, no memorial e nos desenhos.
- **Limites, ditos na tela e no memorial:** segura nos dois sentidos (não descola) e não dá pressão de contato, porque a reação do
  modelo se concentra na borda.
- **Validação:** 21 testes novos do motor por contas à mão (balanço, biengastada, coluna de Euler, 2ª ordem) e 1 do memorial;
  6 de tela da gravação e 1 do apoio rígido. Fotos em 1920×1080 e 2560×1440 (escuro, português).
- **Baterias:** servidor 2.139, núcleo 5.882, unidade 627; nas telas, só os arquivos que usam o que mudou, não a bateria inteira.
- **No ar** em 28/12/2026: VPS no commit `22e7684`, release `r1798476856982`; `main` com o mesmo código. Conferido no servidor: balanço
  de 2 m com 10 kN dá 10 kN e 20 kN·m na borda do apoio rígido; 2 projetos e 13 documentos no banco; sem erro no registro.

### 11.62. Apoio rígido com a reação espalhada, alças do apoio e ortogonal na barra inclinada (28/12/2026)

- **Pedido:** a reação do rígido "não está correta, o elástico está"; faltavam pontos para arrastar o apoio; a peça vertical até uma
  barra inclinada não saía reta, nem com o ortogonal.
- **Apoio rígido, critério novo:** a reação varia em linha reta no trecho, q = R/L ± 6·M/L² nas bordas. A primeira versão prendia
  todos os pontos do trecho e juntava a reação na borda, em força e momento. Agora são três restrições por apoio (`_restricoes`):
  ∫v ds = 0, ∫v·(s − meio) ds = 0 e, se não desliza, ∫u ds = 0; os multiplicadores são a própria reação por mm
  (`reacao_dos_rigidos`). Sumiram `concentradas` e tudo que era especial do rígido em `estrutura.py`, no memorial e na tela; a
  pressão com a largura de contato e o aviso de que a reação troca de sentido passam a valer também para ele.
- **Conferido** no caso do usuário (365 mm, apoio de 5 a 145, 50 kN a 15° em 340): 3.573 e −4.263 kN/m, igual à conta à mão; o
  elástico com k = 1.000 dá 3.557 e −4.288. Com a peça muito firme os dois coincidem (teste).
- **Limite:** peça comprida e flexível no trecho junta a reação perto das cargas, e a reta não mostra isso: usar o elástico. Está no
  painel e no memorial. Dois rígidos no mesmo trecho pedem para apagar um.
- **Alças:** com o apoio escolhido, arrastar uma ponta muda o começo ou o fim, e arrastar o corpo leva o trecho inteiro
  (`arrastarTrecho`: de 10 em 10 mm, com encaixe em nó, carga e ponta da peça). Vale para o elástico também.
- **Ortogonal:** perto de uma peça, o encaixe é o ponto em que a vertical ou a horizontal a cruza (`cruzamentoPerto`), e o mesmo no
  ângulo polar. Antes o ortogonal ignorava as peças, e sem ele o encaixe ia de 10 em 10 mm na barra. Sem o ortogonal, a reta do
  início também vale quando está perto. O ortogonal passou a valer ao arrastar um nó, em relação à outra ponta da peça, e o nó
  arrastado não encaixa mais na própria posição antiga (correção de menos de 12 px era impossível).
- **Achado, não corrigido:** defeito 23, base elástica macia em peça curta e robusta acusada de mecanismo.
- **Validação:** servidor 2.141, núcleo 5.882 e unidade 635; nas telas, os 37 testes dos arquivos que usam Estruturas (2 novos ou
  refeitos), não a bateria inteira. Na primeira rodada do servidor falhou `test_forcas_nocionais_nos_esqueletos[es_v2]`, com os testes de
  tela rodando ao mesmo tempo; a mensagem não foi guardada, ele não usa este motor e passou sozinho e na bateria repetida. Fotos em
  1920×1080 e 2560×1440, em português.
- **No ar** em 28/12/2026, com o ok do usuário: VPS no commit `0ee8367`, release `r1798480211809`; `main` com o mesmo código.
  Conferido no servidor: o caso do usuário dá 3.573 e −4.263 kN/m; 2 projetos e 13 documentos no banco; sem erro no registro.

### 11.63. GB CAD: desenho 3D paramétrico e simulação, começo (30/12/2026)

- **Pedido:** fazer o projeto inteiro numa seção nova do programa, chamada **GB CAD**. O plano aprovado, com a pesquisa, as provas,
  as etapas e a ordem de execução, está em [`documentation/plano_gb_cad.md`](documentation/plano_gb_cad.md).
- **É 3D por decisão do usuário** (exceção à regra 9 do §1). O Montador e Estruturas continuam 2D, e a Análise de peças continua
  para os estudos do SolidWorks.
- **Ramo:** `claude/gb-cad`, a partir de `a013855`. A VPS só com o "sim" dele em cada publicação.
- **Pausado enquanto isso:** o pedido de engenharia de 26/12 (11.58).
- **Prova 1 (motor de desenho):** relatório em [`experimentos/gbcad/prova1/RELATORIO.md`](experimentos/gbcad/prova1/RELATORIO.md).
  Fechada: motor **occt-wasm** direto, com a nossa árvore: nenhuma face trocada em silêncio em 212, nomes iguais no OpenCASCADE 7.8.1 e no
  8.0.1, e 50 operações refeitas em 0,70 s.
- **Prova 2 (cadeia):** relatório em [`experimentos/gbcad/prova2/RELATORIO.md`](experimentos/gbcad/prova2/RELATORIO.md). STEP → Netgen →
  CalculiX → Bancada funciona e bate com a conta fechada (deslocamento até 0,8 %, tensão até 2,6 %), e o nome da face chega à malha nas
  96 peças. **Falta** comparar com o SolidWorks: depende de um STEP do usuário com o estudo linear.
- **Prova 3 (tamanho):** só começada, em [`experimentos/gbcad/prova3/RELATORIO.md`](experimentos/gbcad/prova3/RELATORIO.md). O PC estava
  em uso, com 2,4 GB livres.
- **Seção GB CAD (passo 3):** área própria na tela de entrada, com a lista das peças em cartões com foto, e a tela de desenho
  (esboço, extrusão, corte e importar STEP, com gravação).
  - Servidor: `backend/app/modules/gbcad/` (rotas em `/api/v1/gbcad`), `app/calculo/gbcad/` e `app/schemas/gbcad.py`. Guarda só as
    operações, a foto e as medidas; o STEP importado fica no projeto como arquivo, até 20 MB.
  - Tela: `frontend/src/modules/gbcad/`. A peça se refaz no navegador, num Worker (`motor/trabalhador.ts`), com o `.wasm` separado e as
    licenças em `frontend/public/licencas/occt-wasm/`. `Desenho.tsx` é a tela, `Operacoes.tsx` a coluna da esquerda.
  - Nome de operação nunca se repete (`proxima` só cresce, mesmo no desfazer): o nome das faces depende dele.
  - **Pendente:** o editor de esboço (`secao/prancheta/esboco.js`, gerado do original) só existe em português, aqui e em Desenhar
    seção. Trocar o STEP por uma revisão, com a sugestão de pares da prova 1, fica para o passo 5.
- **Ponto de parada:** o usuário testa a seção; depois, passo 4 (primeira simulação) e a prova 3 no PC com pelo menos 10 GB livres. Do usuário: o STEP com estudo linear (prova 2) e os núcleos e a
  memória da VPS (prova 3).
