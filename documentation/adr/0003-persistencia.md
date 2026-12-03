# ADR 0003 — Persistência

Estado: implementado. Usar SQLAlchemy e Alembic, SQLite por padrão e PostgreSQL por configuração. Documentos possuem versão e revisões. Essa escolha permite operar localmente e evoluir o esquema, exigindo testes de migração e concorrência.
