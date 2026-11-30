"""process_scan must reject a stage that isn't assigned to the resolved product,
unless the product has no stages configured at all (backward compatibility)."""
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
from src.models import Operator, ProductionStage, Product, ProductStage, ScanRecord, WorkOrder
from src.schemas.scan import ScanRequest
from src.services import serial_number
from src.services.scan import process_scan

GOOD = "INNOT IND 0038219 TLC:305-4726-REVD"


@pytest.fixture
def ctx(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    # Real generator takes a Postgres advisory lock; SQLite can't.
    monkeypatch.setattr(serial_number, "generate_serial_number", lambda _db: 1)
    op = Operator(id=uuid.uuid4(), username="op", password_hash="x", full_name="Op", role="operator")
    qi = Operator(id=uuid.uuid4(), username="qi", password_hash="x", full_name="QI", role="quality_inspector")
    assigned = ProductionStage(id=uuid.uuid4(), stage_name="Cutting", stage_sequence=1)
    unassigned = ProductionStage(id=uuid.uuid4(), stage_name="Crimping", stage_sequence=2)
    product = Product(id=uuid.uuid4(), product_code="P1", product_name="P1", is_active=True, target_status="not_set")
    db.add_all([op, qi, assigned, unassigned, product])
    db.commit()
    yield db, op, qi, assigned, unassigned, product
    db.close()


def assign(db, product, stage):
    db.add(ProductStage(id=uuid.uuid4(), product_id=product.id, stage_id=stage.id, sequence=stage.stage_sequence))
    db.commit()


def scan(db, op, qi, product, stage):
    return process_scan(db, ScanRequest(
        barcode=GOOD, stage_id=stage.id, operator_id=op.id,
        quality_inspector_id=qi.id, product_id=product.id,
    ))


def test_unassigned_stage_rejected_and_creates_nothing(ctx):
    db, op, qi, assigned, unassigned, product = ctx
    assign(db, product, assigned)
    with pytest.raises(HTTPException) as e:
        scan(db, op, qi, product, unassigned)
    assert e.value.status_code == 400
    assert "Stage not assigned to product" in e.value.detail
    assert db.query(WorkOrder).count() == 0
    assert db.query(ScanRecord).count() == 0


def test_assigned_stage_scans_normally(ctx):
    db, op, qi, assigned, unassigned, product = ctx
    assign(db, product, assigned)
    resp = scan(db, op, qi, product, assigned)
    assert resp.stage_name == "Cutting"
    assert db.query(WorkOrder).count() == 1
    assert db.query(ScanRecord).count() == 1


def test_product_without_stages_still_allowed(ctx):
    db, op, qi, assigned, unassigned, product = ctx
    resp = scan(db, op, qi, product, unassigned)
    assert resp.stage_name == "Crimping"
    assert db.query(WorkOrder).count() == 1
    assert db.query(ScanRecord).count() == 1
