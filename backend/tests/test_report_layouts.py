import pymupdf
import pytest

from app.services.history import extract_rows
from app.services.pdf_service import ReportPage, extract_pages


@pytest.mark.parametrize("divider", ["    ", "\t"])
def test_parser_reads_named_columns_in_printed_order(divider):
    lines = [
        ["Investigation", "Units", "Result", "Reference Interval"],
        ["Total cholesterol", "mg/dL", "177", "<200"],
        ["HDL cholesterol", "mg/dL", "49"],
    ]
    text = "\n".join(divider.join(line) for line in lines)
    rows = extract_rows([ReportPage(page=2, text=text)])
    assert rows == [
        {"name": "Total cholesterol", "unit": "mg/dL", "value": "177", "reference": "<200", "page": 2},
        {"name": "HDL cholesterol", "unit": "mg/dL", "value": "49", "reference": "", "page": 2},
    ]


def test_parser_does_not_guess_unlabelled_columns():
    text = "Age    40    years    18-90\nHDL    49    mg/dL    >40"
    assert extract_rows([ReportPage(page=1, text=text)]) == []


def test_native_pdf_cells_are_reconstructed_in_reading_order():
    with pymupdf.open() as document:
        page = document.new_page()
        for x, header, value in zip(
            [40, 210, 290, 400],
            ["Test", "Result", "Unit", "Reference Range"],
            ["Haemoglobin", "12.2", "g/dL", "12-15"],
        ):
            page.insert_text((x, 120), header)
            page.insert_text((x, 150), value)
        rows = extract_rows(extract_pages(document.tobytes()))
    assert rows == [{"name": "Haemoglobin", "value": "12.2", "unit": "g/dL", "reference": "12-15", "page": 1}]


def test_ocr_pipe_rows_with_garbled_values_are_omitted():
    page = ReportPage(page=1, source="ocr", text="St-zt | Te/5 | stot | utqoTboueey\nWBC | 6500 | cells/uL | 4000-11000")
    assert [row["value"] for row in extract_rows([page])] == ["6500"]


@pytest.mark.parametrize("sep", [";", "|", "   ", "\t"])
def test_extended_lab_columns_and_flags(sep):
    text = "\n".join(sep.join(r) for r in [
        ["Analyte", "Units", "Observed Value", "Flag", "Biological Reference Interval", "Method"],
        ["Glucose", "mg/dL", "104 H", "H", "70-99", "Enzymatic"],
        ["Invalid", "g/L", "<2", "L", "3-8", "Other"],
        ["Protein", "g/L", "7", "-", "3-8", "Other"],
    ])
    rows = extract_rows([ReportPage(page=3, text=text)])
    assert [(r["value"], r["unit"], r["reference"], r["page"]) for r in rows] == [
        ("104", "mg/dL", "70-99", 3), ("7", "g/L", "3-8", 3)]


def test_missing_range_and_unsupported_header():
    text = "Test;Unit;Result\nA;mg;5\nTest|Result|Age|Unit\nB|2|40|mg"
    assert extract_rows([ReportPage(page=1, text=text)]) == [
        dict(name="A", value="5", unit="mg", reference="", page=1)]
