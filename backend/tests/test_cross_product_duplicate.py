"""Scanning an existing work order at an already-scanned stage with a different
product selected must hit the normal duplicate check (409), not fall through to
the uq_work_order_stage IntegrityError path."""
import os
import uuid

os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test")

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.database import Base
from src.models import Operator, ProductionStage, Product, ScanRecord, WorkOrder
from src.schemas.scan import ScanRequest
from src.services import serial_number
from src.services.scan import process_scan

GOOD = "INNOT IND 0038219 TLC:305-4726-REVD"


def test_cross_product_rescan_hits_duplicate_check(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    # Real generator takes a Postgres advisory lock; SQLite can't.
    monkeypatch.setattr(serial_number, "generate_serial_number", lambda _db: 1)

    op = Operator(id=uuid.uuid4(), username="op", password_hash="x", full_name="Op", role="operator")
    qi = Operator(id=uuid.uuid4(), username="qi", password_hash="x", full_name="QI", role="quality_inspector")
    stage = ProductionStage(id=uuid.uuid4(), stage_name="Cutting", stage_sequence=1)
    product_a = Product(id=uuid.uuid4(), product_code="A", product_name="A", is_active=True, target_status="not_set")
    product_b = Product(id=uuid.uuid4(), product_code="B", product_name="B", is_active=False, target_status="not_set")
    db.add_all([op, qi, stage, product_a, product_b])
    db.commit()

    def scan(product):
        return process_scan(db, ScanRequest(
            barcode=GOOD, stage_id=stage.id, operator_id=op.id,
            quality_inspector_id=qi.id, product_id=product.id,
        ))

    scan(product_a)

    # The IntegrityError path would roll back the session; make sure it is never reached.
    def no_rollback():
        raise AssertionError("IntegrityError path reached: duplicate check was bypassed")
    monkeypatch.setattr(db, "rollback", no_rollback)

    with pytest.raises(HTTPException) as e:
        scan(product_b)
    assert e.value.status_code == 409
    # Message from the duplicate check itself (the IntegrityError path says "is already scanned").
    assert e.value.detail.startswith(f"Work order '{GOOD}' was already scanned at this stage on ")
    assert db.query(WorkOrder).count() == 1
    assert db.query(ScanRecord).count() == 1
