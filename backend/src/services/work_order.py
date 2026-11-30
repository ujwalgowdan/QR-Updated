"""Work order service for lookup and creation."""
from typing import Optional
from sqlalchemy import func
from sqlalchemy.orm import Session
from src.models import WorkOrder, Product
from src.utils.barcode import normalize_barcode, is_one_insert_or_delete_apart
from datetime import datetime
import uuid


def find_similar_work_order_code(db: Session, barcode: str) -> Optional[str]:
    """Return an existing work order code with exactly one character missing or extra vs ``barcode``.

    Guards against scanner-clipped codes silently creating phantom work orders.
    """
    barcode = normalize_barcode(barcode)
    n = len(barcode)
    # ponytail: scans every code of length n-1 or n+1; add a trigram index if this gets slow.
    candidates = db.query(WorkOrder.work_order_code).filter(
        func.length(WorkOrder.work_order_code).in_([n - 1, n + 1])
    )
    for (code,) in candidates:
        if is_one_insert_or_delete_apart(barcode, code):
            return code
    return None


def get_or_create_work_order(db: Session, barcode: str, product_id: Optional[uuid.UUID] = None) -> WorkOrder:
    """
    Get existing work order by barcode or create new one.

    Args:
        db: Database session
        barcode: Work order barcode (20-50 characters)
        product_id: Optional explicit product UUID. Falls back to active product if not provided.

    Returns:
        WorkOrder: Existing or newly created work order

    Raises:
        ValueError: If no product_id provided and no active product configured
    """
    # Canonicalize so lookup and storage use the same form regardless of caller.
    barcode = normalize_barcode(barcode)

    # Try to find existing work order
    work_order = db.query(WorkOrder).filter(WorkOrder.work_order_code == barcode).first()

    if work_order:
        return work_order

    # Create new work order — determine product
    if product_id:
        product = db.query(Product).filter(Product.id == product_id).first()
        if not product:
            raise ValueError(f"Product {product_id} not found.")
        resolved_product_id = product.id
    else:
        # Fall back to active product for backward compatibility
        active_product = db.query(Product).filter(Product.is_active == True).first()
        if not active_product:
            raise ValueError("No active product configured. Please set an active product first.")
        resolved_product_id = active_product.id

    # Generate next serial number (integer)
    from src.services.serial_number import generate_serial_number
    serial_number = generate_serial_number(db)

    # Create work order
    work_order = WorkOrder(
        id=uuid.uuid4(),
        work_order_code=barcode,
        product_id=resolved_product_id,
        serial_number=serial_number,
        current_stage_id=None,
        is_completed=False,
        overall_quality_status="pending",
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow()
    )

    db.add(work_order)
    db.flush()  # Flush to get ID without committing

    return work_order
