from unittest.mock import patch
from fastapi.testclient import TestClient
from api import app
from triage import TicketAnalysis

client = TestClient(app)


def test_health_check():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_triage_validation_error():
    response = client.post("/api/v1/triage", json={"message": "hi"})
    assert response.status_code == 422


def test_triage_high_urgency():
    mock_analysis = TicketAnalysis(
        category="bug",
        urgency="high",
        summary="Checkout returns 500.",
        requires_escalation=True,
    )
    with patch("api.analyze_customer_message", return_value=mock_analysis):
        response = client.post(
            "/api/v1/triage",
            json={"message": "Checkout fails with 500 error for customers."},
        )

    body = response.json()
    assert response.status_code == 200
    assert body["auto_escalated"] is True
    assert body["analysis"]["category"] == "bug"


def test_draft_support_reply():
    with patch("api.draft_support_reply", return_value="Thank you for reaching out. Our engineers are investigating."):
        response = client.post(
            "/api/v1/triage/draft-reply",
            json={"message": "Checkout returns 500 error", "category": "bug", "urgency": "high"},
        )
    assert response.status_code == 200
    assert "investigating" in response.json()["draft_reply"]


def test_list_tickets():
    mock_tickets = [
        {
            "id": 1,
            "customer_email": "vip@client.com",
            "category": "bug",
            "urgency": "high",
            "summary": "Checkout down",
            "auto_escalated": True,
            "status": "open",
            "created_at": "2026-12-03T08:00:00+00:00",
        }
    ]
    with patch("api.fetch_all_tickets", return_value=mock_tickets):
        response = client.get("/api/v1/tickets")
    assert response.status_code == 200
    assert response.json()[0]["urgency"] == "high"


def test_update_ticket_status():
    with patch("api.update_ticket_status_in_db", return_value={"id": 1, "status": "resolved"}):
        response = client.patch("/api/v1/tickets/1/status", json={"status": "resolved"})
    assert response.status_code == 200
    assert response.json() == {"id": 1, "status": "resolved"}


def test_list_documents():
    mock_docs = [
        {"filename": "policy.pdf", "chunk_count": 4, "updated_at": "2026-12-03T08:00:00+00:00", "preview": "Refunds..."}
    ]
    with patch("api.list_indexed_documents", return_value=mock_docs):
        response = client.get("/api/v1/documents")
    assert response.status_code == 200
    assert response.json()[0]["filename"] == "policy.pdf"
