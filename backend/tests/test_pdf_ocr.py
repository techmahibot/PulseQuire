from pathlib import Path

import pymupdf
import pytest

from app.services.history import extract_rows
from app.services.pdf_service import extract_pages


ROOT = Path(__file__).resolve().parents[2]
SCAN = ROOT / "frontend/public/samples/04-scanned-cbc.pdf"
NATIVE = ROOT / "samples/01-standard.pdf"


def test_scanned_cbc_returns_reviewable_measurements():
    with pymupdf.open(SCAN) as fixture:
        assert not fixture[0].get_text().strip()

    pages = extract_pages(SCAN.read_bytes())
    assert [page.source for page in pages] == ["ocr"]
    rows = extract_rows(pages)
    assert [(row["name"].lower(), row["value"], row["page"]) for row in rows] == [
        ("haemoglobin", "10.5", 1), ("wbc", "6500", 1), ("platelets", "420000", 1),
    ]


def test_mixed_document_retains_native_text_and_page_numbers():
    with pymupdf.open() as mixed, pymupdf.open(NATIVE) as native, pymupdf.open(SCAN) as scan:
        mixed.insert_pdf(native)
        mixed.insert_pdf(scan)
        mixed.new_page()
        expected = native[0].get_text(sort=True)
        pages = extract_pages(mixed.tobytes())

    assert [(p.page, p.source) for p in pages] == [(1, "native"), (2, "ocr"), (3, "unreadable")]
    assert pages[0].text == expected


def test_blank_pdf_has_actionable_error():
    with pymupdf.open() as document:
        document.new_page()
        with pytest.raises(ValueError, match="No readable text found"):
            extract_pages(document.tobytes())


def test_scan_limit_has_actionable_error():
    with pymupdf.open() as document:
        for _ in range(6):
            document.new_page()
        with pytest.raises(ValueError, match="up to five scanned pages"):
            extract_pages(document.tobytes())


@pytest.mark.parametrize("dpi,quality", [(110, 45), (150, 65)])
def test_grayscale_compressed_scans_keep_numeric_values(dpi, quality):
    with pymupdf.open(NATIVE) as original, pymupdf.open() as rasterized:
        source = original[0]
        scan = source.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
        page = rasterized.new_page(width=source.rect.width, height=source.rect.height)
        page.insert_image(page.rect, stream=scan.tobytes("jpeg", jpg_quality=quality))
        pages = extract_pages(rasterized.tobytes())

    assert pages[0].source == "ocr"
    assert [(row["value"], row["unit"], row["reference"]) for row in extract_rows(pages)] == [
        ("10.5", "g/dL", "12-15"),
        ("6500", "cells/uL", "4000-11000"),
        ("420000", "cells/uL", "150000-400000"),
    ]


@pytest.mark.parametrize("rotation", [0, 90])
def test_scan_rotation_can_be_corrected_without_rotating_native_text(rotation):
    with pymupdf.open(NATIVE) as original, pymupdf.open() as mixed:
        mixed.insert_pdf(original)
        source = original[0]
        scan = source.get_pixmap(dpi=150, colorspace=pymupdf.csGRAY)
        page = mixed.new_page(width=source.rect.width, height=source.rect.height)
        page.insert_image(page.rect, stream=scan.tobytes("jpeg", jpg_quality=65), rotate=90)
        pages = extract_pages(mixed.tobytes(), rotation=rotation)

    assert pages[0].source == "native"
    assert pages[1].source == "ocr"
    assert extract_rows([pages[1]])[1]["name"] == "WBC"
    assert [(row["value"], row["page"]) for row in extract_rows(pages)] == [
        ("10.5", 1), ("6500", 1), ("420000", 1), ("10.5", 2), ("6500", 2), ("420000", 2),
    ]


def test_scanned_lipid_table_preserves_labelled_columns():
    with pymupdf.open(ROOT / "frontend/public/samples/05-lipid-table.pdf") as original, pymupdf.open() as scanned:
        source = original[0]
        image = source.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY)
        page = scanned.new_page(width=source.rect.width, height=source.rect.height)
        page.insert_image(page.rect, stream=image.tobytes("jpeg", jpg_quality=65))
        pages = extract_pages(scanned.tobytes())

    assert pages[0].source == "ocr"
    assert [(row["value"], row["unit"], row["reference"]) for row in extract_rows(pages)] == [
        ("177", "mg/dL", "<200"), ("49", "mg/dL", ""), ("161", "mg/dL", "<150"),
    ]


def test_page_budget_checked_before_text_extraction(monkeypatch):
    from app.services.pdf_service import MAX_PAGES
    with pymupdf.open() as doc:
        for _ in range(MAX_PAGES + 1):
            doc.new_page()
        monkeypatch.setattr(pymupdf.Page, "get_text", lambda *a, **kw: pytest.fail("extracted text"))
        with pytest.raises(ValueError, match="Split the PDF"):
            extract_pages(doc.tobytes())


def test_large_page_is_rejected_without_truncating(monkeypatch):
    from app.services.pdf_service import MAX_PAGE_TEXT
    monkeypatch.setattr(pymupdf.Page, "get_text", lambda *a, **kw: "a" * (MAX_PAGE_TEXT + 1))
    with pytest.raises(ValueError, match="too much text"):
        extract_pages(NATIVE.read_bytes())
