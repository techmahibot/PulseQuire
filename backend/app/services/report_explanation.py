"""Send only controlled vocabulary and range categories to Gemini."""
import os
import httpx

from app.services.ranges import range_status

TESTS = {
    "haemoglobin", "wbc", "platelets", "total cholesterol", "hdl cholesterol",
    "ldl cholesterol", "triglycerides", "glucose", "fasting glucose", "hba1c",
    "creatinine", "sodium", "potassium", "tsh", "vitamin d", "vitamin b12",
    "ferritin", "rbc", "hematocrit", "alt", "ast", "calcium", "albumin",
}
ALIASES = {"hemoglobin": "haemoglobin", "hb": "haemoglobin", "hgb": "haemoglobin",
           "platelet count": "platelets", "white blood cells": "wbc", "hdl": "hdl cholesterol",
           "ldl": "ldl cholesterol", "fasting blood sugar": "fasting glucose"}


def explain(rows):
    groups = {key: [] for key in ("above", "below", "unknown", "within")}
    for row in rows:
        status = range_status(row["value"], row["unit"], row["reference"])
        name = row["name"].strip().lower()
        name = ALIASES.get(name, name)
        groups[status].append(name if name in TESTS else "other test")
    summary = []
    prompt = []
    for status, tests in groups.items():
        if not tests:
            continue
        prompt.append(f"{status}: {len(tests)} readings, including " + ", ".join(dict.fromkeys(tests)))
        summary.append(f"{status.capitalize()} ({len(tests)})")
    fallback = {"provider": "local", "text": " · ".join(summary) +
                "\nWhich results need a follow-up, and would earlier readings help interpret them?"}
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        return fallback
    model = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
    instruction = (
        "Explain these reviewed lab categories in plain English in under 130 words. "
        "Use short paragraphs. Prioritize above and below, then unknown (no usable range), then within. "
        "Explain what named tests measure. Never infer the identity of other tests. "
        "Do not invent values, causes or ranges, diagnose, assign urgency, reassure, or recommend treatment. "
        "Finish with one specific question for a clinician. Plain text only."
    )
    try:
        response = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                              headers={"x-goog-api-key": key}, timeout=20, json={
            "systemInstruction": {"parts": [{"text": instruction}]},
            "contents": [{"role": "user", "parts": [{"text": "\n".join(prompt)}]}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 1024},
        })
        response.raise_for_status()
        candidate = response.json()["candidates"][0]
        text = "".join(p.get("text", "") for p in candidate["content"]["parts"] if not p.get("thought")).strip()
        if candidate.get("finishReason") == "STOP" and text:
            return {"provider": "gemini", "text": text}
    except (httpx.HTTPError, ValueError, IndexError, KeyError, TypeError, AttributeError):
        pass
    return fallback
