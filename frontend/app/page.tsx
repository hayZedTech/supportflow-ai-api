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
  if (urgency === "high") return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30";
  if (urgency === "medium") return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30";
  return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30";
}

function getTicketStatusClass(status: string): string {
  if (status === "resolved") return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30";
  if (status === "in_progress") return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30";
  return "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-200 dark:border-blue-500/30";
}

export default function SupportFlowDashboard() {
  const [darkMode, setDarkMode] = useState(false);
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
    const saved = window.localStorage.getItem("supportflow_theme");
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = saved ? saved === "dark" : prefersDark;
    setDarkMode(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  function toggleTheme() {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      window.localStorage.setItem("supportflow_theme", next ? "dark" : "light");
      return next;
    });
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white pb-10">
      {/* Executive Dark Top Header + Clean Light Sub-Navigation */}
      <header className="sticky top-0 z-30 shadow-xs">
        <div className="bg-slate-900 text-white border-b border-slate-800">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                SF
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                    SupportFlow AI
                  </h1>
                  <span className="hidden sm:inline-flex text-[10px] font-semibold uppercase tracking-wider bg-blue-500/20 text-blue-200 border border-blue-400/30 px-2 py-0.5 rounded-full">
                    Hybrid RAG + Triage
                  </span>
                </div>
                <p className="text-[11px] text-slate-200 font-medium truncate">
                  AI Ticket Triage, PostgreSQL pgvector PDF Q&amp;A, Tool Agent &amp; SSE Stream
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  apiHealthy === true
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                    : apiHealthy === false
                    ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                    : "bg-white/10 text-slate-300 border-white/15"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    apiHealthy === true ? "bg-emerald-400" : apiHealthy === false ? "bg-rose-400" : "bg-slate-400"
                  }`}
                />
                <span className="hidden sm:inline">
                  {apiHealthy === true ? "API Online" : apiHealthy === false ? "API Offline" : "Checking..."}
                </span>
              </span>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle dark mode"
                title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition cursor-pointer"
              >
                {darkMode ? (
                  <svg className="w-4 h-4 text-amber-300" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                    />
                  </svg>
                ) : (
                  <svg className="w-4 h-4 text-blue-200" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
                    />
                  </svg>
                )}
              </button>

              <a
                href={`${API_BASE}/docs`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/15 transition"
              >
                Swagger Docs
              </a>
            </div>
          </div>
        </div>

        {/* Clean White Underline Tab Bar */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700/80">
          <div className="max-w-6xl mx-auto px-3 sm:px-6">
            <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto whitespace-nowrap">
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
                  className={`px-3.5 py-3 text-xs sm:text-sm font-semibold border-b-2 transition cursor-pointer shrink-0 ${
                    activeTab === tab.id
                      ? "border-blue-600 dark:border-blue-500 text-blue-700 dark:text-blue-200"
                      : "border-transparent text-slate-700 dark:text-white/90 hover:text-slate-950 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-500"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 pt-5 space-y-5">
        {globalError && (
          <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-rose-500 font-bold text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {toastMsg && (
          <div className="bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium shadow-sm">
            {toastMsg}
          </div>
        )}

        {/* Live Analytics KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 border-t-2 border-t-blue-600 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-white/90">Open Tickets</p>
            <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{analytics?.open_tickets ?? 0}</p>
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-200 mt-0.5">{analytics?.resolved_tickets ?? 0} resolved total</p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 border-t-2 border-t-rose-500 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-white/90">High Urgency Open</p>
            <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{analytics?.high_urgency_open ?? 0}</p>
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-200 mt-0.5">{analytics?.total_tickets ?? 0} total logged</p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 border-t-2 border-t-slate-800 dark:border-t-slate-400 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-white/90">Indexed PDF Docs</p>
            <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{analytics?.indexed_documents ?? 0}</p>
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-200 mt-0.5">PostgreSQL pgvector</p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 border-t-2 border-t-emerald-500 p-3.5 sm:p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-white/90">Vector Chunks</p>
            <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{analytics?.total_chunks ?? 0}</p>
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-200 mt-0.5">Hybrid Search ready</p>
          </div>
        </section>

        {/* TAB 1: TICKET TRIAGE & AI DRAFT REPLY */}
        {activeTab === "triage" && (
          <section className="grid lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleTriageSubmit}
              className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 sm:p-5 shadow-2xs space-y-4"
            >
              <div>
                <h2 className="font-bold text-base text-slate-900">Analyze &amp; Route Support Ticket</h2>
                <p className="text-xs text-slate-500 dark:text-slate-200 mt-0.5">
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
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30 cursor-pointer"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Email (Optional)</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="customer@company.com"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl px-3 py-2 text-sm focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Support Ticket Message *</label>
                <textarea
                  rows={5}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Describe the customer issue..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl px-3.5 py-2.5 text-sm leading-relaxed focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  required
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveToQueue}
                  onChange={(e) => setSaveToQueue(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 dark:text-blue-200 focus:ring-blue-600"
                />
                <span>Save triaged ticket to PostgreSQL Tickets Queue</span>
              </label>

              <button
                type="submit"
                disabled={triageLoading}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl text-sm shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {triageLoading ? "Analyzing Ticket..." : "Run AI Ticket Triage"}
              </button>
            </form>

            <div className="lg:col-span-6 space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 sm:p-5 shadow-2xs space-y-4">
                <h2 className="font-bold text-base text-slate-900">Structured Triage Output</h2>
                {!triageResult ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-200 font-medium py-8 text-center">
                    Submit a ticket on the left to inspect its structured category, urgency, escalation status, and AI reply draft.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold uppercase bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30">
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
                            ? "bg-rose-600 text-white border-rose-600"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-100 border-slate-200 dark:border-slate-700"
                        }`}
                      >
                        {triageResult.auto_escalated ? "Auto-Escalated" : "Standard Queue"}
                      </span>
                      {triageResult.ticket_id && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                          Saved #{triageResult.ticket_id}
                        </span>
                      )}
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 text-sm text-slate-800 dark:text-white">
                      <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-200 mb-1">One-Sentence Summary</p>
                      <p>{triageResult.analysis.summary}</p>
                    </div>

                    <button
                      type="button"
                      onClick={handleDraftReplyForTriage}
                      disabled={draftLoading}
                      className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white font-semibold py-2.5 rounded-xl text-xs sm:text-sm disabled:opacity-50 cursor-pointer"
                    >
                      {draftLoading ? "Drafting Customer Reply..." : "Generate AI Customer Email Reply"}
                    </button>

                    {draftReply && (
                      <div className="bg-blue-50/60 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 rounded-xl p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">Ready-to-Send Customer Reply</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyText(draftReply, "Reply copied to clipboard.")}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              Copy
                            </button>
                            {triageResult.customer_email && (
                              <a
                                href={`mailto:${triageResult.customer_email}?subject=${encodeURIComponent(
                                  `Re: Support Ticket (${triageResult.analysis.category})`
                                )}&body=${encodeURIComponent(draftReply)}`}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
                              >
                                Email
                              </a>
                            )}
                          </div>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-800 dark:text-white whitespace-pre-wrap leading-relaxed">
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
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-3.5 sm:p-4 shadow-2xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <svg
                    className="w-4 h-4 text-slate-500 dark:text-slate-200 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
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
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl pl-9 pr-8 py-2 text-xs sm:text-sm focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {ticketSearch && (
                    <button
                      type="button"
                      onClick={() => setTicketSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-200 hover:text-slate-800 dark:hover:text-white font-bold text-sm cursor-pointer"
                    >
                      &times;
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={loadTickets}
                    className="px-3 py-2 text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-white rounded-xl cursor-pointer"
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTicketsCsv}
                    disabled={filteredTickets.length === 0}
                    className="px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl disabled:opacity-40 cursor-pointer"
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
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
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
                          ? "bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600"
                          : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:hover:bg-slate-700"
                      }`}
                    >
                      {urg === "all" ? "All Urgencies" : urg}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loadingTickets ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-10 text-center text-sm text-slate-500 dark:text-slate-200">
                Loading tickets...
              </div>
            ) : (
              <>
                {/* MOBILE VIEW: 3-Tier ResponsiveMobileCard */}
                <div className="block md:hidden space-y-3">
                  {paginatedTickets.length === 0 ? (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 py-12 text-center text-slate-500 dark:text-slate-200 font-medium text-sm">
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
                            className="bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 dark:text-white"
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
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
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
                <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs overflow-hidden">
                  <div className="overflow-x-auto w-full">
                    <table className="w-full text-left text-xs [&_th]:px-3.5 [&_th]:py-3 [&_td]:px-3.5 [&_td]:py-3">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700/80 text-slate-700 text-[11px] font-bold uppercase tracking-wider">
                          <th>Ticket # / Time</th>
                          <th>Customer &amp; Category</th>
                          <th>Summary</th>
                          <th>Urgency</th>
                          <th>Status</th>
                          <th className="text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {paginatedTickets.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-slate-500 dark:text-slate-200 font-medium text-sm">
                              No tickets match your current search or filter.
                            </td>
                          </tr>
                        ) : (
                          paginatedTickets.map((t) => (
                            <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                              <td className="whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedTicket(t);
                                    setModalDraftReply(null);
                                  }}
                                  className="font-bold text-blue-700 hover:underline cursor-pointer"
                                >
                                  TKT-{t.id}
                                </button>
                                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-200 mt-0.5">{formatDateTime(t.created_at)}</div>
                              </td>
                              <td>
                                <div className="font-bold text-slate-900">{t.customer_email || "Anonymous"}</div>
                                <div className="text-[11px] uppercase font-semibold text-blue-600 dark:text-blue-200 mt-0.5">
                                  {t.category}
                                </div>
                              </td>
                              <td className="max-w-sm text-slate-800 dark:text-white">{t.summary}</td>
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
                                  className="px-2.5 py-1 text-xs font-semibold bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30 rounded-lg cursor-pointer"
                                >
                                  View / Reply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTicket(t.id)}
                                  className="px-2.5 py-1 text-xs font-semibold bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 rounded-lg cursor-pointer"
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
                className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 sm:p-5 shadow-2xs space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <span className="inline-block text-[11px] font-bold uppercase bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30 px-2.5 py-0.5 rounded-full">
                    PostgreSQL pgvector + tsvector
                  </span>
                  <h2 className="font-bold text-base text-slate-900">Upload PDF to Knowledge Base</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    PDFs are split into overlapping chunks, embedded with asymmetric Gemini vectors (768-dim), and stored
                    idempotently (re-uploading the same filename cleanly replaces old chunks).
                  </p>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs sm:text-sm text-slate-700 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-blue-50 file:text-blue-700 file:font-semibold hover:file:bg-indigo-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={uploadLoading || !selectedFile}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-50 cursor-pointer"
                >
                  {uploadLoading ? "Extracting & Embedding..." : "Upload & Index PDF"}
                </button>
              </form>

              {/* Ask Questions Card */}
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 sm:p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-base text-slate-900">Ask Uploaded PDFs (Hybrid Search)</h2>
                  <select
                    value={ragScopeFilename}
                    onChange={(e) => setRagScopeFilename(e.target.value)}
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-white max-w-[240px]"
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
                    className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    required
                  />
                  <button
                    type="submit"
                    disabled={ragLoading}
                    className="bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-xl text-sm disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {ragLoading ? "Searching..." : "Ask AI"}
                  </button>
                </form>

                {ragResult && (
                  <div className="space-y-3 pt-1">
                    <div className="bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase text-blue-800 dark:text-blue-200">Grounded Answer</span>
                        <button
                          type="button"
                          onClick={() => copyText(ragResult.answer, "Answer copied.")}
                          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          Copy
                        </button>
                      </div>
                      <p className="text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">{ragResult.answer}</p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-600">
                        Top {ragResult.matched_sources.length} Retrieved Chunks (Hybrid Score)
                      </p>
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {ragResult.matched_sources.map((src, idx) => (
                          <div
                            key={idx}
                            className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-800 dark:text-white truncate">
                                {src.filename} (Chunk #{src.chunk_index})
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 font-mono text-[10px] font-bold shrink-0">
                                {(Math.min(src.similarity, 1.0) * 100).toFixed(1)}%
                              </span>
                            </div>
                            <p className="text-slate-600 leading-relaxed">{src.content}</p>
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
                <h3 className="text-sm font-bold text-slate-900">Indexed PDF Knowledge Base ({indexedDocs.length})</h3>
                <button
                  type="button"
                  onClick={loadDocuments}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Refresh List
                </button>
              </div>

              {/* Mobile Cards */}
              <div className="block md:hidden space-y-3">
                {paginatedDocs.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 py-8 text-center text-xs font-medium text-slate-500 dark:text-slate-200">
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
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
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
              <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs overflow-hidden">
                <table className="w-full text-left text-xs [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700/80 text-slate-700 text-[11px] font-bold uppercase tracking-wider">
                      <th>PDF Filename</th>
                      <th>Chunks</th>
                      <th>Content Preview</th>
                      <th>Last Indexed</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {paginatedDocs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center font-medium text-slate-500 dark:text-slate-200">
                          No PDF documents uploaded yet.
                        </td>
                      </tr>
                    ) : (
                      paginatedDocs.map((doc) => (
                        <tr key={doc.filename} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="font-bold text-slate-900">{doc.filename}</td>
                          <td>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30">
                              {doc.chunk_count} chunks
                            </span>
                          </td>
                          <td className="text-slate-600 max-w-md truncate">{doc.preview}...</td>
                          <td className="text-slate-500 dark:text-slate-200 whitespace-nowrap">{formatDateTime(doc.updated_at)}</td>
                          <td className="text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setRagScopeFilename(doc.filename);
                                notify(`Scoped Hybrid Search to "${doc.filename}".`);
                              }}
                              className="px-2.5 py-1 text-xs font-semibold bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30 rounded-lg cursor-pointer"
                            >
                              Ask This Doc
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDocument(doc.filename)}
                              className="px-2.5 py-1 text-xs font-semibold bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 rounded-lg cursor-pointer"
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
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm text-slate-900">Tool-Calling Order Support Agent</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-200">
                  Automatically invokes Python tool <code>check_order_status(order_id)</code> when customers ask about an order.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {["Where is order QDF-8821?", "Check order QDF-9004", "What is 15% of 45000?"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleAgentSend(preset)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-500/30 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
                {agentMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAgentMessages([])}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-100 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div ref={agentScrollRef} className="p-4 h-[400px] overflow-y-auto space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
              {agentMessages.length === 0 ? (
                <p className="text-center text-xs sm:text-sm text-slate-500 dark:text-slate-200 font-medium mt-20">
                  Ask the agent about order <code>QDF-8821</code> or <code>QDF-9004</code> to watch automatic function calling in action.
                </p>
              ) : (
                agentMessages.map((m, idx) => (
                  <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm whitespace-pre-wrap shadow-2xs ${
                        m.role === "user"
                          ? "bg-blue-600 text-white rounded-br-xs"
                          : "bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-bl-xs"
                      }`}
                    >
                      <div>{m.content}</div>
                      <div
                        className={`text-[10px] mt-1 text-right font-medium ${
                          m.role === "user" ? "text-blue-100" : "text-slate-500 dark:text-slate-200"
                        }`}
                      >
                        {formatTime(m.created_at)}
                      </div>
                    </div>
                  </div>
                ))
              )}
              {agentLoading && <p className="text-xs text-blue-600 dark:text-blue-200 font-semibold animate-pulse">Agent running tools...</p>}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAgentSend();
              }}
              className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 flex gap-2"
            >
              <input
                ref={agentInputRef}
                value={agentInput}
                onChange={(e) => setAgentInput(e.target.value)}
                placeholder="Ask about an order ID (e.g. Where is order QDF-8821?)..."
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={agentLoading}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm disabled:opacity-50 cursor-pointer shrink-0"
              >
                Send
              </button>
            </form>
          </section>
        )}

        {/* TAB 5: LIVE SSE STREAMING CHAT */}
        {activeTab === "stream" && (
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm text-slate-900">Live Word-by-Word SSE Streaming</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-200">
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
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-white border border-slate-200 cursor-pointer"
                  >
                    {preset.slice(0, 38)}...
                  </button>
                ))}
                {streamMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStreamMessages([])}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-100 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div ref={streamScrollRef} className="p-4 h-[400px] overflow-y-auto space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
              {streamMessages.length === 0 ? (
                <p className="text-center text-xs sm:text-sm text-slate-500 dark:text-slate-200 font-medium mt-20">
                  Send any prompt below to watch tokens stream live over Server-Sent Events.
                </p>
              ) : (
                streamMessages.map((m, idx) => (
                  <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm whitespace-pre-wrap shadow-2xs ${
                        m.role === "user"
                          ? "bg-slate-900 text-white rounded-br-xs"
                          : "bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-bl-xs"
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
                            className="text-blue-600 dark:text-blue-200 hover:underline font-semibold cursor-pointer"
                          >
                            Copy
                          </button>
                        )}
                        <span className={m.role === "user" ? "text-slate-200 font-medium" : "text-slate-500 dark:text-slate-200 font-medium"}>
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
              className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 flex gap-2"
            >
              <input
                ref={streamInputRef}
                value={streamInput}
                onChange={(e) => setStreamInput(e.target.value)}
                placeholder="Ask anything to stream word by word..."
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={streamLoading}
                className="bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm disabled:opacity-50 cursor-pointer shrink-0"
              >
                {streamLoading ? "Streaming..." : "Stream"}
              </button>
            </form>
          </section>
        )}
      </main>

      {/* TICKET DETAIL & AI DRAFT REPLY MODAL */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xl w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-extrabold text-base text-slate-900">Ticket #{selectedTicket.id}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-200 mt-0.5">{formatDateTime(selectedTicket.created_at)}</p>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize ${getUrgencyPillClass(
                  selectedTicket.urgency
                )}`}
              >
                {selectedTicket.urgency} urgency
              </span>
            </div>

            <div className="py-3 border-y border-dashed border-slate-200 dark:border-slate-700/80 space-y-2 text-xs sm:text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-200">Customer</span>
                <span className="font-bold text-slate-900 text-right">{selectedTicket.customer_email || "Anonymous"}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-200">Category</span>
                <span className="font-semibold uppercase text-blue-700">{selectedTicket.category}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-200">Status</span>
                <span className="font-semibold capitalize text-slate-900">{selectedTicket.status.replace("_", " ")}</span>
              </div>
              <div className="pt-1">
                <span className="text-slate-500 dark:text-slate-200 block mb-1">Summary</span>
                <p className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-slate-800 dark:text-white leading-relaxed">
                  {selectedTicket.summary}
                </p>
              </div>
            </div>

            {modalDraftReply && (
              <div className="bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">AI Drafted Customer Reply</span>
                  <button
                    type="button"
                    onClick={() => copyText(modalDraftReply, "Draft reply copied.")}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Copy
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-slate-800 dark:text-white whitespace-pre-wrap leading-relaxed">
                  {modalDraftReply}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleDraftReplyForModal(selectedTicket)}
                disabled={modalDraftLoading}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {modalDraftLoading ? "Drafting Reply..." : "Draft AI Reply"}
              </button>
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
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
