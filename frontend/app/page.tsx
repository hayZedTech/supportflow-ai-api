"use client";

import React, { useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type TabId = "triage" | "rag" | "agent" | "stream";

interface TicketAnalysis {
  category: string;
  urgency: string;
  summary: string;
  requires_escalation: boolean;
}

interface TriageResponse {
  customer_email: string | null;
  analysis: TicketAnalysis;
  auto_escalated: boolean;
}

interface UploadResponse {
  filename: string;
  chunks_stored: number;
}

interface DocumentSource {
  filename: string;
  chunk_index: number;
  content: string;
  similarity: number;
}

interface DocAskResponse {
  question: string;
  matched_sources: DocumentSource[];
  answer: string;
}

interface AgentResponse {
  question: string;
  answer: string;
}

export default function SupportFlowPage() {
  const [activeTab, setActiveTab] = useState<TabId>("triage");

  // 1. Ticket Triage state
  const [customerEmail, setCustomerEmail] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<TriageResponse | null>(null);

  // 2. PDF RAG state (Upload + Ask)
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);

  const [docQuestion, setDocQuestion] = useState("");
  const [docAskLoading, setDocAskLoading] = useState(false);
  const [docAskError, setDocAskError] = useState<string | null>(null);
  const [docAskResult, setDocAskResult] = useState<DocAskResponse | null>(null);

  // 3. Order Agent state
  const [agentQuestion, setAgentQuestion] = useState("");
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentResult, setAgentResult] = useState<AgentResponse | null>(null);

  // 4. Live Stream (SSE) state
  const [streamPrompt, setStreamPrompt] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamedText, setStreamedText] = useState("");

  async function handleTriageSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTriageLoading(true);
    setTriageError(null);
    setTriageResult(null);

    try {
      const res = await fetch(`${API_BASE}/api/v1/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: ticketMessage,
          customer_email: customerEmail.trim() ? customerEmail.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`);
      }
      setTriageResult(data);
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : "Failed to triage ticket");
    } finally {
      setTriageLoading(false);
    }
  }

  async function handlePdfUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError("Please choose a .pdf file first.");
      return;
    }

    setUploadLoading(true);
    setUploadError(null);
    setUploadResult(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch(`${API_BASE}/api/v1/documents/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : `Upload failed (${res.status})`);
      }
      setUploadResult(data);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to upload PDF");
    } finally {
      setUploadLoading(false);
    }
  }

  async function handleDocAskSubmit(e: React.FormEvent) {
    e.preventDefault();
    setDocAskLoading(true);
    setDocAskError(null);
    setDocAskResult(null);

    try {
      const res = await fetch(`${API_BASE}/api/v1/documents/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: docQuestion, top_k: 5 }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : `Query failed (${res.status})`);
      }
      setDocAskResult(data);
    } catch (err) {
      setDocAskError(err instanceof Error ? err.message : "Failed to query documents");
    } finally {
      setDocAskLoading(false);
    }
  }

  async function handleAgentSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAgentLoading(true);
    setAgentError(null);
    setAgentResult(null);

    try {
      const res = await fetch(`${API_BASE}/api/v1/agent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: agentQuestion }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : `Agent request failed (${res.status})`);
      }
      setAgentResult(data);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : "Failed to reach order agent");
    } finally {
      setAgentLoading(false);
    }
  }

  async function handleStreamSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStreaming(true);
    setStreamError(null);
    setStreamedText("");

    try {
      const res = await fetch(`${API_BASE}/api/v1/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: streamPrompt }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          typeof errBody?.detail === "string" ? errBody.detail : `Stream failed (${res.status})`
        );
      }

      if (!res.body) {
        throw new Error("Response body stream is unavailable.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;

      while (!finished) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") {
            finished = true;
            break;
          }
          setStreamedText((prev) => prev + payload);
        }
      }

      if (!finished && buffer.startsWith("data: ")) {
        const tailPayload = buffer.slice(6);
        if (tailPayload !== "[DONE]") {
          setStreamedText((prev) => prev + tailPayload);
        }
      }
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : "Stream interrupted");
    } finally {
      setStreaming(false);
    }
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "triage", label: "Ticket Triage" },
    { id: "rag", label: "PDF RAG (pgvector)" },
    { id: "agent", label: "Order Agent" },
    { id: "stream", label: "Live Stream (SSE)" },
  ];

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-100">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <header className="mb-8 flex flex-col gap-2 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              AI Operations Console
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
              SupportFlow AI
            </h1>
          </div>
          <p className="text-xs text-slate-400 font-mono truncate max-w-full">
            API: {API_BASE}
          </p>
        </header>

        <nav
          aria-label="Workspace Tabs"
          className="mb-6 grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-1.5 sm:grid-cols-4"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-sky-500 text-slate-950 shadow-sm shadow-sky-500/30"
                    : "text-slate-300 hover:bg-slate-800 hover:text-sky-300"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* TAB 1: TICKET TRIAGE */}
        {activeTab === "triage" && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-white">Ticket Triage</h2>
            <p className="mt-1 text-sm text-slate-400">
              Classify support tickets, detect urgency, and evaluate automatic escalation.
            </p>

            <form onSubmit={handleTriageSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="customer-email" className="block text-sm font-medium text-slate-300">
                  Customer Email <span className="text-slate-500">(optional)</span>
                </label>
                <input
                  id="customer-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="customer@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
              </div>

              <div>
                <label htmlFor="ticket-message" className="block text-sm font-medium text-slate-300">
                  Support Message
                </label>
                <textarea
                  id="ticket-message"
                  required
                  minLength={5}
                  rows={4}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Describe the customer issue (at least 5 characters)..."
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
              </div>

              <button
                type="submit"
                disabled={triageLoading}
                className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {triageLoading ? "Triaging Ticket..." : "Triage Ticket"}
              </button>
            </form>

            {triageError && (
              <div className="mt-5 rounded-xl border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">
                {triageError}
              </div>
            )}

            {triageResult && (
              <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/90 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <span className="text-xs uppercase tracking-wider text-slate-400">
                      Auto-Escalation Status
                    </span>
                    {triageResult.customer_email && (
                      <p className="mt-0.5 text-xs text-slate-400">
                        Sender: <span className="text-cyan-300">{triageResult.customer_email}</span>
                      </p>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-3.5 py-1 text-xs font-bold uppercase tracking-wide ${
                      triageResult.auto_escalated
                        ? "border border-red-500/50 bg-red-500/20 text-red-300"
                        : "border border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {triageResult.auto_escalated ? "Auto-Escalated: TRUE" : "Auto-Escalated: FALSE"}
                  </span>
                </div>

                <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/60 p-3.5">
                    <dt className="text-xs font-medium uppercase text-slate-400">Category</dt>
                    <dd className="mt-1 text-base font-semibold text-sky-300">
                      {triageResult.analysis.category}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/60 p-3.5">
                    <dt className="text-xs font-medium uppercase text-slate-400">Urgency</dt>
                    <dd className="mt-1 text-base font-semibold text-cyan-300">
                      {triageResult.analysis.urgency}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/60 p-3.5">
                    <dt className="text-xs font-medium uppercase text-slate-400">
                      Requires Escalation
                    </dt>
                    <dd className="mt-1 text-base font-semibold text-white">
                      {triageResult.analysis.requires_escalation ? "Yes" : "No"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 rounded-lg border border-slate-800/90 bg-slate-900/60 p-3.5">
                  <h3 className="text-xs font-medium uppercase text-slate-400">Summary</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-200">
                    {triageResult.analysis.summary}
                  </p>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: PDF RAG (PGVECTOR) */}
        {activeTab === "rag" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Upload Card */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
              <h2 className="text-lg font-semibold text-white">Upload PDF</h2>
              <p className="mt-1 text-sm text-slate-400">
                Chunk, embed, and store a PDF document in PostgreSQL pgvector.
              </p>

              <form onSubmit={handlePdfUpload} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="pdf-upload" className="block text-sm font-medium text-slate-300">
                    Select PDF File
                  </label>
                  <input
                    id="pdf-upload"
                    type="file"
                    accept=".pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      setSelectedFile(file);
                    }}
                    className="mt-1.5 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-300 file:mr-4 file:rounded-md file:border-0 file:bg-sky-500/20 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-sky-300 hover:file:bg-sky-500/30"
                  />
                </div>

                <button
                  type="submit"
                  disabled={uploadLoading}
                  className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {uploadLoading ? "Uploading & Indexing..." : "Upload PDF"}
                </button>
              </form>

              {uploadError && (
                <div className="mt-4 rounded-xl border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">
                  {uploadError}
                </div>
              )}

              {uploadResult && (
                <div className="mt-5 rounded-xl border border-sky-500/30 bg-slate-950/90 p-4 text-sm">
                  <p className="font-semibold text-sky-300">Ingestion Complete</p>
                  <p className="mt-1.5 text-slate-200">
                    <span className="text-slate-400">File:</span> {uploadResult.filename}
                  </p>
                  <p className="mt-1 text-slate-200">
                    <span className="text-slate-400">Chunks Stored:</span>{" "}
                    <span className="font-mono font-semibold text-cyan-300">
                      {uploadResult.chunks_stored}
                    </span>
                  </p>
                </div>
              )}
            </section>

            {/* Ask Card */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
              <h2 className="text-lg font-semibold text-white">Ask Documents</h2>
              <p className="mt-1 text-sm text-slate-400">
                Retrieve top matching chunks with pgvector and generate a grounded answer.
              </p>

              <form onSubmit={handleDocAskSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="doc-question" className="block text-sm font-medium text-slate-300">
                    Question
                  </label>
                  <input
                    id="doc-question"
                    type="text"
                    required
                    minLength={3}
                    value={docQuestion}
                    onChange={(e) => setDocQuestion(e.target.value)}
                    placeholder="Ask a question about your uploaded PDFs..."
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={docAskLoading}
                  className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {docAskLoading ? "Searching & Answering..." : "Ask Documents"}
                </button>
              </form>

              {docAskError && (
                <div className="mt-4 rounded-xl border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">
                  {docAskError}
                </div>
              )}

              {docAskResult && (
                <div className="mt-5 space-y-4 rounded-xl border border-slate-800 bg-slate-950/90 p-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                      Grounded Answer
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-100">
                      {docAskResult.answer}
                    </p>
                  </div>

                  <div className="border-t border-slate-800 pt-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Matched Sources ({docAskResult.matched_sources.length})
                    </h3>
                    <ul className="mt-2.5 space-y-2.5">
                      {docAskResult.matched_sources.map((src, idx) => (
                        <li
                          key={`${src.filename}-${src.chunk_index}-${idx}`}
                          className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-cyan-300">
                            <span>
                              {src.filename} · Chunk #{src.chunk_index}
                            </span>
                            <span className="rounded bg-sky-500/15 px-2 py-0.5 text-sky-300">
                              {(src.similarity * 100).toFixed(1)}% match
                            </span>
                          </div>
                          <p className="mt-1.5 leading-relaxed text-slate-300">{src.content}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: ORDER AGENT */}
        {activeTab === "agent" && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-white">Order Agent</h2>
            <p className="mt-1 text-sm text-slate-400">
              Ask questions that trigger live order lookup tools on the backend.
            </p>

            <form onSubmit={handleAgentSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="agent-question" className="block text-sm font-medium text-slate-300">
                  Customer or Support Prompt
                </label>
                <input
                  id="agent-question"
                  type="text"
                  required
                  minLength={2}
                  value={agentQuestion}
                  onChange={(e) => setAgentQuestion(e.target.value)}
                  placeholder="Where is my order QDF-8821?"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
              </div>

              <button
                type="submit"
                disabled={agentLoading}
                className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {agentLoading ? "Running Agent..." : "Ask Order Agent"}
              </button>
            </form>

            {agentError && (
              <div className="mt-5 rounded-xl border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">
                {agentError}
              </div>
            )}

            {agentResult && (
              <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/90 p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                  Agent Response
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                  {agentResult.answer}
                </p>
              </div>
            )}
          </section>
        )}

        {/* TAB 4: LIVE STREAM (SSE) */}
        {activeTab === "stream" && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-white">Live Stream (SSE)</h2>
            <p className="mt-1 text-sm text-slate-400">
              Stream Server-Sent Events token chunks directly into the response box as they arrive.
            </p>

            <form onSubmit={handleStreamSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="stream-prompt" className="block text-sm font-medium text-slate-300">
                  Prompt
                </label>
                <input
                  id="stream-prompt"
                  type="text"
                  required
                  minLength={2}
                  value={streamPrompt}
                  onChange={(e) => setStreamPrompt(e.target.value)}
                  placeholder="Write a helpful response explaining a delayed shipment..."
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
              </div>

              <button
                type="submit"
                disabled={streaming}
                className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {streaming ? "Streaming..." : "Start Stream"}
              </button>
            </form>

            {streamError && (
              <div className="mt-5 rounded-xl border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">
                {streamError}
              </div>
            )}

            <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/90 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                  Live Output
                </span>
                {streaming && (
                  <span className="text-xs font-mono text-cyan-300 animate-pulse">
                    Receiving tokens...
                  </span>
                )}
              </div>
              <div className="mt-2.5 min-h-[120px] whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                {streamedText || (
                  <span className="text-slate-500">
                    Streamed tokens will appear here live...
                  </span>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}