"""Structured runtime events containing only operational fields."""
import json
import logging
from uuid import uuid4

logger = logging.getLogger("uvicorn.error")


def api_failure(request, status: int) -> str:
    reference = uuid4().hex
    route = request.scope.get("route")
    logger.error(json.dumps({
        "event": "pulsequire.api.failure",
        "route": getattr(route, "path", "unmatched"),
        "status": status,
        "reference": reference,
    }))
    return reference


def notification_failure(stage: str, status: int | None = None):
    logger.warning(json.dumps({
        "event": "pulsequire.notification.failure",
        "stage": stage,
        "status": status,
    }))
