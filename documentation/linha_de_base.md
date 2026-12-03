# Linha de base

O arquivo [CONTINUACAO.md](../CONTINUACAO.md) registra, para 02/12/2026, 9.366 testes aprovados e quatro pulados no original; 5.707 testes copiados aprovados; 29 referências do Montador e 192 testes de frontend. Esses números são históricos informados pelo documento de transferência, não uma nova execução desta documentação.

Comandos reproduzíveis no Windows, a partir da raiz:

```powershell
python migration/verificar_nucleo.py
python scripts/conferir_matriz.py
cd backend
uv run pytest -n 4
uv run ruff check app tests_studio
uv run mypy
cd ../frontend
pnpm typecheck
pnpm test
pnpm build
```

Para gerar novas referências é necessário obter o original no commit registrado e seguir `migration/gerar_referencias.py` e o arquivo de continuação.
