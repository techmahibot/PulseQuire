import re
import os
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict

ANSWERS = {
    "vegetables": "Try adding a vegetable to a familiar meal, such as carrots or peas in poha. Whole fruit is another option for a snack.",
    "salt": "To cut back on salt, compare sodium on packaged foods. Try lemon, coriander or cumin for flavour in place of extra salt.",
    "sugar": "Try water or unsweetened tea in place of a sugary drink. Choose whole fruit more often than juice.",
    "fibre": "For more fibre, try adding dal or chana to a meal and choosing whole grains such as oats or whole-wheat roti.",
    "fat": "Consider baking or steaming some foods you usually deep-fry. Unsaturated oils can replace some butter or ghee in cooking.",
    "balanced": "Try a mix of vegetables, whole grains and pulses, such as a vegetable sabzi with roti and dal. Cut back on sugary drinks and heavily salted snacks.",
    "clinical": "A clinician or dietitian can review your specific results, restrictions and medicines. Ask which foods to adjust and why before cutting out food groups or adding supplements.",
    "other": "Ask about general food choices, such as adding fibre, reducing salt or choosing a drink with less sugar.",
}


def food_topic(question):
    topics = {
        "fibre": r"fibre|fiber|whole grains?",
        "salt": r"salt|sodium",
        "sugar": r"sugar|sugary|sweetened",
        "vegetables": r"vegetables?|veggies|fruits?",
        "fat": r"fat|fried|frying|oil",
        "balanced": r"balanced|meals?|breakfast|dinner|lunch|snacks?|recipes?",
    }
    for topic, keywords in topics.items():
        if re.search(rf"\b({keywords})\b", question, re.I):
            return topic
    return "other"


class FoodContext(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: Literal["fibre", "salt", "sugar", "vegetables", "fat", "balanced"]
    meal: Literal["breakfast", "lunch", "dinner", "snack"] | None = None
    diet: Literal["vegetarian", "vegan"] | None = None
    style: Literal["quick", "budget", "no-cook"] | None = None


DIETS = {
    "vegetarian": ("vegetarian", "Use vegetarian ingredients."),
    "vegan": ("vegan|plant.based", "Use only plant ingredients."),
}

STYLES = {
    "quick": ("quick|fast|easy", "Suggest something quick to prepare."),
    "budget": ("cheap|budget|affordable", "Use inexpensive staples."),
    "no-cook": ("no.cook|without cooking", "Use ready-to-eat ingredients without cooking."),
}


def context_for(question, previous):
    topic = food_topic(question)
    meal = next((m for m in ("breakfast", "lunch", "dinner", "snack")
                 if re.search(rf"\b{m}s?\b", question, re.I)), None)
    diet = next((key for key, (words, _) in DIETS.items()
                 if re.search(rf"\b({words})\b", question, re.I)), None)
    style = next((key for key, (words, _) in STYLES.items()
                  if re.search(rf"\b({words})\b", question, re.I)), None)
    follow_up = re.search(r"\b(another|alternative|different|instead|more ideas)\b", question, re.I)
    if previous and (topic == "other" or (topic == "balanced" and meal)) and (meal or diet or style or follow_up):
        topic = previous.topic
        meal = meal or previous.meal
        style = style or previous.style
    elif topic == "other":
        if not style and not diet:
            return None
        topic = "balanced"
    if previous:
        diet = diet or previous.diet
    return FoodContext(topic=topic, meal=meal, style=style, diet=diet)


def answer(question, previous=None):
    if re.search(r"\b(diabet\w*|kidney|pregnan\w*|allerg\w*|diagnos\w*|medicines?|medications?|doses?|supplement\w*|disease|prescri\w*|anaemia|anemia|labs?|blood|reports?|treatment|cure|hypertension)\b|[0-9]", question, re.I):
        return {"text": ANSWERS["clinical"], "localAI": False, "clinical": True}
    context = context_for(question, previous)
    if not context:
        return {"text": ANSWERS["other"], "localAI": False}
    topic = context.topic
    state = context.model_dump()
    fallback = {"text": ANSWERS[topic], "localAI": False, "context": state}
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return fallback
    model = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
    prompt = (
        "You are MediBridge's food and wellness assistant. Answer in 2 or 3 short sentences "
        "with practical, general food ideas. Do not diagnose or give individualized medical advice, "
        "recommend supplements, or advise stopping prescribed food or medicine. If the question asks "
        "about medical conditions, lab results, allergies, pregnancy, treatment, medicines, or supplements, "
        "tell the user to consult a clinician or dietitian. You do not have access to the user's reports."
    )
    # Assemble from validated choices only. Never forward chat text or account data.
    idea = "Give a concrete " + (context.meal or "meal") + " example for this idea: " + ANSWERS[topic]
    if context.diet:
        idea += " " + DIETS[context.diet][1]
    if context.style:
        idea += " " + STYLES[context.style][1]
    idea += " Use plain text without markdown."
    try:
        response = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            timeout=20,
            headers={"x-goog-api-key": api_key},
            json={"systemInstruction": {"parts": [{"text": prompt}]},
                  "contents": [{"role": "user", "parts": [{"text": idea}]}],
                  "generationConfig": {"temperature": 0.4, "maxOutputTokens": 512}},
        )
        response.raise_for_status()
        candidate = response.json()["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            return fallback
        text = "".join(part.get("text", "") for part in candidate["content"]["parts"]
                       if not part.get("thought")).strip()
        if not text:
            raise ValueError("Gemini returned an empty answer")
        return {"text": text, "localAI": True, "provider": "gemini", "context": state}
    except (httpx.HTTPError, KeyError, IndexError, AttributeError, ValueError, TypeError):
        return fallback
