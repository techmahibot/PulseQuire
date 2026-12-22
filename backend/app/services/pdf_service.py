from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Literal

import pymupdf
from pydantic import BaseModel, Field
from tesserocr import OEM, PSM, PyTessBaseAPI

from app.services.history import extract_rows


MAX_PAGES = 50
MAX_PAGE_TEXT = 50000


class ReportPage(BaseModel):
    page: int = Field(ge=1)
    text: str = Field(max_length=MAX_PAGE_TEXT)
    source: Literal["native", "ocr", "unreadable"] = "native"


# PyMuPDF must not process documents concurrently in different threads.
_pdf_lock = Lock()
_TESSDATA = Path(__file__).resolve().parents[1] / "tessdata"
_MAX_OCR_PAGES = 5
_MAX_EDGE_PIXELS = 2600


def _recognize(page: pymupdf.Page, engine: PyTessBaseAPI, rotation: int) -> str:
    scale = min(3.0, _MAX_EDGE_PIXELS / max(page.rect.width, page.rect.height))
    matrix = pymupdf.Matrix(scale, scale).prerotate(rotation)
    image = page.get_pixmap(matrix=matrix, colorspace=pymupdf.csGRAY)
    pixels = image.samples
    engine.SetImageBytes(pixels, image.width, image.height, 1, image.stride)
    engine.SetSourceResolution(216)
    if not engine.Recognize(timeout=3000):
        return ""
    return engine.GetUTF8Text().strip()


def checked_text(text: str) -> str:
    if len(text) > MAX_PAGE_TEXT:
        raise ValueError("A page contains too much text. Export a simpler PDF and try again.")
    return text


def _read_scan(pdf_page: pymupdf.Page, result: ReportPage, engine: PyTessBaseAPI, rotation: int) -> None:
    result.text = checked_text(_recognize(pdf_page, engine, rotation))
    result.source = "ocr" if result.text else "unreadable"
    if not result.text or extract_rows([result]):
        return

    # Automatic layout can split a wide table into separate columns. Try reading
    # it as a block, and only prefer it when labelled columns yield measurements.
    engine.SetPageSegMode(PSM.SINGLE_BLOCK)
    engine.SetVariable("preserve_interword_spaces", "1")
    try:
        candidate = ReportPage(page=result.page, text=checked_text(_recognize(pdf_page, engine, rotation)), source="ocr")
    finally:
        engine.SetPageSegMode(PSM.AUTO)
        engine.SetVariable("preserve_interword_spaces", "0")
    if extract_rows([candidate], parse_pipes=False):
        result.text = candidate.text


def extract_pages(data: bytes, rotation: int = 0) -> list[ReportPage]:
    try:
        with _pdf_lock, pymupdf.open(stream=data, filetype="pdf") as document:
            if document.needs_pass:
                raise ValueError("Choose a PDF without password protection.")
            if document.page_count > MAX_PAGES:
                raise ValueError(f"Split the PDF into files of at most {MAX_PAGES} pages.")
            pages = [
                ReportPage(page=number, text=checked_text(page.get_text("text", sort=True)))
                for number, page in enumerate(document, start=1)
            ]
            scanned = [page for page in pages if not page.text.strip()]
            if len(scanned) > _MAX_OCR_PAGES:
                raise ValueError("OCR supports up to five scanned pages per upload. Split the PDF into smaller files.")
            if scanned:
                with PyTessBaseAPI(path=str(_TESSDATA), lang="eng", oem=OEM.LSTM_ONLY, psm=PSM.AUTO) as engine:
                    retry_until = monotonic() + 10
                    for page in scanned:
                        pdf_page = document[page.page - 1]
                        _read_scan(pdf_page, page, engine, rotation)
                        if rotation or extract_rows([page]):
                            continue
                        # Keep the original transcript unless a rotated pass yields structured rows.
                        for angle in (90, 270, 180):
                            if monotonic() >= retry_until:
                                break
                            candidate = ReportPage(page=page.page, text="")
                            _read_scan(pdf_page, candidate, engine, angle)
                            if extract_rows([candidate]):
                                page.text, page.source = candidate.text, "ocr"
                                break
    except (pymupdf.FileDataError, RuntimeError) as error:
        raise ValueError("This PDF could not be read. Try a new copy.") from error

    if not any(page.text.strip() for page in pages):
        raise ValueError("No readable text found. Try a clearer scan or a text-based PDF.")
    return pages
