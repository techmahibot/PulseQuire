from typing import Annotated

from pydantic import BaseModel, Field
from fastapi import Body, APIRouter, Depends, Form, HTTPException, Response, UploadFile

from app.store import current_user, database, decode
from app.services.report_explanation import explain
from app.services.visit_pdf import visit_pdf
from app.services.history import extract_rows
from app.services.ranges import Status, range_status

from app.services.pdf_service import extract_pages

router = APIRouter(prefix="/api/v1/reports", tags=["Reports"], dependencies=[Depends(current_user)])
MAX_BYTES = 10 * 1024 * 1024


@router.post("/upload")
def upload_report(
    file: UploadFile,
    response: Response,
    acknowledged: Annotated[bool, Form()] = False,
    rotation: Annotated[int, Form()] = 0,
):
    if not acknowledged:
        raise HTTPException(400, "Confirm that PulseQuire can process the PDF.")
    if rotation not in (0, 90, 180, 270):
        raise HTTPException(422, "Choose a scan rotation in steps of 90 degrees.")
    response.headers["Cache-Control"] = "no-store"
    if file.size is not None and file.size > MAX_BYTES:
        raise HTTPException(413, "Choose a PDF of 10 MB or less.")
    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Choose a PDF of 10 MB or less.")
    if not data:
        raise HTTPException(400, "The file is empty. Choose another PDF.")
    if file.content_type != "application/pdf" or not data.startswith(b"%PDF-"):
        raise HTTPException(415, "Choose a valid PDF file.")
    try:
        pages = extract_pages(data, rotation)
        return {"pages": pages, "rows": extract_rows(pages)}
    except ValueError as error:
        raise HTTPException(422, str(error)) from error

class RangeInput(BaseModel):
    value: str
    unit: str
    reference: str


@router.post("/range-check")
def check_ranges(rows: Annotated[list[RangeInput], Body(max_length=500)]) -> list[Status]:
    return [range_status(row.value, row.unit, row.reference) for row in rows]


def owned_report(report_id: int, owner: int = Depends(current_user)):
    with database() as db:
        row = db.execute("SELECT payload FROM records WHERE id=? AND owner=? AND kind='reports'",
                         (report_id, owner)).fetchone()
    if not row:
        raise HTTPException(404, "Report unavailable.")
    return decode(row["payload"])


class ExplainRequest(BaseModel):
    consent: bool = Field(strict=True)


@router.post("/{report_id}/explain")
def explain_report(data: ExplainRequest, report=Depends(owned_report)):
    if not data.consent or not report["rows"]:
        raise HTTPException(400, "Confirm sharing and review at least one measurement first.")
    return explain(report["rows"])


class VisitNotes(BaseModel):
    concerns: str = Field(default="", max_length=1500)
    questions: str = Field(default="", max_length=1500)


@router.post("/{report_id}/visit.pdf")
def export_visit(notes: VisitNotes, report=Depends(owned_report), owner: int = Depends(current_user)):
    with database() as db:
        if member := report.get("family_id"):
            row = db.execute("SELECT payload FROM records WHERE owner=? AND kind='family' AND id=?",
                             (owner, member)).fetchone()
            name = decode(row["payload"])["name"] if row else "Family profile"
        else:
            row = db.execute("SELECT profile FROM users WHERE id=?", (owner,)).fetchone()
            name = decode(row["profile"])["name"]
    try:
        content = visit_pdf(report, name, notes.concerns, notes.questions)
    except ValueError as error:
        raise HTTPException(422, "Could not lay out this summary. Try printing it instead.") from error
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="pulsequire-visit-{report["date"]}.pdf"',
    })
