"""Add scan_records.original_scanned_code for collapsed-repeat auto-correction audit.

Revision ID: d2e3f4a5b6c7
Revises: c9d0e1f2a3b4
Create Date: 2026-12-04 12:31:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = "d2e3f4a5b6c7"
down_revision = "c9d0e1f2a3b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("scan_records", sa.Column("original_scanned_code", sa.String(60), nullable=True))


def downgrade() -> None:
    op.drop_column("scan_records", "original_scanned_code")
