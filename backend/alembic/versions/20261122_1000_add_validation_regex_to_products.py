"""Add products.validation_regex for work order code format validation.

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-11-22 10:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = "a7b8c9d0e1f2"
down_revision = "f6a7b8c9d0e1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("validation_regex", sa.String(255), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "validation_regex")
