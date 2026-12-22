"""Generate a private visit handout from reviewed fields only."""
from html import escape
from io import BytesIO
import re

import pymupdf

from app.services.pdf_service import _pdf_lock
from app.services.ranges import range_status


def safe(text):
    # Break unusually long uninterrupted tokens before laying out the page.
    return "<br>".join(escape(re.sub(r"(\S{36})(?=\S)", r"\1 ", line)) for line in text.splitlines())


def visit_pdf(report, profile, concerns, questions):
    groups = {"above": [], "below": [], "unknown": [], "within": []}
    for row in report["rows"]:
        status = range_status(row["value"], row["unit"], row["reference"])
        groups[status].append(row)
    outside = len(groups["above"]) + len(groups["below"])
    html = f"""<h1>{safe(report['title'])}</h1>
        <p><b>{safe(profile)}</b> &nbsp; / &nbsp; Collected {escape(report['date'])}</p>
        <p class="stats">{outside} outside range &nbsp; / &nbsp; {len(groups['unknown'])} unassessed
        &nbsp; / &nbsp; {len(groups['within'])} within range</p>
        <p>Patient-reviewed entries. Bring the original lab report to verify readings and source pages.</p>"""
    for key, label, color in [
        ("above", "Above range", "#a64221"), ("below", "Below range", "#344f99"),
        ("unknown", "Unable to assess", "#715422"), ("within", "Within range", "#116452"),
    ]:
        for row in groups[key]:
            html += f"""<div class="result"><b style="color:{color}">{label}</b> &nbsp; / &nbsp;
                <b>{safe(row['name'])}</b> &nbsp; {safe(row['value'])} {safe(row['unit'])}<br>
                Lab range &nbsp; {safe(row['reference']) or 'Unavailable'} &nbsp; / &nbsp; Source p. {row['page']}</div>"""
    if not report["rows"]:
        html += "<p>No reviewed measurements saved.</p>"
    for heading, text in [("Concerns", concerns), ("Questions for the clinician", questions)]:
        if text.strip():
            html += f"<h2>{heading}</h2><p>{safe(text.strip())}</p>"
    css = """
    body {font: 11pt sans-serif; color:#183934; line-height:1.4; margin:0}
    h1 {font-size:21pt; margin:0} h2 {font-size:14pt; color:#116452}
    .stats {background-color:#dcf3eb; padding:12pt}
    .result {padding:9pt 0; border-bottom:1pt solid #d5e2de; page-break-inside:avoid}
    """
    with _pdf_lock:
        stream = BytesIO()
        writer = pymupdf.DocumentWriter(stream)
        story = pymupdf.Story(html=html, user_css=css)
        paper = pymupdf.paper_rect("a4")
        body = pymupdf.Rect(44, 76, paper.width-44, paper.height-58)
        try:
            for _ in range(250):
                device = writer.begin_page(paper)
                more, _ = story.place(body)
                story.draw(device)
                writer.end_page()
                if not more:
                    break
            else:
                raise ValueError("Summary is too long to export.")
        finally:
            writer.close()
        with pymupdf.open(stream=stream.getvalue(), filetype="pdf") as doc:
            for page in doc:
                page.insert_text((44, 44), "PulseQuire    /    DOCTOR VISIT SUMMARY", fontsize=11,
                                 fontname="hebo", color=(0.03, 0.37, 0.31))
                page.draw_line((44, 55), (paper.width-44, 55), color=(0.13, 0.5, 0.44))
                page.insert_text((44, paper.height-32), "Confidential   /   Reviewed readings only", fontsize=9)
                page.insert_text((paper.width-115, paper.height-32), f"Page {page.number+1} of {len(doc)}", fontsize=9)
            return doc.tobytes(garbage=4, deflate=True)
