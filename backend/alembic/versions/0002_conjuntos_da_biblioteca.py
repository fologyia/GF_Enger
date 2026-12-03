"""Versões de conjuntos reutilizáveis do Montador."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "conjuntos_da_biblioteca",
        sa.Column("dominio", sa.String(50), primary_key=True),
        sa.Column("nome", sa.String(200), primary_key=True),
        sa.Column("versao", sa.Integer(), primary_key=True),
        sa.Column("grafo", sa.JSON(), nullable=False),
        sa.Column("portas", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("conjuntos_da_biblioteca")
