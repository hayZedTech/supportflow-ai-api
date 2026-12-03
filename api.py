import asyncio
import os
from typing import Literal, Optional
import psycopg2
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from google import genai
from pydantic import BaseModel, Field
from agent import run_support_agent
from pdf_rag import ask_pgvector_docs, delete_indexed_document, ingest_pdf, list_indexed_documents
from rag import answer_from_docs
from triage import TicketAnalysis, analyze_customer_message, draft_support_reply

load_dotenv()
DB_URL = os.environ["DATABASE_URL"]

app = FastAPI(title="SupportFlow AI: Triage, Hybrid PDF RAG & Agent API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class TriageRequest(BaseModel):
    message: str = Field(..., min_length=5)
    customer_email: Optional[str] = None
    save_to_queue: bool = False


class TriageResponse(BaseModel):
    customer_email: Optional[str]
    analysis: TicketAnalysis
    auto_escalated: bool
    ticket_id: Optional[int] = None


class DraftReplyRequest(BaseModel):
    message: str = Field(..., min_length=5)
    category: str = "bug"
    urgency: str = "medium"
    customer_email: Optional[str] = None


class DraftReplyResponse(BaseModel):
    draft_reply: str


class TicketStatusUpdate(BaseModel):
    status: Literal["open", "in_progress", "resolved"]


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3)
    top_k: int = Field(default=2, ge=1, le=4)


class AskResponse(BaseModel):
    question: str
    matched_sources: list[str]
    answer: str


class AgentRequest(BaseModel):
    question: str = Field(..., min_length=2)


class AgentResponse(BaseModel):
    question: str
    answer: str


class UploadResponse(BaseModel):
    filename: str
    chunks_stored: int


class DocumentSource(BaseModel):
    filename: str
    chunk_index: int
    content: str
    similarity: float


class DocAskRequest(BaseModel):
    question: str = Field(..., min_length=3)
    top_k: int = Field(default=5, ge=1, le=5)
    filename: Optional[str] = None


class DocAskResponse(BaseModel):
    question: str
    matched_sources: list[DocumentSource]
    answer: str


class StreamRequest(BaseModel):
    prompt: str = Field(..., min_length=2)


def persist_ticket(customer_email: Optional[str], analysis: TicketAnalysis, auto_escalated: bool) -> int:
    sql = """
        INSERT INTO escalated_tickets (customer_email, category, urgency, summary, auto_escalated, status)
        VALUES (%s, %s, %s, %s, %s, 'open')
        RETURNING id
    """
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(sql, (customer_email or "anonymous@support.local", analysis.category, analysis.urgency, analysis.summary, auto_escalated))
        return int(cur.fetchone()[0])


def fetch_all_tickets() -> list[dict]:
    sql = """
        SELECT id, customer_email, category, urgency, summary, auto_escalated, COALESCE(status, 'open'), created_at
        FROM escalated_tickets
        ORDER BY created_at DESC
    """
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(sql)
        rows = cur.fetchall()
    return [
        {
            "id": r[0],
            "customer_email": r[1],
            "category": r[2],
            "urgency": r[3],
            "summary": r[4],
            "auto_escalated": bool(r[5]),
            "status": r[6],
            "created_at": r[7].isoformat() if r[7] else None,
        }
        for r in rows
    ]


def update_ticket_status_in_db(ticket_id: int, status: str) -> dict | None:
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE escalated_tickets SET status = %s WHERE id = %s RETURNING id, status",
            (status, ticket_id),
        )
        row = cur.fetchone()
    if not row:
        return None
    return {"id": row[0], "status": row[1]}


def delete_ticket_in_db(ticket_id: int) -> int | None:
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM escalated_tickets WHERE id = %s RETURNING id", (ticket_id,))
        row = cur.fetchone()
    return int(row[0]) if row else None


