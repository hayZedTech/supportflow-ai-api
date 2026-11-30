import asyncio  # Runs synchronous AI/embedding functions in worker threads so requests stay non-blocking.
from typing import Optional  # Allows optional fields to accept either a value or None.
from fastapi import FastAPI, HTTPException  # Core web app class and HTTP error responses.
from pydantic import BaseModel, Field  # Request/response validation models and field constraints.
from agent import run_support_agent  # Tool-calling support agent from agent.py.
from rag import answer_from_docs  # Embedding + grounded Q&A function from rag.py.
from triage import TicketAnalysis, analyze_customer_message  # Ticket schema and analyzer from triage.py.

app = FastAPI(title="AI Support Triage API")  # Main FastAPI application instance.


class TriageRequest(BaseModel):
    message: str = Field(..., min_length=5)  # Rejects overly short support messages.
    customer_email: Optional[str] = None  # Optional sender email echoed in the response.


class TriageResponse(BaseModel):
    customer_email: Optional[str]
    analysis: TicketAnalysis  # Structured triage output from Gemini.
    auto_escalated: bool  # True when escalation is required or urgency is high.


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3)  # Question to answer from policy documents.
    top_k: int = Field(default=2, ge=1, le=4)  # Number of top matching chunks to retrieve (1 to 4).


class AskResponse(BaseModel):
    question: str
    matched_sources: list[str]  # Policy snippets retrieved via cosine similarity.
    answer: str  # Grounded answer generated from matched_sources.


class AgentRequest(BaseModel):
    question: str = Field(..., min_length=2)  # User prompt sent to the tool-enabled agent.


class AgentResponse(BaseModel):
    question: str
    answer: str  # Final reply after any tool calls complete.


@app.get("/health", tags=["System"])
def health() -> dict[str, str]:
    return {"status": "ok"}  # Lightweight liveness check.


@app.post("/api/v1/triage", response_model=TriageResponse, tags=["Triage"])
async def triage_ticket(payload: TriageRequest) -> TriageResponse:
    try:
        analysis = await asyncio.to_thread(analyze_customer_message, payload.message)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc  # Surface AI failures cleanly.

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

    return AskResponse(**result)  # Unpacks question, matched_sources, and answer into AskResponse.


@app.post("/api/v1/agent", response_model=AgentResponse, tags=["Agent"])
async def ask_agent(payload: AgentRequest) -> AgentResponse:
    try:
        answer = await asyncio.to_thread(run_support_agent, payload.question)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return AgentResponse(question=payload.question, answer=answer)