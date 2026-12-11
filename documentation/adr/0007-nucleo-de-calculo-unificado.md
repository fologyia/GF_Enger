# ADR 0007 — Núcleo de cálculo unificado

Estado: decidido em 11/12/2026; implementação na frente N de `documentation/plano_de_modulos.md`.

## Contexto

O usuário pediu que toda a parte de cálculo fique num só lugar, atendendo todos os módulos conforme
a necessidade.

No original, a conta já está quase toda em `core/` (nos componentes de tela sobram cerca de 1,9 mil
linhas, quase todas de figuras). No Studio, cerca de 8 mil linhas de conta e adaptação ficaram em
`backend/app/modules`:
- `conjuntos/portico`, `equilibrio`, `trajetoria`, `fisica`;
- `estrutura.py`, `vigas.py`, `secoes.py`;
- `formulas/sessao.py`.

## Decisão

- **Duas partes:** o Núcleo de cálculo é `backend/core/` (o original, literal e sem edição) mais `backend/app/calculo/` (o núcleo do Studio).
- **O que muda de lugar:** o cálculo próprio do Studio vai para `app/calculo/`. Os módulos (`app/modules/<id>/`) ficam com rotas, documentos e orquestração, sem conta.
- **Capacidades:** cada cálculo é uma capacidade registrada (id, versão, método, normas, entradas e saídas com unidade, módulos que a usam). Uma capacidade comum é escrita uma vez.
- **Execução única:** trava, subprocesso, cache pelo hash e cancelamento ficam no Núcleo.
- **Registro técnico:** toda avaliação que vai para memorial gera o registro técnico v2 do original (`technical_records`). Ele alimenta o memorial, a validação e os vínculos.
- **Teste de imports:** só `app/calculo` importa `core`, e um módulo importa só `app/calculo` e a plataforma.

## Consequências

- **Mudança só de lugar:** mover o cálculo atual não muda nenhum número. A suíte inteira guarda a mudança.
- **Sem duplicação:** fadiga, sensibilidade, seções, combinações, flambagem e pórtico plano servem vários módulos sem cópia.
- **`backend/core/` continua intocado:** só cresce, com `migration/copiar_nucleo.py`.