def fetch_analytics() -> dict:
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                COUNT(*) AS total_tickets,
                COUNT(*) FILTER (WHERE COALESCE(status, 'open') != 'resolved') AS open_tickets,
                COUNT(*) FILTER (WHERE urgency = 'high' AND COALESCE(status, 'open') != 'resolved') AS high_urgency_open,
                COUNT(*) FILTER (WHERE COALESCE(status, 'open') = 'resolved') AS resolved_tickets
            FROM escalated_tickets
            """
        )
        t_row = cur.fetchone()

        cur.execute("SELECT COUNT(DISTINCT filename), COUNT(*) FROM document_chunks")
        d_row = cur.fetchone()

    return {
        "total_tickets": int(t_row[0] or 0),
        "open_tickets": int(t_row[1] or 0),
        "high_urgency_open": int(t_row[2] or 0),
        "resolved_tickets": int(t_row[3] or 0),
        "indexed_documents": int(d_row[0] or 0),
        "total_chunks": int(d_row[1] or 0),
    }


@app.get("/health", tags=["System"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/v1/analytics", tags=["Analytics"])
async def get_analytics() -> dict:
    try:
        return await asyncio.to_thread(fetch_analytics)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/v1/triage", response_model=TriageResponse, tags=["Triage"])
async def triage_ticket(payload: TriageRequest) -> TriageResponse:
    try:
        analysis = await asyncio.to_thread(analyze_customer_message, payload.message)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    auto_escalated = analysis.requires_escalation or (analysis.urgency == "high")
    ticket_id: Optional[int] = None
    if payload.save_to_queue:
        try:
            ticket_id = await asyncio.to_thread(persist_ticket, payload.customer_email, analysis, auto_escalated)
        except Exception:
            ticket_id = None

    return TriageResponse(
        customer_email=payload.customer_email,
        analysis=analysis,
        auto_escalated=auto_escalated,
        ticket_id=ticket_id,
    )


@app.post("/api/v1/triage/draft-reply", response_model=DraftReplyResponse, tags=["Triage"])
async def create_draft_reply(payload: DraftReplyRequest) -> DraftReplyResponse:
    try:
        reply = await asyncio.to_thread(
            draft_support_reply, payload.message, payload.category, payload.urgency, payload.customer_email
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return DraftReplyResponse(draft_reply=reply)


@app.get("/api/v1/tickets", tags=["Tickets Queue"])
async def list_tickets() -> list[dict]:
    try:
        return await asyncio.to_thread(fetch_all_tickets)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.patch("/api/v1/tickets/{ticket_id}/status", tags=["Tickets Queue"])
async def update_ticket_status(ticket_id: int, payload: TicketStatusUpdate) -> dict:
    updated = await asyncio.to_thread(update_ticket_status_in_db, ticket_id, payload.status)
    if not updated:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    return updated


@app.delete("/api/v1/tickets/{ticket_id}", tags=["Tickets Queue"])
async def delete_ticket(ticket_id: int) -> dict:
    deleted_id = await asyncio.to_thread(delete_ticket_in_db, ticket_id)
    if not deleted_id:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    return {"deleted_id": deleted_id}


@app.post("/api/v1/ask", response_model=AskResponse, tags=["RAG"])
async def ask_docs(payload: AskRequest) -> AskResponse:
    try:
        result = await asyncio.to_thread(answer_from_docs, payload.question, payload.top_k)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return AskResponse(**result)


@app.post("/api/v1/agent", response_model=AgentResponse, tags=["Agent"])
async def ask_agent(payload: AgentRequest) -> AgentResponse:
    try:
        answer = await asyncio.to_thread(run_support_agent, payload.question)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return AgentResponse(question=payload.question, answer=answer)


@app.get("/api/v1/documents", tags=["PDF RAG (pgvector)"])
async def list_documents() -> list[dict]:
    try:
        return await asyncio.to_thread(list_indexed_documents)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.delete("/api/v1/documents/{filename}", tags=["PDF RAG (pgvector)"])
async def delete_document(filename: str) -> dict:
    deleted = await asyncio.to_thread(delete_indexed_document, filename)
    if deleted == 0:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"filename": filename, "chunks_deleted": deleted}


@app.post("/api/v1/documents/upload", response_model=UploadResponse, tags=["PDF RAG (pgvector)"])
async def upload_document(file: UploadFile = File(...)) -> UploadResponse:
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only .pdf files are supported.")
    try:
        pdf_bytes = await file.read()
        result = await asyncio.to_thread(ingest_pdf, pdf_bytes, file.filename)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return UploadResponse(**result)


@app.post("/api/v1/documents/ask", response_model=DocAskResponse, tags=["PDF RAG (pgvector)"])
async def ask_uploaded_documents(payload: DocAskRequest) -> DocAskResponse:
    try:
        result = await asyncio.to_thread(ask_pgvector_docs, payload.question, payload.top_k, payload.filename)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return DocAskResponse(**result)


@app.post("/api/v1/chat/stream", tags=["Streaming"])
async def stream_chat(payload: StreamRequest) -> StreamingResponse:
    def token_generator():
        client = genai.Client()
        stream = client.models.generate_content_stream(
            model="gemini-3.5-flash-lite",
            contents=payload.prompt,
        )
        for chunk in stream:
            if chunk.text:
                yield f"data: {chunk.text}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream")
