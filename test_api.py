from unittest.mock import patch  # Replaces real external calls with a controlled mock during tests.
from fastapi.testclient import TestClient  # Sends simulated HTTP requests to FastAPI without starting a server.
from api import app  # Imports the FastAPI app instance from api.py.
from triage import TicketAnalysis  # Imports the Pydantic model used for the mocked return value.

client = TestClient(app)  # Creates a reusable test client for your FastAPI endpoints.


def test_health_check():
    response = client.get("/health")  # Calls GET /health.
    assert response.status_code == 200  # Verifies a healthy HTTP 200 response.
    assert response.json() == {"status": "ok"}  # Checks the exact JSON response body.


def test_triage_validation_error():
    # "hi" is shorter than min_length=5, so FastAPI rejects it before any AI call happens.
    response = client.post("/api/v1/triage", json={"message": "hi"})
    assert response.status_code == 422  # FastAPI returns 422 Unprocessable Entity on validation errors.


def test_triage_high_urgency():
    mock_analysis = TicketAnalysis(
        category="bug",
        urgency="high",
        summary="Checkout returns 500.",
        requires_escalation=True,
    )
    # Mocking the AI call avoids network delays, API costs, and flaky responses during tests.
    with patch("api.analyze_customer_message", return_value=mock_analysis):
        response = client.post(
            "/api/v1/triage",
            json={"message": "Checkout fails with 500 error for customers."},
        )

    body = response.json()  # Parses the JSON response from the endpoint.
    assert response.status_code == 200  # Confirms the request succeeded.
    assert body["auto_escalated"] is True  # High urgency triggers automatic escalation.
    assert body["analysis"]["category"] == "bug"  # Checks that the mocked category is returned.