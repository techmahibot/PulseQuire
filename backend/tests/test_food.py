import pytest
import httpx

from app.services import food


@pytest.fixture
def requests(monkeypatch):
    calls = []
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    def post(url, **kwargs):
        calls.append(kwargs["json"])
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "candidates": [{"finishReason": "STOP", "content": {"parts": [
                {"thought": True, "text": "internal"}, {"text": "Try oats."}
            ]}}]
        })

    monkeypatch.setattr(food.httpx, "post", post)
    return calls


def test_only_static_food_ideas_leave_the_service(requests):
    reply = food.answer("More fibre for alice@example.com please")
    assert reply["provider"] == "gemini"
    assert reply["text"] == "Try oats."
    assert "alice" not in str(requests)
    assert food.ANSWERS["fibre"] in str(requests)


def test_no_remote_call_for_clinical_unknown_or_unconfigured(requests, monkeypatch):
    assert food.answer("salt and blood pressure")["clinical"]
    assert not food.answer("hello")["localAI"]
    monkeypatch.delenv("GEMINI_API_KEY")
    assert not food.answer("salt")["localAI"]
    assert not requests


@pytest.mark.parametrize("status", [200, 429])
def test_truncation_and_quota_use_guide(requests, monkeypatch, status):
    response = httpx.Response(status, request=httpx.Request("POST", "https://example.org"),
                              json={"candidates": [{"finishReason": "MAX_TOKENS",
                                    "content": {"parts": [{"text": "partial"}]}}]})
    monkeypatch.setattr(food.httpx, "post", lambda *args, **kwargs: response)
    assert food.answer("salt")["text"] == food.ANSWERS["salt"]


def test_follow_up_keeps_topic_without_sending_chat_text(requests):
    first = food.answer("More fibre for breakfast please")
    second = food.answer("A quick lunch for Alice?", food.FoodContext(**first["context"]))
    assert second["context"] == {"topic": "fibre", "meal": "lunch", "style": "quick", "diet": None}
    assert "Alice" not in str(requests)
    assert "lunch" in str(requests[-1])
    assert food.ANSWERS["fibre"] in str(requests[-1])
    assert len(requests[-1]["contents"]) == 1


def test_context_does_not_override_clinical_or_unrelated_questions(requests):
    previous = food.FoodContext(topic="salt", meal="dinner")
    assert food.answer("What about my lab reports?", previous)["clinical"]
    assert "context" not in food.answer("hello", previous)
    assert not requests
    assert food.answer("Less sugar", previous)["context"]["topic"] == "sugar"


def test_reject_free_text_in_follow_up_context():
    for data in ({"topic": "private"}, {"topic": "salt", "meal": "custom text"},
                 {"topic": "salt", "notes": "private"}):
        with pytest.raises(ValueError):
            food.FoodContext(**data)

def test_quick_follow_up_retains_plant_preference(requests):
    previous = food.answer("Vegan breakfast")
    reply = food.answer("Make it quick", food.FoodContext(**previous["context"]))
    assert reply["context"]["diet"] == "vegan"
    assert "plant ingredients" in str(requests[-1])
    assert "quick to prepare" in str(requests[-1])
