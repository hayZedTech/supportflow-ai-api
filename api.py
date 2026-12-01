import asyncio  # Runs blocking AI/DB calls in worker threads so FastAPI stays responsive.
from typing import Optional  # Allows optional fields to accept a value or None.
from fastapi import FastAPI, File, HTTPException, UploadFile  # Core app, file uploads, and HTTP errors.
from fastapi.middleware.cors import CORSMiddleware  # Allows browser frontends on other origins to call the API.
from fastapi.responses import StreamingResponse  # Streams chunks incrementally over HTTP (SSE).
from google import genai  # Official Google Gen AI SDK for streaming responses.
from pydantic import BaseModel, Field  # Request/response schemas and validation rules.
from agent import run_support_agent  # Tool-enabled support agent from agent.py.
from pdf_rag import ask_pgvector_docs, ingest_pdf  # PDF ingestion and pgvector Q&A from pdf_rag.py.
from rag import answer_from_docs  # In-memory policy RAG helper from rag.py.
from triage import TicketAnalysis, analyze_customer_message  # Triage schema and analyzer from triage.py.

app = FastAPI(title="AI Support Triage API")  # FastAPI application instance.

# Enable CORS so web frontends (like React/Vite) can send requests to this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class TriageRequest(BaseModel):
    message: str = Field(..., min_length=5)  # Rejects overly short support messages.
    customer_email: Optional[str] = None  # Optional sender email echoed in the response.


class TriageResponse(BaseModel):
    customer_email: Optional[str]
    analysis: TicketAnalysis  # Structured triage result from Gemini.
    auto_escalated: bool  # True when escalation is required or urgency is high.


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3)  # Question to answer from policy documents.
    top_k: int = Field(default=2, ge=1, le=4)  # Number of top matching chunks to return (1 to 4).


class AskResponse(BaseModel):
    question: str
    matched_sources: list[str]  # Matching snippets from rag.py.
    answer: str  # Grounded answer generated from matched_sources.


class AgentRequest(BaseModel):
    question: str = Field(..., min_length=2)  # User question sent to the support agent.


class AgentResponse(BaseModel):
    question: str
    answer: str  # Agent response after any tool calls run.


class UploadResponse(BaseModel):
    filename: str  # Uploaded PDF filename.
    chunks_stored: int  # Number of text chunks embedded and saved in PostgreSQL.


class DocumentSource(BaseModel):
    filename: str  # Source PDF filename.
    chunk_index: int  # Chunk position inside that PDF.
    content: str  # Retrieved chunk text.
    similarity: float  # Cosine similarity score (1 - cosine distance).


class DocAskRequest(BaseModel):
    question: str = Field(..., min_length=3)  # Question to ask against uploaded PDFs.
    top_k: int = Field(default=3, ge=1, le=5)  # Max matching chunks to retrieve (1 to 5).


class DocAskResponse(BaseModel):
    question: str
    matched_sources: list[DocumentSource]  # Ranked chunks returned from pgvector.
    answer: str  # Grounded answer from Gemini.


class StreamRequest(BaseModel):
    prompt: str = Field(..., min_length=2)  # User prompt to stream tokens for.


@app.get("/health", tags=["System"])
def health() -> dict[str, str]:
    return {"status": "ok"}  # Basic service health check.


@app.post("/api/v1/triage", response_model=TriageResponse, tags=["Triage"])
async def triage_ticket(payload: TriageRequest) -> TriageResponse:
    try:
        analysis = await asyncio.to_thread(analyze_customer_message, payload.message)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    auto_escalated = analysis.requires_escalation or (analysis.urgency == "high")
    return TriageResponse(
        customer_email=payload.customer_email,
        analysis=analysis,
        auto_escalated=auto_escalated,
    )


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
        result = await asyncio.to_thread(ask_pgvector_docs, payload.question, payload.top_k)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return DocAskResponse(**result)


# SSE format requires each event separated by a blank line (\n\n) prefixed with "data: "
@app.post("/api/v1/chat/stream", tags=["Streaming"])
async def stream_chat(payload: StreamRequest) -> StreamingResponse:
    def token_generator():
        client = genai.Client()  # Reads GEMINI_API_KEY from the environment.
        stream = client.models.generate_content_stream(
            model="gemini-3.5-flash-lite",
            contents=payload.prompt,
        )
        for chunk in stream:
            if chunk.text:
                yield f"data: {chunk.text}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream")