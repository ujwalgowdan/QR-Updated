"""Re-sequence product stages by OPN number ascending.

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
"""
import re
from alembic import op
import sqlalchemy as sa

revision = "b8c9d0e1f2a3"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def _opn(name):
    m = re.match(r"\s*OPN\s*(\d+)", name or "", re.IGNORECASE)
    return int(m.group(1)) if m else None


def upgrade():
    conn = op.get_bind()
    rows = conn.execute(sa.text(
        "SELECT ps.id, ps.product_id, ps.sequence, s.stage_name "
        "FROM product_stages ps JOIN production_stages s ON s.id = ps.stage_id"
    )).fetchall()
    by_product = {}
    for r in rows:
        by_product.setdefault(r.product_id, []).append(r)
    for items in by_product.values():
        items.sort(key=lambda r: (_opn(r.stage_name) is None, _opn(r.stage_name) or 0, r.sequence))
        for i, r in enumerate(items, start=1):
            conn.execute(sa.text("UPDATE product_stages SET sequence = :s WHERE id = :id"), {"s": i, "id": r.id})


def downgrade():
    pass  # previous custom order is not recoverable
