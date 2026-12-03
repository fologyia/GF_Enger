# GBEnger Studio — plano de continuação (para quem assumir o trabalho)

Este documento basta para outra pessoa ou IA continuar a migração sem o histórico da conversa
original. Leia inteiro antes de mexer no código.

## 1. Objetivo e premissas

O GBEnger atual (repositório `fologyia/engenering`, app Streamlit "Mecânica Toolkit") está sendo
reconstruído como **GBEnger Studio**: frontend React + backend FastAPI, num único aplicativo, com
três módulos nesta primeira fase: **Montador de fórmulas**, **Análise sobre desenho** e
**Desenhar seção**. A especificação completa é o "Prompt mestre" do usuário. As seções 3 a 36
desse prompt continuam valendo.

Regras que não se negociam:

1. **O núcleo de cálculo é copiado, não reescrito.** `backend/core/` é a cópia literal do
   `core/` original no commit `7d2e5b2501085922a081d5362ef094468a81dfd0`. **Não edite nada em
   `backend/core/`**. `migration/verificar_nucleo.py` acusa qualquer alteração.
2. **O programa antigo é o oráculo.** Uma funcionalidade só conta como "migrada" quando há um teste
   que compara o Studio com o resultado do programa original.
3. **Defeitos de engenharia são registrados, não corrigidos.** Nenhum critério ou cálculo muda sem
   autorização do usuário. A lista de defeitos já achados está na seção 7.
4. **Nada de tela sem comportamento.** Botão sem efeito, resultado fixo ou gráfico simulado não
   contam como entrega.
5. Textos da interface em **pt-BR**. Nomes de domínio iguais aos do núcleo (`nos`, `fios`,
   `valores`, `alvo`, `adotado`, `origens`, `casos`).
6. O usuário trabalha no **Windows**: toda instrução de execução precisa funcionar lá.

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
| Montador no navegador | Itens da etapa E4 implementados; ver a matriz de equivalência | eixo dá d ≥ 41,48 mm nos testes da API e do navegador |
| Paridade JS↔Python | leitura de números (45 casos do original) e regra de ligação (todos os pares) | `pnpm test` (192 testes) |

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
```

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

## 7. Defeitos achados no original (registrar, NÃO corrigir sem autorização)

1. O cache de "O que mais pesa" (`_pesos`, em `montador_ui.py:2737`) ignora os casos de carga.
2. O `lru_cache` de `mt.montar` não vê catálogos de material ou seção editados em execução.
   Num servidor de longa duração isso pesa mais.
3. Blocos registrados só por import lateral (`core.montador_modelos`).
4. Nomes de condição repetidos se fundem em dicionários (`ms.pesos`, `_usos`).
5. O limite de 12 casos significa 12 linhas extras (13 casos), e as linhas a mais caem sem aviso.
6. `ler_documento` descarta um adotado negativo, mesmo em letras com sinal.
7. Na Análise sobre desenho:
   - coordenadas em pixel e em mm se misturam quando o fundo troca;
   - há uma corrida de `versao` entre o Python e o JS;
   - não dá para escolher camadas do DXF, mas o limite de 600 curvas existe.
8. No Desenhar seção, `docs/desenhar_secao.md` diz que a página usa Green, mas os cartões e o
   catálogo usam o motor de malha.

## 8. Próximos passos, em ordem (cada um termina com testes, commit e push)

No Windows, `.gitattributes` preserva os bytes dos arquivos do manifesto; em checkouts antigos
com CRLF pode ser necessário restaurá-los a partir do Git antes de verificar os hashes.
Os cenários E2E da etapa 3 usam servidores próprios e banco temporário; execute
`cd frontend` e `pnpm e2e` após instalar as dependências e o Chromium do Playwright.

1. **Documentação da etapa 1** (implementada), em `documentation/`:
   - `01_diagnostico.md`, `02_mapa_dependencias.md` (dados em `migration/manifesto_nucleo.json`)
     e `03_inventario.md`;
   - `matriz_equivalencia.csv` com IDs MF/AD/DS/IN, mais `scripts/conferir_matriz.py`: uma linha
     "migrado" exige testes que existem;
   - ADRs 0001 a 0005: cópia do núcleo, unidades sem pint, persistência, editores legados por
     ponte, Plotly;
   - `defeitos_encontrados.md` (a seção 7 acima), `riscos.md` e `linha_de_base.md`.
2. **CI** (implementada e validada no GitHub Actions) (`.github/workflows/ci.yml`):
   - backend: ruff, mypy, pytest e `verificar_nucleo.py`;
   - frontend: typecheck, test e build.
   - navegador: cenários Playwright com Chromium.
3. **E2E Playwright** (implementado em `frontend/tests/e2e`). Use `@playwright/test` 1.63.0 e o Chromium já
   instalado. Cenários:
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
     e resposta por caso. Para regerar a referência de `_casos_de_carga`, rode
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
5. **Análise sobre desenho (E5, implementada).**
   - A ponte React hospeda a prancheta original com `data`, `setTriggerValue` e `parentElement`.
     A API usa `core/analise_desenho.py` para importar fundos, calcular marcas e gerar o Word.
     A análise é salva como documento do projeto, com o fundo, a escala e as marcas.
   - Para regerar as referências de análise, use `migration/gerar_referencias.py
     --origem <clone> --analise-desenho` no ambiente original.
6. **Desenhar seção (E6).**
   - As referências dos 17 modelos já foram extraídas do original com
     `migration/gerar_referencias.py --origem <clone> --secoes`. O teste de referência distingue
     as propriedades exatas das propriedades calculadas por malha.
   - Faça a ponte para `components/esboco/*.js`; o `solver.js` não muda, e a paridade fica no
     Vitest.
   - API sobre `core/esboco*.py` e `core/secao_desenhada.py`, mostrando qual motor gerou cada
     valor.
   - Inclua os 17 modelos, o DXF, o catálogo e os mapas de tensão.
7. **Integração (E7).**
   - Referências dinâmicas entre documentos: seção → Montador (`montador_secoes.desenhada`) e
     desenho ↔ Montador.
   - Marcar desatualizado, revisões e memorial.
8. **Refinamento (E8):** medições de desempenho, acessibilidade e implantação.

Ficam fora do escopo por enquanto: os demais módulos do GBEnger (fluidos, térmico, estruturas
etc.). O núcleo deles já tem parte copiada, mas não implemente as telas.
