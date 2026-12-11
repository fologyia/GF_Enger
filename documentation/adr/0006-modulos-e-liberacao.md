# ADR 0006 — Módulos, liberação por conta e contas por pessoa

Estado: decidido em 11/12/2026; implementação nas frentes A1, A2 e A3 de
`documentation/plano_de_modulos.md`.

## Contexto

O usuário quer poder liberar um módulo para uma pessoa e bloquear para outra. No começo, tudo fica
liberado para todos.

Hoje o trilho é uma lista fixa em `frontend/src/layouts/Estacao.tsx` e as rotas são fixas em
`backend/app/main.py`. A VPS usa uma senha única em Basic (`scripts/servir_online.py`), e o
original tinha só uma senha opcional (`core/acesso.py`).

## Decisão

- **Unidades:** o site se divide em plataforma (sempre liberada) e módulos (unidade de liberação).
- **Catálogo:** cada módulo declara um manifesto (id estável, títulos em pt-BR e inglês, ferramentas, prefixo da API, dados que lê). O servidor serve o catálogo em `GET /api/v1/platform/modules`, que é a única fonte da navegação.
- **Liberação no servidor:** toda rota de módulo exige `exigir_modulo("<id>")` e responde 403 com o motivo. A tela só reflete esse estado (cadeado, atalhos desligados).
- **Política inicial:** "todos" (tudo liberado). "Por conta" é configuração do administrador.
- **Bloqueio:** não apaga nem esconde dados. Documentos, registros e memoriais continuam no projeto.
- **Contas:**
  - uma por pessoa, com e-mail e senha (`hashlib.scrypt`) e papel `admin` ou `usuario`;
  - sessão por cookie HttpOnly, Secure e SameSite=Strict, com o token guardado com hash;
  - o uso local entra numa conta local `admin`.
- **Projetos por dono:** cada conta vê os seus e o administrador vê todos. Compartilhar fica para depois.

## Alternativas descartadas

- **Senha única com licença da instalação:** não permite liberar para uma pessoa só.
- **Esconder na tela sem barrar no servidor:** a API continuaria aberta para quem não tem o módulo.

## Consequências

- O banco ganha `usuarios`, `liberacoes`, `sessoes` e `projetos.dono_id`. Pela regra 8, antes da 1.0 o banco de estrutura antiga é descartado; antes do deploy, exportar os projetos da VPS (`projeto/v1`) e importá-los na conta de administrador.
- A primeira conta de administrador da VPS é criada pelo usuário com `scripts/criar_conta.py`.
- Um módulo novo entra sem editar `main.py` nem `Estacao.tsx` (descoberta automática).
