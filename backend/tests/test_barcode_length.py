"""Barcode max length matches work_orders.work_order_code varchar(50):
over-length scans get a clean 400 from validation, never reach the insert."""
import os
import uuid

os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test")

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.auth.rbac import get_current_user
from src.database import Base, get_db
from src.main import app
from src.models import Operator, ProductionStage, Product, WorkOrder
from src.services import serial_number

CODE_50 = "WO-" + "1" * 47
CODE_51 = CODE_50 + "1"


@pytest.fixture
def ctx(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    # Real generator takes a Postgres advisory lock; SQLite can't.
    monkeypatch.setattr(serial_number, "generate_serial_number", lambda _db: 1)
    op = Operator(id=uuid.uuid4(), username="op", password_hash="x", full_name="Op", role="operator")
    qi = Operator(id=uuid.uuid4(), username="qi", password_hash="x", full_name="QI", role="quality_inspector")
    stage = ProductionStage(id=uuid.uuid4(), stage_name="Cutting", stage_sequence=1)
    product = Product(id=uuid.uuid4(), product_code="P1", product_name="P1", is_active=True, target_status="not_set")
    db.add_all([op, qi, stage, product])
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: op
    # No `with`: startup (migrations/seed against Postgres) must not run.
    client = TestClient(app)

    def post(barcode):
        return client.post("/api/v1/scan", json={
            "barcode": barcode, "stage_id": str(stage.id), "operator_id": str(op.id),
            "quality_inspector_id": str(qi.id), "product_id": str(product.id),
        })
    yield db, post
    app.dependency_overrides.clear()
    db.close()


def test_51_chars_clean_400(ctx):
    db, post = ctx
    assert len(CODE_51) == 51
    r = post(CODE_51)
    assert r.status_code == 400
    assert r.json()["error"] == "ValidationError"
    assert db.query(WorkOrder).count() == 0


def test_50_chars_accepted(ctx):
    db, post = ctx
    assert len(CODE_50) == 50
    r = post(CODE_50)
    assert r.status_code == 201, r.text
    assert r.json()["barcode"] == CODE_50
    assert db.query(WorkOrder).count() == 1
