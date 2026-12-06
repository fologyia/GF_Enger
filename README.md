# GBEnger Studio

Plataforma web de engenharia que sucede o GBEnger (Streamlit). Frontend React + TypeScript,
backend FastAPI sobre o núcleo de cálculo original do GBEnger, copiado sem alteração
(`backend/core`, verificado por `migration/verificar_nucleo.py`).

Módulos desta fase:
- **Montador de fórmulas** — em uso;
- **Análise sobre desenho** — em migração;
- **Desenhar seção** — em migração.

## Abrir o programa (Windows)

Dê dois cliques em **`GBEnger Studio.bat`**, na pasta do repositório. O programa abre no
navegador, em http://127.0.0.1:8765. Para encerrar, feche a janela preta.

- **Primeira vez:** ele instala o `uv` (o Python do programa), se faltar, e monta a tela. Isso
  leva alguns minutos. A montagem precisa do Node.js LTS (https://nodejs.org).
- **Depois de um `git pull`:** ele monta a tela de novo, sozinho.
- **Atalho:** na primeira vez, ele cria o atalho "GBEnger Studio" na área de trabalho. Depois,
  abra o programa por ele.
- **Onde ficam os projetos:** `%LOCALAPPDATA%\GBEngerStudio`. Até a versão 1.0, quando a
  estrutura do banco muda, o programa começa vazio e o banco antigo fica em `descartados\`.

## Rodar

Pré-requisitos: Python 3.12, [uv](https://docs.astral.sh/uv/), Node 20+ e pnpm.

```bash
cd backend && uv sync && uv run uvicorn app.main:app --reload --port 8000
cd frontend && pnpm install && pnpm dev   # http://localhost:5173
```

No Windows: `.\scripts\dev.ps1`.

## Continuar o desenvolvimento

O estado atual, as regras, o mapa do código e os próximos passos estão em
[CONTINUACAO.md](CONTINUACAO.md).
O diagnóstico e os registros de arquitetura estão em [documentation/](documentation/01_diagnostico.md);
a [matriz de equivalência](documentation/matriz_equivalencia.csv) relaciona o progresso aos testes.
