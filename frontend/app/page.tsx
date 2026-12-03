"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import ResponsiveMobileCard, { MobileCardBadge } from "../components/ResponsiveMobileCard";
import Pagination from "../components/Pagination";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type TabId = "triage" | "queue" | "rag" | "agent" | "stream";

interface Analytics {
  total_tickets: number;
  open_tickets: number;
  high_urgency_open: number;
  resolved_tickets: number;
  indexed_documents: number;
  total_chunks: number;
}

interface TicketAnalysis {
  category: string;
  urgency: "low" | "medium" | "high";
  summary: string;
  requires_escalation: boolean;
}

interface TriageResponse {
  customer_email: string | null;
  analysis: TicketAnalysis;
  auto_escalated: boolean;
  ticket_id?: number | null;
}

interface QueuedTicket {
  id: number;
  customer_email: string | null;
  category: string;
  urgency: "low" | "medium" | "high";
  summary: string;
  auto_escalated: boolean;
  status: "open" | "in_progress" | "resolved";
  created_at: string | null;
}

interface IndexedDoc {
  filename: string;
  chunk_count: number;
  updated_at: string | null;
  preview: string;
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

interface ChatBubble {
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

function formatTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "N/A";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "N/A";
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getUrgencyBadge(urgency: string): MobileCardBadge {
  if (urgency === "high") return { label: "High Urgency", variant: "red" };
  if (urgency === "medium") return { label: "Medium", variant: "amber" };
  return { label: "Low", variant: "emerald" };
}

function getUrgencyPillClass(urgency: string): string {
  if (urgency === "high") return "bg-red-50 text-red-700 border-red-200";
  if (urgency === "medium") return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-emerald-50 text-emerald-700 border-emerald-200";
}

function getTicketStatusClass(status: string): string {
  if (status === "resolved") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (status === "in_progress") return "bg-sky-50 text-sky-700 border-sky-200";
  return "bg-indigo-50 text-indigo-700 border-indigo-200";
}

export default function SupportFlowDashboard() {
  const [activeTab, setActiveTab] = useState<TabId>("triage");
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Tab 1: Ticket Triage & AI Draft Reply
  const [customerEmail, setCustomerEmail] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");
  const [saveToQueue, setSaveToQueue] = useState(true);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageResult, setTriageResult] = useState<TriageResponse | null>(null);
  const [draftReply, setDraftReply] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);

