"""Add operators.extra_roles so one person can hold several of operator/supervisor/quality_inspector.

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Create Date: 2026-12-04 11:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = "c9d0e1f2a3b4"
down_revision = "b8c9d0e1f2a3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("operators", sa.Column("extra_roles", sa.String(100), nullable=True))


def downgrade() -> None:
    op.drop_column("operators", "extra_roles")
