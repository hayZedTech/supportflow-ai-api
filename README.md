# SupportFlow AI (v2) — Full-Stack AI Triage, pgvector PDF RAG, Agents & n8n Automation

- **Live Frontend Demo (Vercel):** [https://frontend-six-iota-52.vercel.app](https://frontend-six-iota-52.vercel.app)
- **Live FastAPI Swagger Docs (Render):** [https://supportflow-ai-api-xrha.onrender.com/docs](https://supportflow-ai-api-xrha.onrender.com/docs)

A full-stack **FastAPI + Next.js (TypeScript/Tailwind) + Supabase PostgreSQL (`pgvector`) + n8n** AI engineering platform demonstrating production AI & Automation patterns end-to-end:

1. **Structured LLM Triage (`triage.py`)** — Forces Gemini (`gemini-3.5-flash-lite`) to return strict Pydantic-validated JSON (`category`, `urgency`, `summary`, `requires_escalation`) for automated escalation.
2. **PDF Upload + PostgreSQL `pgvector` Hybrid Search RAG (`pdf_rag.py`)** — Extracts and chunks uploaded PDFs, embeds chunks using asymmetric Gemini embeddings (`RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY`, 768-dim), performs idempotent transactional re-uploads (`DELETE` + `INSERT`), and runs **Hybrid Search** (pgvector HNSW cosine similarity + PostgreSQL `to_tsvector / to_tsquery` keyword boosting) with strict anti-hallucination grounding.
3. **AI Agent with Automatic Tool Calling (`agent.py`)** — Equips Gemini with typed Python tool functions (`check_order_status`) so the model decides when to query live records vs. answer directly.
4. **Server-Sent Events (SSE) Streaming (`api.py`)** — Streams Gemini tokens live word-by-word (`text/event-stream`) to the Next.js frontend.
5. **Visual `n8n` → PostgreSQL Automation** — Connects incoming webhooks → `POST /api/v1/triage` → `IF (auto_escalated == true)` → automatic row insertion into Supabase PostgreSQL (`escalated_tickets`).
6. **4-Tab Next.js + Tailwind Dashboard (`frontend/`)** — Interactive UI for Ticket Triage, PDF RAG (`pgvector`), Order Agent, and Live SSE Streaming.

---

## Architecture Overview

```text
Next.js 16 + Tailwind UI (Port 3000) / n8n Workflow (Port 5678)
        │
        ▼
  FastAPI Backend (api.py — Port 8000)
   ├── GET  /health                  → Liveness check
   ├── POST /api/v1/triage           → Gemini Structured JSON Triage (triage.py)
   ├── POST /api/v1/documents/upload → PDF Chunking + Embeddings → Supabase pgvector
   ├── POST /api/v1/documents/ask    → PostgreSQL Hybrid Search (pgvector + tsvector)
   ├── POST /api/v1/agent            → Tool-Calling Support Agent (agent.py)
   └── POST /api/v1/chat/stream      → Server-Sent Events (SSE) Token Streaming
        │
        ▼
  Supabase PostgreSQL (pgvector HNSW index + escalated_tickets table)
```

---

## Quick Start

### 1. Backend (FastAPI + Python)
```bash
git clone https://github.com/hayZedTech/supportflow-ai-api.git
cd supportflow-ai-api
python -m venv venv
.\venv\Scripts\activate   # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```
Create `.env` (see `.env.example`) with `GEMINI_API_KEY` and `DATABASE_URL`, then run:
```bash
uvicorn api:app --reload --port 8000
```
Interactive Swagger UI: **http://127.0.0.1:8000/docs**

### 2. Frontend (Next.js + Tailwind)
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:3000** (set `NEXT_PUBLIC_API_URL` when deploying).

### 3. Automated Tests (`Pytest`)
```bash
pytest -v
```

---

## Author

**Azeez Ololade Musa (hayZed)**  
Portfolio: [port-frontend-u36j.vercel.app](https://port-frontend-u36j.vercel.app) · GitHub: [@hayZedTech](https://github.com/hayZedTech) · LinkedIn: [azeez-ololade-musa](https://www.linkedin.com/in/azeez-ololade-musa-b0b20925b/)