  // Tab 2: Tickets Queue
  const [tickets, setTickets] = useState<QueuedTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketSearch, setTicketSearch] = useState("");
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>("all");
  const [ticketUrgencyFilter, setTicketUrgencyFilter] = useState<string>("all");
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketPageSize, setTicketPageSize] = useState(10);
  const [selectedTicket, setSelectedTicket] = useState<QueuedTicket | null>(null);
  const [modalDraftReply, setModalDraftReply] = useState<string | null>(null);
  const [modalDraftLoading, setModalDraftLoading] = useState(false);

  // Tab 3: PDF Hybrid RAG & Knowledge Base
  const [indexedDocs, setIndexedDocs] = useState<IndexedDoc[]>([]);
  const [docPage, setDocPage] = useState(1);
  const [docPageSize, setDocPageSize] = useState(5);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [ragScopeFilename, setRagScopeFilename] = useState<string>("");
  const [ragQuestion, setRagQuestion] = useState("");
  const [ragLoading, setRagLoading] = useState(false);
  const [ragResult, setRagResult] = useState<DocAskResponse | null>(null);

  // Tab 4: Support Agent (Multi-turn bubbles)
  const [agentMessages, setAgentMessages] = useState<ChatBubble[]>([]);
  const [agentInput, setAgentInput] = useState("");
  const [agentLoading, setAgentLoading] = useState(false);
  const agentScrollRef = useRef<HTMLDivElement | null>(null);
  const agentInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 5: Live SSE Stream (Multi-turn bubbles)
  const [streamMessages, setStreamMessages] = useState<ChatBubble[]>([]);
  const [streamInput, setStreamInput] = useState("");
  const [streamLoading, setStreamLoading] = useState(false);
  const streamScrollRef = useRef<HTMLDivElement | null>(null);
  const streamInputRef = useRef<HTMLInputElement | null>(null);

  function notify(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3500);
  }

  async function copyText(text: string, label = "Copied to clipboard.") {
    try {
      await navigator.clipboard.writeText(text);
      notify(label);
    } catch {
      notify("Copy failed. Please copy manually.");
    }
  }

  async function loadHealth() {
    try {
      const res = await fetch(`${API_BASE}/health`);
      setApiHealthy(res.ok);
    } catch {
      setApiHealthy(false);
    }
  }

  async function loadAnalytics() {
    try {
      const res = await fetch(`${API_BASE}/api/v1/analytics`);
      if (res.ok) setAnalytics(await res.json());
    } catch {
      // handled silently
    }
  }

  async function loadTickets() {
    setLoadingTickets(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/tickets`);
      if (res.ok) setTickets(await res.json());
    } catch {
      // handled by health indicator
    } finally {
      setLoadingTickets(false);
    }
  }

  async function loadDocuments() {
    try {
      const res = await fetch(`${API_BASE}/api/v1/documents`);
      if (res.ok) setIndexedDocs(await res.json());
    } catch {
      // handled silently
    }
  }

  useEffect(() => {
    loadHealth();
    loadAnalytics();
    loadTickets();
    loadDocuments();
  }, []);

  useEffect(() => {
    if (activeTab === "agent" && agentScrollRef.current) {
      requestAnimationFrame(() => {
        agentScrollRef.current?.scrollTo({ top: agentScrollRef.current.scrollHeight, behavior: "smooth" });
      });
    }
  }, [agentMessages, agentLoading, activeTab]);

  useEffect(() => {
    if (activeTab === "stream" && streamScrollRef.current) {
      requestAnimationFrame(() => {
        streamScrollRef.current?.scrollTo({ top: streamScrollRef.current.scrollHeight, behavior: "smooth" });
      });
    }
  }, [streamMessages, streamLoading, activeTab]);

  // Tab 1: Triage Submit
  async function handleTriageSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketMessage.trim() || triageLoading) return;
    setTriageLoading(true);
    setGlobalError(null);
    setDraftReply(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_email: customerEmail.trim() || null,
          message: ticketMessage.trim(),
          save_to_queue: saveToQueue,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `HTTP ${res.status}`);
      }
      const data: TriageResponse = await res.json();
      setTriageResult(data);
      if (saveToQueue) {
        loadTickets();
        loadAnalytics();
        notify(data.ticket_id ? `Ticket #${data.ticket_id} saved to queue.` : "Ticket triaged.");
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Ticket triage failed.");
    } finally {
      setTriageLoading(false);
    }
  }

  async function handleDraftReplyForTriage() {
    if (!triageResult) return;
    setDraftLoading(true);
    setGlobalError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/triage/draft-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: ticketMessage.trim() || triageResult.analysis.summary,
          category: triageResult.analysis.category,
          urgency: triageResult.analysis.urgency,
          customer_email: triageResult.customer_email,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setDraftReply(data.draft_reply);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Could not generate draft reply.");
    } finally {
      setDraftLoading(false);
    }
  }

  async function handleDraftReplyForModal(ticket: QueuedTicket) {
    setModalDraftLoading(true);
    setModalDraftReply(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/triage/draft-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: ticket.summary,
          category: ticket.category,
          urgency: ticket.urgency,
          customer_email: ticket.customer_email,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setModalDraftReply(data.draft_reply);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Draft reply failed.");
    } finally {
      setModalDraftLoading(false);
    }
  }

  // Tab 2: Tickets Queue actions
  async function handleTicketStatusChange(ticketId: number, status: QueuedTicket["status"]) {
    try {
      const res = await fetch(`${API_BASE}/api/v1/tickets/${ticketId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Failed to update status");
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, status } : t)));
      if (selectedTicket?.id === ticketId) setSelectedTicket({ ...selectedTicket, status });
      loadAnalytics();
      notify(`Ticket #${ticketId} marked as ${status.replace("_", " ")}.`);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Status update failed.");
    }
  }

  async function handleDeleteTicket(ticketId: number) {
    if (!window.confirm(`Permanently delete Ticket #${ticketId}?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/tickets/${ticketId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete ticket");
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
      if (selectedTicket?.id === ticketId) setSelectedTicket(null);
      loadAnalytics();
      notify(`Ticket #${ticketId} deleted.`);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  function handleExportTicketsCsv() {
    if (filteredTickets.length === 0) return;
    const headers = ["ID", "Customer Email", "Category", "Urgency", "Escalated", "Status", "Summary", "Created At"];
    const rows = filteredTickets.map((t) => [
      `#${t.id}`,
      `"${(t.customer_email || "").replace(/"/g, '""')}"`,
      t.category,
      t.urgency,
      t.auto_escalated ? "Yes" : "No",
      t.status,
      `"${t.summary.replace(/"/g, '""')}"`,
      `"${formatDateTime(t.created_at)}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "supportflow-tickets.csv";
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${filteredTickets.length} tickets to CSV.`);
  }

  // Tab 3: PDF Upload & Hybrid Search Ask
  async function handlePdfUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile || uploadLoading) return;
    setUploadLoading(true);
    setGlobalError(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      const res = await fetch(`${API_BASE}/api/v1/documents/upload`, { method: "POST", body: formData });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setSelectedFile(null);
      await loadDocuments();
      await loadAnalytics();
      notify(`Indexed "${data.filename}" (${data.chunks_stored} chunks stored).`);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "PDF upload failed.");
    } finally {
      setUploadLoading(false);
    }
  }

  async function handleRagAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!ragQuestion.trim() || ragLoading) return;
    setRagLoading(true);
    setGlobalError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/documents/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: ragQuestion.trim(),
          top_k: 5,
          filename: ragScopeFilename || null,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `HTTP ${res.status}`);
      }
      setRagResult(await res.json());
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Document query failed.");
    } finally {
      setRagLoading(false);
    }
  }

  async function handleDeleteDocument(filename: string) {
    if (!window.confirm(`Delete "${filename}" and all its vector chunks from PostgreSQL?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/documents/${encodeURIComponent(filename)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete document");
      if (ragScopeFilename === filename) setRagScopeFilename("");
      await loadDocuments();
      await loadAnalytics();
      notify(`Deleted "${filename}".`);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  // Tab 4: Support Agent Submit
  async function handleAgentSend(promptOverride?: string) {
    const q = (promptOverride ?? agentInput).trim();
    if (!q || agentLoading) return;
    if (!promptOverride) setAgentInput("");
    setAgentMessages((prev) => [...prev, { role: "user", content: q, created_at: new Date().toISOString() }]);
    setAgentLoading(true);
    setGlobalError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/agent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setAgentMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.answer, created_at: new Date().toISOString() },
      ]);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Agent request failed.");
    } finally {
      setAgentLoading(false);
      agentInputRef.current?.focus();
    }
  }

  // Tab 5: Live SSE Stream Submit
  async function handleStreamSend(promptOverride?: string) {
    const p = (promptOverride ?? streamInput).trim();
    if (!p || streamLoading) return;
    if (!promptOverride) setStreamInput("");

    const now = new Date().toISOString();
    setStreamMessages((prev) => [
      ...prev,
      { role: "user", content: p, created_at: now },
      { role: "assistant", content: "", created_at: now },
    ]);
    setStreamLoading(true);
    setGlobalError(null);

    try {
      const res = await fetch(`${API_BASE}/api/v1/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: p }),
      });
      if (!res.ok || !res.body) throw new Error(`Streaming failed (HTTP ${res.status})`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const ev of events) {
          const lines = ev.split("\n").filter((l) => l.startsWith("data: "));
          for (const line of lines) {
            const token = line.slice(6);
            if (token === "[DONE]") continue;
            setStreamMessages((prev) => {
              const updated = [...prev];
              const lastIdx = updated.length - 1;
              if (lastIdx >= 0 && updated[lastIdx].role === "assistant") {
                updated[lastIdx] = { ...updated[lastIdx], content: updated[lastIdx].content + token };
              }
              return updated;
            });
          }
        }
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Live stream failed.");
    } finally {
      setStreamLoading(false);
      streamInputRef.current?.focus();
    }
  }

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return tickets.filter((t) => {
      if (ticketStatusFilter !== "all" && t.status !== ticketStatusFilter) return false;
      if (ticketUrgencyFilter !== "all" && t.urgency !== ticketUrgencyFilter) return false;
      if (!q) return true;
      return (
        String(t.id).includes(q) ||
        (t.customer_email || "").toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q)
      );
    });
  }, [tickets, ticketSearch, ticketStatusFilter, ticketUrgencyFilter]);

  const paginatedTickets = useMemo(() => {
    const start = (ticketPage - 1) * ticketPageSize;
    return filteredTickets.slice(start, start + ticketPageSize);
  }, [filteredTickets, ticketPage, ticketPageSize]);

  const paginatedDocs = useMemo(() => {
    const start = (docPage - 1) * docPageSize;
    return indexedDocs.slice(start, start + docPageSize);
  }, [indexedDocs, docPage, docPageSize]);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pb-10">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-sm shadow-xs shrink-0">
              SF
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold text-gray-900 truncate">SupportFlow AI</h1>
                <span className="hidden sm:inline-flex text-[10px] font-bold uppercase tracking-wide bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-full">
                  Hybrid RAG + Triage
                </span>
              </div>
              <p className="text-[11px] text-gray-500 truncate">
                AI Ticket Triage, PostgreSQL pgvector PDF Q&amp;A, Tool Agent &amp; SSE Stream
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                apiHealthy === true
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : apiHealthy === false
                  ? "bg-red-50 text-red-700 border-red-200"
                  : "bg-gray-50 text-gray-600 border-gray-200"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  apiHealthy === true ? "bg-emerald-500" : apiHealthy === false ? "bg-red-500" : "bg-gray-400"
                }`}
              />
              <span className="hidden sm:inline">
                {apiHealthy === true ? "API Online" : apiHealthy === false ? "API Offline" : "Checking..."}
              </span>
            </span>

            <a
              href={`${API_BASE}/docs`}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 transition"
            >
              Swagger Docs
            </a>
          </div>
        </div>

        {/* Scrollable Tabs */}
        <div className="max-w-6xl mx-auto px-3 sm:px-6 border-t border-gray-100">
          <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto py-2 whitespace-nowrap">
            {[
              { id: "triage", label: "Ticket Triage" },
              { id: "queue", label: `Tickets Queue (${tickets.length})` },
              { id: "rag", label: `PDF Hybrid RAG (${indexedDocs.length})` },
              { id: "agent", label: "Order Agent" },
              { id: "stream", label: "Live SSE Stream" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as TabId)}
                className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer shrink-0 ${
                  activeTab === tab.id
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 pt-4 sm:pt-6 space-y-5">
        {globalError && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-red-500 font-bold text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {toastMsg && (
          <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium">
            {toastMsg}
          </div>
        )}

        {/* Live Analytics KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Open Tickets</p>
            <p className="text-lg sm:text-xl font-black text-indigo-700 mt-1">{analytics?.open_tickets ?? 0}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{analytics?.resolved_tickets ?? 0} resolved total</p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">High Urgency Open</p>
            <p className="text-lg sm:text-xl font-black text-red-600 mt-1">{analytics?.high_urgency_open ?? 0}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{analytics?.total_tickets ?? 0} total logged</p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Indexed PDF Docs</p>
            <p className="text-lg sm:text-xl font-black text-gray-900 mt-1">{analytics?.indexed_documents ?? 0}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">PostgreSQL pgvector</p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Vector Chunks</p>
            <p className="text-lg sm:text-xl font-black text-sky-700 mt-1">{analytics?.total_chunks ?? 0}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">Hybrid Search ready</p>
          </div>
        </section>

        {/* TAB 1: TICKET TRIAGE & AI DRAFT REPLY */}
        {activeTab === "triage" && (
          <section className="grid lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleTriageSubmit}
              className="lg:col-span-6 bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 shadow-2xs space-y-4"
            >
              <div>
                <h2 className="font-bold text-base text-gray-900">Analyze &amp; Route Support Ticket</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Enforces strict Pydantic JSON classification and optionally logs the ticket straight into PostgreSQL.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: "Checkout 500 Outage",
                    email: "ops@merchant.com",
                    msg: "Checkout is failing with a 500 server error for all customers since 5 PM and payments are blocked!",
                  },
                  {
                    label: "Double Billing",
                    email: "ada@buyer.ng",
                    msg: "I was charged twice on my card for invoice #4091. Please check and refund the extra charge.",
                  },
                  {
                    label: "Feature Request",
                    email: "sam@agency.io",
                    msg: "It would be awesome if we could export weekly ticket analytics directly to Excel.",
                  },
                ].map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setCustomerEmail(sample.email);
                      setTicketMessage(sample.msg);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Customer Email (Optional)</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="customer@company.com"
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Support Ticket Message *</label>
                <textarea
                  rows={5}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Describe the customer issue..."
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2.5 text-sm leading-relaxed focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveToQueue}
                  onChange={(e) => setSaveToQueue(e.target.checked)}
                  className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Save triaged ticket to PostgreSQL Tickets Queue</span>
              </label>

              <button
                type="submit"
                disabled={triageLoading}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2.5 rounded-xl text-sm shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {triageLoading ? "Analyzing Ticket..." : "Run AI Ticket Triage"}
              </button>
            </form>

            <div className="lg:col-span-6 space-y-4">
              <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 shadow-2xs space-y-4">
                <h2 className="font-bold text-base text-gray-900">Structured Triage Output</h2>
                {!triageResult ? (
                  <p className="text-xs sm:text-sm text-gray-400 py-8 text-center">
                    Submit a ticket on the left to inspect its structured category, urgency, escalation status, and AI reply draft.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold uppercase bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {triageResult.analysis.category}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase border ${getUrgencyPillClass(
                          triageResult.analysis.urgency
                        )}`}
                      >
                        Urgency: {triageResult.analysis.urgency}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                          triageResult.auto_escalated
                            ? "bg-red-600 text-white border-red-600"
                            : "bg-gray-100 text-gray-700 border-gray-200"
                        }`}
                      >
                        {triageResult.auto_escalated ? "Auto-Escalated" : "Standard Queue"}
                      </span>
                      {triageResult.ticket_id && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Saved #{triageResult.ticket_id}
                        </span>
                      )}
                    </div>

                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 text-sm text-gray-800">
                      <p className="text-[11px] font-bold uppercase text-gray-500 mb-1">One-Sentence Summary</p>
                      <p>{triageResult.analysis.summary}</p>
                    </div>

                    <button
                      type="button"
                      onClick={handleDraftReplyForTriage}
                      disabled={draftLoading}
                      className="w-full bg-gray-900 hover:bg-gray-800 text-white font-semibold py-2.5 rounded-xl text-xs sm:text-sm disabled:opacity-50 cursor-pointer"
                    >
                      {draftLoading ? "Drafting Customer Reply..." : "Generate AI Customer Email Reply"}
                    </button>

                    {draftReply && (
                      <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-indigo-900">Ready-to-Send Customer Reply</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyText(draftReply, "Reply copied to clipboard.")}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                            >
                              Copy
                            </button>
                            {triageResult.customer_email && (
                              <a
                                href={`mailto:${triageResult.customer_email}?subject=${encodeURIComponent(
                                  `Re: Support Ticket (${triageResult.analysis.category})`
                                )}&body=${encodeURIComponent(draftReply)}`}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                              >
                                Email
                              </a>
                            )}
                          </div>
                        </div>
                        <p className="text-xs sm:text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
                          {draftReply}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 2: TICKETS QUEUE (Inventory_Jimm ResponsiveMobileCard + Desktop Table + Pagination) */}
        {activeTab === "queue" && (
          <section className="space-y-4">
            <div className="bg-white rounded-2xl border border-gray-200 p-3.5 sm:p-4 shadow-2xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <svg
                    className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 103.5 10.5a7.5 7.5 0 0013.15 6.15z"
                    />
                  </svg>
                  <input
                    value={ticketSearch}
                    onChange={(e) => {
                      setTicketSearch(e.target.value);
                      setTicketPage(1);
                    }}
                    placeholder="Search by ticket #, email, category, or summary..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl pl-9 pr-8 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {ticketSearch && (
                    <button
                      type="button"
                      onClick={() => setTicketSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 font-bold text-sm cursor-pointer"
                    >
                      &times;
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={loadTickets}
                    className="px-3 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl cursor-pointer"
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTicketsCsv}
                    disabled={filteredTickets.length === 0}
                    className="px-3.5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl disabled:opacity-40 cursor-pointer"
                  >
                    Export CSV
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {["all", "open", "in_progress", "resolved"].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setTicketStatusFilter(st);
                        setTicketPage(1);
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-semibold capitalize border transition cursor-pointer shrink-0 ${
                        ticketStatusFilter === st
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"
                      }`}
                    >
                      {st.replace("_", " ")}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {["all", "high", "medium", "low"].map((urg) => (
                    <button
                      key={urg}
                      type="button"
                      onClick={() => {
                        setTicketUrgencyFilter(urg);
                        setTicketPage(1);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize border transition cursor-pointer shrink-0 ${
                        ticketUrgencyFilter === urg
                          ? "bg-gray-900 text-white border-gray-900"
                          : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                      }`}
                    >
                      {urg === "all" ? "All Urgencies" : urg}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loadingTickets ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-sm text-gray-500">
                Loading tickets...
              </div>
            ) : (
              <>
                {/* MOBILE VIEW: 3-Tier ResponsiveMobileCard */}
                <div className="block md:hidden space-y-3">
                  {paginatedTickets.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-gray-200 py-12 text-center text-gray-400 text-sm">
                      No tickets match your current filter.
                    </div>
                  ) : (
                    paginatedTickets.map((t) => (
                      <ResponsiveMobileCard
                        key={t.id}
                        avatar={<span className="font-extrabold text-xs">#{t.id}</span>}
                        title={t.customer_email || "Anonymous Customer"}
                        onTitleClick={() => {
                          setSelectedTicket(t);
                          setModalDraftReply(null);
                        }}
                        subtitle={`${formatDateTime(t.created_at)} • ${t.category}`}
                        badge={getUrgencyBadge(t.urgency)}
                        rows={[
                          { label: "Summary", value: t.summary },
                          {
                            label: "Routing",
                            value: t.auto_escalated ? "Escalated (Priority)" : "Standard",
                            highlight: t.auto_escalated,
                          },
                        ]}
                        onView={() => {
                          setSelectedTicket(t);
                          setModalDraftReply(null);
                        }}
                        onDelete={() => handleDeleteTicket(t.id)}
                        extraActions={[
                          <select
                            key="status"
                            value={t.status}
                            onChange={(e) => handleTicketStatusChange(t.id, e.target.value as QueuedTicket["status"])}
                            className="bg-gray-50 border border-gray-300 rounded-lg px-2 py-1 text-xs font-semibold text-gray-800"
                          >
                            <option value="open">open</option>
                            <option value="in_progress">in progress</option>
                            <option value="resolved">resolved</option>
                          </select>,
                        ]}
                      />
                    ))
                  )}
                  {filteredTickets.length > 0 && (
                    <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                      <Pagination
                        currentPage={ticketPage}
                        totalItems={filteredTickets.length}
                        pageSize={ticketPageSize}
                        onPageChange={setTicketPage}
                        onPageSizeChange={setTicketPageSize}
                        itemName="tickets"
                      />
                    </div>
                  )}
                </div>

                {/* DESKTOP VIEW: Full Data Table + Pagination */}
                <div className="hidden md:block bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
                  <div className="overflow-x-auto w-full">
                    <table className="w-full text-left text-xs [&_th]:px-3.5 [&_th]:py-3 [&_td]:px-3.5 [&_td]:py-3">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-200 text-gray-700 text-[11px] font-bold uppercase tracking-wider">
                          <th>Ticket # / Time</th>
                          <th>Customer &amp; Category</th>
                          <th>Summary</th>
                          <th>Urgency</th>
                          <th>Status</th>
                          <th className="text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200">
                        {paginatedTickets.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-gray-400 text-sm">
                              No tickets match your current search or filter.
                            </td>
                          </tr>
                        ) : (
                          paginatedTickets.map((t) => (
                            <tr key={t.id} className="hover:bg-gray-50 transition-colors">
                              <td className="whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedTicket(t);
                                    setModalDraftReply(null);
                                  }}
                                  className="font-bold text-indigo-700 hover:underline cursor-pointer"
                                >
                                  TKT-{t.id}
                                </button>
                                <div className="text-[11px] text-gray-500 mt-0.5">{formatDateTime(t.created_at)}</div>
                              </td>
                              <td>
                                <div className="font-bold text-gray-900">{t.customer_email || "Anonymous"}</div>
                                <div className="text-[11px] uppercase font-semibold text-indigo-600 mt-0.5">
                                  {t.category}
                                </div>
                              </td>
                              <td className="max-w-sm text-gray-800">{t.summary}</td>
                              <td className="whitespace-nowrap">
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${getUrgencyPillClass(
                                    t.urgency
                                  )}`}
                                >
                                  {t.urgency}
                                </span>
                              </td>
                              <td>
                                <select
                                  value={t.status}
                                  onChange={(e) =>
                                    handleTicketStatusChange(t.id, e.target.value as QueuedTicket["status"])
                                  }
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${getTicketStatusClass(
                                    t.status
                                  )}`}
                                >
                                  <option value="open">open</option>
                                  <option value="in_progress">in progress</option>
                                  <option value="resolved">resolved</option>
                                </select>
                              </td>
                              <td className="text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedTicket(t);
                                    setModalDraftReply(null);
                                  }}
                                  className="px-2.5 py-1 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg cursor-pointer"
                                >
                                  View / Reply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTicket(t.id)}
                                  className="px-2.5 py-1 text-xs font-semibold bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg cursor-pointer"
                                >
                                  Delete
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    currentPage={ticketPage}
                    totalItems={filteredTickets.length}
                    pageSize={ticketPageSize}
                    onPageChange={setTicketPage}
                    onPageSizeChange={setTicketPageSize}
                    itemName="tickets"
                  />
                </div>
              </>
            )}
          </section>
        )}

        {/* TAB 3: PDF HYBRID RAG & KNOWLEDGE BASE */}
        {activeTab === "rag" && (
          <section className="space-y-5">
            <div className="grid lg:grid-cols-12 gap-5">
              {/* Upload PDF Card */}
              <form
                onSubmit={handlePdfUpload}
                className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 shadow-2xs space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <span className="inline-block text-[11px] font-bold uppercase bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                    PostgreSQL pgvector + tsvector
                  </span>
                  <h2 className="font-bold text-base text-gray-900">Upload PDF to Knowledge Base</h2>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    PDFs are split into overlapping chunks, embedded with asymmetric Gemini vectors (768-dim), and stored
                    idempotently (re-uploading the same filename cleanly replaces old chunks).
                  </p>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs sm:text-sm text-gray-700 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-semibold hover:file:bg-indigo-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={uploadLoading || !selectedFile}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-50 cursor-pointer"
                >
                  {uploadLoading ? "Extracting & Embedding..." : "Upload & Index PDF"}
                </button>
              </form>

              {/* Ask Questions Card */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-base text-gray-900">Ask Uploaded PDFs (Hybrid Search)</h2>
                  <select
                    value={ragScopeFilename}
                    onChange={(e) => setRagScopeFilename(e.target.value)}
                    className="bg-gray-50 border border-gray-300 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-800 max-w-[240px]"
                  >
                    <option value="">Search: All Indexed PDFs ({indexedDocs.length})</option>
                    {indexedDocs.map((d) => (
                      <option key={d.filename} value={d.filename}>
                        Only: {d.filename}
                      </option>
                    ))}
                  </select>
                </div>

                <form onSubmit={handleRagAsk} className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={ragQuestion}
                    onChange={(e) => setRagQuestion(e.target.value)}
                    placeholder="Ask anything grounded in your uploaded PDFs..."
                    className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                  <button
                    type="submit"
                    disabled={ragLoading}
                    className="bg-sky-600 hover:bg-sky-700 text-white font-bold px-5 py-2.5 rounded-xl text-sm disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {ragLoading ? "Searching..." : "Ask AI"}
                  </button>
                </form>

                {ragResult && (
                  <div className="space-y-3 pt-1">
                    <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase text-indigo-800">Grounded Answer</span>
                        <button
                          type="button"
                          onClick={() => copyText(ragResult.answer, "Answer copied.")}
                          className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                        >
                          Copy
                        </button>
                      </div>
                      <p className="text-sm text-gray-900 whitespace-pre-wrap leading-relaxed">{ragResult.answer}</p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-bold text-gray-600">
                        Top {ragResult.matched_sources.length} Retrieved Chunks (Hybrid Score)
                      </p>
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {ragResult.matched_sources.map((src, idx) => (
                          <div
                            key={idx}
                            className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-gray-800 truncate">
                                {src.filename} (Chunk #{src.chunk_index})
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px] font-bold shrink-0">
                                {(Math.min(src.similarity, 1.0) * 100).toFixed(1)}%
                              </span>
                            </div>
                            <p className="text-gray-600 leading-relaxed">{src.content}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Indexed PDF Documents Table / Mobile Cards */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-gray-900">Indexed PDF Knowledge Base ({indexedDocs.length})</h3>
                <button
                  type="button"
                  onClick={loadDocuments}
                  className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                >
                  Refresh List
                </button>
              </div>

              {/* Mobile Cards */}
              <div className="block md:hidden space-y-3">
                {paginatedDocs.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-gray-200 py-8 text-center text-xs text-gray-400">
                    No PDF documents uploaded yet.
                  </div>
                ) : (
                  paginatedDocs.map((doc) => (
                    <ResponsiveMobileCard
                      key={doc.filename}
                      avatar={<span className="text-xs font-extrabold">PDF</span>}
                      title={doc.filename}
                      subtitle={`Indexed ${formatDateTime(doc.updated_at)}`}
                      badge={{ label: `${doc.chunk_count} chunks`, variant: "indigo" }}
                      rows={[{ label: "Preview", value: `${doc.preview}...` }]}
                      onDelete={() => handleDeleteDocument(doc.filename)}
                      extraActions={[
                        {
                          label: "Ask This Doc",
                          variant: "primary",
                          onClick: () => {
                            setRagScopeFilename(doc.filename);
                            notify(`Scoped Hybrid Search to "${doc.filename}".`);
                          },
                        },
                      ]}
                    />
                  ))
                )}
                {indexedDocs.length > 0 && (
                  <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <Pagination
                      currentPage={docPage}
                      totalItems={indexedDocs.length}
                      pageSize={docPageSize}
                      onPageChange={setDocPage}
                      onPageSizeChange={setDocPageSize}
                      itemName="PDFs"
                    />
                  </div>
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
                <table className="w-full text-left text-xs [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-gray-700 text-[11px] font-bold uppercase tracking-wider">
                      <th>PDF Filename</th>
                      <th>Chunks</th>
                      <th>Content Preview</th>
                      <th>Last Indexed</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {paginatedDocs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-gray-400">
                          No PDF documents uploaded yet.
                        </td>
                      </tr>
                    ) : (
                      paginatedDocs.map((doc) => (
                        <tr key={doc.filename} className="hover:bg-gray-50">
                          <td className="font-bold text-gray-900">{doc.filename}</td>
                          <td>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {doc.chunk_count} chunks
                            </span>
                          </td>
                          <td className="text-gray-600 max-w-md truncate">{doc.preview}...</td>
                          <td className="text-gray-500 whitespace-nowrap">{formatDateTime(doc.updated_at)}</td>
                          <td className="text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setRagScopeFilename(doc.filename);
                                notify(`Scoped Hybrid Search to "${doc.filename}".`);
                              }}
                              className="px-2.5 py-1 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg cursor-pointer"
                            >
                              Ask This Doc
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDocument(doc.filename)}
                              className="px-2.5 py-1 text-xs font-semibold bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg cursor-pointer"
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <Pagination
                  currentPage={docPage}
                  totalItems={indexedDocs.length}
                  pageSize={docPageSize}
                  onPageChange={setDocPage}
                  onPageSizeChange={setDocPageSize}
                  itemName="PDFs"
                />
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: TOOL-CALLING SUPPORT AGENT */}
        {activeTab === "agent" && (
          <section className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm text-gray-900">Tool-Calling Order Support Agent</h2>
                <p className="text-[11px] text-gray-500">
                  Automatically invokes Python tool <code>check_order_status(order_id)</code> when customers ask about an order.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {["Where is order QDF-8821?", "Check order QDF-9004", "What is 15% of 45000?"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleAgentSend(preset)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
                {agentMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAgentMessages([])}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-gray-100 text-gray-600 border border-gray-200 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div ref={agentScrollRef} className="p-4 h-[400px] overflow-y-auto space-y-3 bg-gray-50/70">
              {agentMessages.length === 0 ? (
                <p className="text-center text-xs sm:text-sm text-gray-400 mt-20">
                  Ask the agent about order <code>QDF-8821</code> or <code>QDF-9004</code> to watch automatic function calling in action.
                </p>
              ) : (
                agentMessages.map((m, idx) => (
                  <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm whitespace-pre-wrap shadow-2xs ${
                        m.role === "user"
                          ? "bg-indigo-600 text-white rounded-br-xs"
                          : "bg-white text-gray-900 border border-gray-200 rounded-bl-xs"
                      }`}
                    >
                      <div>{m.content}</div>
                      <div
                        className={`text-[10px] mt-1 text-right ${
                          m.role === "user" ? "text-indigo-200" : "text-gray-400"
                        }`}
                      >
                        {formatTime(m.created_at)}
                      </div>
                    </div>
                  </div>
                ))
              )}
              {agentLoading && <p className="text-xs text-indigo-600 font-semibold animate-pulse">Agent running tools...</p>}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAgentSend();
              }}
              className="p-3 bg-white border-t border-gray-200 flex gap-2"
            >
              <input
                ref={agentInputRef}
                value={agentInput}
                onChange={(e) => setAgentInput(e.target.value)}
                placeholder="Ask about an order ID (e.g. Where is order QDF-8821?)..."
                className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={agentLoading}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm disabled:opacity-50 cursor-pointer shrink-0"
              >
                Send
              </button>
            </form>
          </section>
        )}

        {/* TAB 5: LIVE SSE STREAMING CHAT */}
        {activeTab === "stream" && (
          <section className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm text-gray-900">Live Word-by-Word SSE Streaming</h2>
                <p className="text-[11px] text-gray-500">
                  Streams live Gemini tokens over <code>POST /api/v1/chat/stream</code> (<code>text/event-stream</code>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  "Explain PostgreSQL pgvector Hybrid Search in 3 bullet points.",
                  "Write a polite outage apology email to SaaS customers.",
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleStreamSend(preset)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 cursor-pointer"
                  >
                    {preset.slice(0, 38)}...
                  </button>
                ))}
                {streamMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStreamMessages([])}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-gray-100 text-gray-600 border border-gray-200 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div ref={streamScrollRef} className="p-4 h-[400px] overflow-y-auto space-y-3 bg-gray-50/70">
              {streamMessages.length === 0 ? (
                <p className="text-center text-xs sm:text-sm text-gray-400 mt-20">
                  Send any prompt below to watch tokens stream live over Server-Sent Events.
                </p>
              ) : (
                streamMessages.map((m, idx) => (
                  <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm whitespace-pre-wrap shadow-2xs ${
                        m.role === "user"
                          ? "bg-sky-600 text-white rounded-br-xs"
                          : "bg-white text-gray-900 border border-gray-200 rounded-bl-xs"
                      }`}
                    >
                      <div className="leading-relaxed">
                        {m.content || (streamLoading && idx === streamMessages.length - 1 ? "Streaming..." : "")}
                      </div>
                      <div className="mt-1.5 flex items-center justify-end gap-2 text-[10px]">
                        {m.role === "assistant" && m.content && (
                          <button
                            type="button"
                            onClick={() => copyText(m.content, "Stream reply copied.")}
                            className="text-sky-600 hover:underline font-semibold cursor-pointer"
                          >
                            Copy
                          </button>
                        )}
                        <span className={m.role === "user" ? "text-sky-100" : "text-gray-400"}>
                          {formatTime(m.created_at)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleStreamSend();
              }}
              className="p-3 bg-white border-t border-gray-200 flex gap-2"
            >
              <input
                ref={streamInputRef}
                value={streamInput}
                onChange={(e) => setStreamInput(e.target.value)}
                placeholder="Ask anything to stream word by word..."
                className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="submit"
                disabled={streamLoading}
                className="bg-sky-600 hover:bg-sky-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm disabled:opacity-50 cursor-pointer shrink-0"
              >
                {streamLoading ? "Streaming..." : "Stream"}
              </button>
            </form>
          </section>
        )}
      </main>

      {/* TICKET DETAIL & AI DRAFT REPLY MODAL */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-extrabold text-base text-gray-900">Ticket #{selectedTicket.id}</h2>
                <p className="text-xs text-gray-500 mt-0.5">{formatDateTime(selectedTicket.created_at)}</p>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize ${getUrgencyPillClass(
                  selectedTicket.urgency
                )}`}
              >
                {selectedTicket.urgency} urgency
              </span>
            </div>

            <div className="py-3 border-y border-dashed border-gray-200 space-y-2 text-xs sm:text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-gray-500">Customer</span>
                <span className="font-bold text-gray-900 text-right">{selectedTicket.customer_email || "Anonymous"}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-500">Category</span>
                <span className="font-semibold uppercase text-indigo-700">{selectedTicket.category}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-500">Status</span>
                <span className="font-semibold capitalize text-gray-900">{selectedTicket.status.replace("_", " ")}</span>
              </div>
              <div className="pt-1">
                <span className="text-gray-500 block mb-1">Summary</span>
                <p className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-gray-800 leading-relaxed">
                  {selectedTicket.summary}
                </p>
              </div>
            </div>

            {modalDraftReply && (
              <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-900">AI Drafted Customer Reply</span>
                  <button
                    type="button"
                    onClick={() => copyText(modalDraftReply, "Draft reply copied.")}
                    className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                  >
                    Copy
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
                  {modalDraftReply}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleDraftReplyForModal(selectedTicket)}
                disabled={modalDraftLoading}
                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {modalDraftLoading ? "Drafting Reply..." : "Draft AI Reply"}
              </button>
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-gray-300 text-gray-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
