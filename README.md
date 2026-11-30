# SupportFlow AI — Triage, RAG & Agent Automation API

An async **FastAPI** AI microservice built with Python, **Google Gen AI SDK (`google-genai`)**, **Pydantic**, **Pytest**, and **n8n** workflow automation. Demonstrates all four core pillars of production AI & Automation engineering:

1. **Structured LLM Outputs (`triage.py`)** — Forces Gemini (`gemini-3.5-flash-lite`) to return strict Pydantic-validated JSON (`category`, `urgency`, `summary`, `requires_escalation`) for automated escalation.
2. **Async FastAPI REST Service (`api.py`)** — Exposes non-blocking endpoints (`asyncio.to_thread`) with automatic request validation and interactive OpenAPI/Swagger UI at `/docs`.
3. **Grounded RAG Engine (`rag.py`)** — Generates semantic embeddings (`gemini-embedding-001`), ranks company policy chunks via cosine similarity, and enforces strict context grounding to prevent hallucinations.
4. **AI Agent with Automatic Tool Calling (`agent.py`)** — Equips Gemini with typed Python tool functions (`check_order_status`) so the model decides when to query live backend records vs. answer directly.
5. **Visual Workflow Automation (`n8n`)** — Connects incoming webhooks (`POST /webhook/support-ticket`) → `POST /api/v1/triage` → `IF (auto_escalated == true)` → `URGENT_ESCALATED` vs. `NORMAL_QUEUE`.

---

## Architecture Overview

```text
Incoming Ticket / Webhook (n8n or Client App)
        │
        ▼
  FastAPI Server (api.py — Port 8000)
   ├── GET  /health           → Liveness check
   ├── POST /api/v1/triage    → Gemini Structured JSON Triage (triage.py)
   ├── POST /api/v1/ask       → Embeddings + Cosine RAG Q&A (rag.py)
   └── POST /api/v1/agent     → Tool-Calling Support Agent (agent.py)
        │
        ▼
  n8n Decision Router (IF auto_escalated == true)
   ├── True  → URGENT_ESCALATED (Alert / Email / Slack / DB)
   └── False → NORMAL_QUEUE
```

---

## Tech Stack

- **Backend Framework:** Python, FastAPI, Uvicorn, Pydantic v2
- **AI / LLM & RAG:** Google Gen AI SDK (`google-genai`), `gemini-3.5-flash-lite`, `gemini-embedding-001`, Cosine Similarity, Automatic Tool/Function Calling
- **Workflow Automation:** n8n (Webhook → HTTP Request → IF Router → Action)
- **Testing:** Pytest, FastAPI `TestClient`, `httpx`, `unittest.mock`

---

## Quick Start

### 1. Clone & Set Up Virtual Environment
```bash
git clone https://github.com/hayZedTech/supportflow-ai-api.git
cd supportflow-ai-api
python -m venv venv
```

Activate the environment:
- **Windows (PowerShell):** `.\venv\Scripts\activate`
- **macOS / Linux:** `source venv/bin/activate`

### 2. Install Dependencies
```bash
pip install -r requirements.txt
```

### 3. Configure Environment Variables
Create a `.env` file in the project root (see `.env.example`):
```env
GEMINI_API_KEY=your_gemini_api_key_here
```

### 4. Run the FastAPI Server
```bash
uvicorn api:app --reload --port 8000
```
Open the interactive Swagger UI at **http://127.0.0.1:8000/docs**.

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Service health check |
| `POST` | `/api/v1/triage` | Classifies messy support text into structured JSON + `auto_escalated` flag |
| `POST` | `/api/v1/ask` | Grounded RAG Q&A returning `matched_sources` and policy-grounded `answer` |
| `POST` | `/api/v1/agent` | AI support agent that invokes `check_order_status(order_id)` when needed |

### Example Request (`POST /api/v1/triage`)
```json
{
  "message": "Checkout fails with a 500 error for all customers!",
  "customer_email": "client@example.com"
}
```

### Example Response
```json
{
  "customer_email": "client@example.com",
  "analysis": {
    "category": "bug",
    "urgency": "high",
    "summary": "Checkout is failing with a 500 error for all customers.",
    "requires_escalation": true
  },
  "auto_escalated": true
}
```

---

## Running Automated Tests

Tests mock the Gemini call so the suite runs in seconds with zero API quota usage:
```bash
pytest -v
```

---

## Author

**Azeez Ololade Musa (hayZed)**  
Portfolio: [port-frontend-u36j.vercel.app](https://port-frontend-u36j.vercel.app) · GitHub: [@hayZedTech](https://github.com/hayZedTech) · LinkedIn: [azeez-ololade-musa](https://www.linkedin.com/in/azeez-ololade-musa-b0b20925b/)
