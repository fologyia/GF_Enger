# ADR 0011 — Tela de entrada e áreas de trabalho

Estado: decidido e implementado em 22/12/2026, com imagens aprovadas pelo usuário antes do código.

## Contexto

O programa abria direto em Engenharia, com dez módulos no trilho e duas barras no alto. Com Fórmulas à
parte e os Cálculos chegando, o usuário pediu "um menu anterior ao programa", dividido em retângulos.

## Decisão

- **O programa sempre começa pela tela de entrada**, com um retângulo por área: Estruturas metálicas,
  Elementos de máquinas, Análise de peças (ADR 0013), GB CAD, Fluidos e térmica, Fórmulas e Cálculos. Em cima, os últimos
  documentos, com Atende ou Não atende.
- **A área é do módulo.** Cada `modulo.py` diz em `areas` onde aparece; um módulo pode estar em mais de
  uma (Análises avançadas está em Estruturas e em Máquinas). Uma área sem módulo no catálogo não
  aparece. O trilho mostra só os módulos da área; a busca procura em tudo e troca de área sozinha.
- **A primeira tela da área abre a ferramenta com um clique**: as mais usadas em cartões e todas em
  colunas. "Mais usadas" conta neste navegador; antes de haver uso, valem as de sempre (`areas.ts`).
- **Análise de peças e Estruturas metálicas começam pelos trabalhos guardados**, em cartões com foto
  (`CartaoComFoto`), do último mexido para o primeiro, com o lugar de soltar os arquivos do SolidWorks em cima.
  Em Estruturas o cartão é o projeto: a foto sai do 3D da própria estrutura, pintada pelo aproveitamento quando as
  barras estão verificadas. Quem segue o passo a passo mostra as etapas feitas e a próxima; quem só tem um
  cálculo avulso volta para ele. "Continuar" fica nas outras áreas e na entrada.
- **Uma barra só no alto**: Início, área (com a troca ali mesmo), menus, projeto aberto, busca, tema,
  configurações e conta. Projetos, Bibliotecas e Documentação servem a todas e ficam no menu da área.
- **A tela vai no endereço** (`#area:maquinas`, `#ferramenta:metalica/viga_de_piso`, `#formula:<doc>`).
  Sem nada depois do endereço, abre a entrada. F5 fica na tela, e o Voltar do navegador volta de tela.
- **Continuar vem dos registros**: `GET /api/v1/platform/recent` junta documento, projeto, módulo e o
  veredito do registro. Não há tabela nova.

## Consequências

- Área nova: um item em `AREAS` (`frontend/src/modules/inicio/areas.ts`), o texto nos dois idiomas, o
  desenho grande e a primeira tela em `CASAS`.
- Os testes de navegador começam em `/#overview` e trocam de área por `tests/e2e/ajudas.ts`.
- As datas passaram a sair do servidor com o fuso (`app/schemas/tempo.py`). O SQLite as devolve sem ele,
  e a tela mostrava os documentos três horas adiantados.
