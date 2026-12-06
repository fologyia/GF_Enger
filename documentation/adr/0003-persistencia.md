# ADR 0003 — Persistência

Estado: implementado. Usar SQLAlchemy e Alembic, SQLite por padrão e PostgreSQL por configuração. Documentos possuem versão e revisões. Essa escolha permite operar localmente e evoluir o esquema, exigindo testes de migração e concorrência.

## Adendo (06/12/2026): sem migração antes da 1.0

Por decisão do usuário, até a versão estável 1.0 os dados do Studio não precisam ser preservados.
A estrutura das tabelas e dos documentos muda sem migração. No SQLite local, `criar_tabelas()`
compara a assinatura das tabelas com `esquema.txt`; se ela mudou, guarda o banco antigo em
`descartados/` e começa um novo. As migrações do Alembic existentes ficam como histórico, e as
novas não são escritas. Na 1.0 volta a exigência de migração com testes.
