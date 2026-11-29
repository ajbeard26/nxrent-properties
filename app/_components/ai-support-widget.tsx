"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Minus, Send, X } from "lucide-react";

type ChatMsg = {
  id: string;
  role: string;
  body: string;
  createdAt: string;
};

type QuickAction = { id: string; label: string };

const VISITOR_KEY = "nxrent.aiSupport.visitorKey";
const CONVO_KEY = "nxrent.aiSupport.conversationId";

function getVisitorKey() {
  if (typeof window === "undefined") return "";
  let key = window.localStorage.getItem(VISITOR_KEY);
  if (!key) {
    key = `v_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    window.localStorage.setItem(VISITOR_KEY, key);
  }
  return key;
}

function currentPageUrl() {
  if (typeof window === "undefined") return undefined;
  try {
    return window.location.href.slice(0, 500);
  } catch {
    return undefined;
  }
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function mergeMessages(prev: ChatMsg[], next: ChatMsg[]): ChatMsg[] {
  const byId = new Map<string, ChatMsg>();
  for (const msg of prev) {
    if (!msg.id.startsWith("local-") && !msg.id.startsWith("stream-")) {
      byId.set(msg.id, msg);
    }
  }
  for (const msg of next) byId.set(msg.id, msg);
  const locals = prev.filter((m) => m.id.startsWith("local-") || m.id.startsWith("stream-"));
  const server = Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  // Drop optimistic locals once a matching server USER body exists.
  const keptLocals = locals.filter((local) => {
    if (!local.id.startsWith("local-")) return true;
    return !server.some((s) => s.role === "USER" && s.body === local.body);
  });
  return [...server, ...keptLocals.filter((l) => l.id.startsWith("stream-"))];
}

export function AiSupportWidget({ surface = "public" }: { surface?: "public" | "owner" }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("AI_ACTIVE");
  const [quickActions, setQuickActions] = useState<QuickAction[]>([]);
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [escalateEmail, setEscalateEmail] = useState("");
  const [escalateName, setEscalateName] = useState("");
  const [banner, setBanner] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const busyRef = useRef(false);
  const stickToBottomRef = useRef(true);
  const prevMessageCountRef = useRef(0);

  function isNearBottom(el: HTMLDivElement, thresholdPx = 96) {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= thresholdPx;
  }

  function scrollChatToBottom(behavior: ScrollBehavior = "smooth") {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!open) return;
    stickToBottomRef.current = true;
    void bootstrap();
  }, [open]);

  useEffect(() => {
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("nxrent:open-ai-support", onOpen);
    return () => window.removeEventListener("nxrent:open-ai-support", onOpen);
  }, []);

  useEffect(() => {
    if (!open || !conversationId) return;
    const timer = window.setInterval(() => {
      if (busyRef.current) return;
      void refreshConversation(conversationId);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [open, conversationId]);

  useEffect(() => {
    const count = messages.length;
    const grew = count > prevMessageCountRef.current;
    prevMessageCountRef.current = count;
    // Don't yank the user back down while they are reading older messages.
    if (!stickToBottomRef.current && !typing) return;
    scrollChatToBottom(grew || typing ? "smooth" : "auto");
  }, [messages, typing]);

  async function refreshConversation(id: string) {
    const res = await fetch(
      `/api/ai-support/conversation?id=${encodeURIComponent(id)}&visitorKey=${encodeURIComponent(getVisitorKey())}`,
      { cache: "no-store" },
    );
    if (!res.ok) return;
    const data = (await res.json()) as {
      conversation?: { status?: string; feedbackAt?: string | null };
      messages?: ChatMsg[];
    };
    if (data.conversation?.status) {
      setStatus(data.conversation.status);
      if (data.conversation.status === "HUMAN_ACTIVE") {
        setBanner("A support agent is in this chat");
      }
    }
    if (data.conversation?.feedbackAt) {
      setFeedbackSent(true);
    }
    if (data.messages) {
      setMessages((prev) => {
        const next = mergeMessages(prev, data.messages || []);
        // Avoid re-render/scroll thrash when poll returns the same thread.
        if (
          next.length === prev.length &&
          next.every((msg, i) => msg.id === prev[i]?.id && msg.body === prev[i]?.body)
        ) {
          return prev;
        }
        return next;
      });
    }
  }

  async function bootstrap() {
    setBusy(true);
    try {
      const stored = typeof window !== "undefined" ? window.localStorage.getItem(CONVO_KEY) : null;
      const res = await fetch("/api/ai-support/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bootstrap: true,
          conversationId: stored || undefined,
          visitorKey: getVisitorKey(),
          pageUrl: currentPageUrl(),
        }),
      });
      const data = (await res.json()) as {
        conversationId?: string;
        status?: string;
        feedbackAt?: string | null;
        messages?: ChatMsg[];
        quickActions?: QuickAction[];
        error?: string;
      };
      if (!res.ok) {
        setBanner(data.error || "Assistant unavailable");
        return;
      }
      if (data.conversationId) {
        setConversationId(data.conversationId);
        window.localStorage.setItem(CONVO_KEY, data.conversationId);
      }
      if (data.status) {
        setStatus(data.status);
        if (data.status === "HUMAN_ACTIVE") setBanner("A support agent is in this chat");
        if (data.status === "RESOLVED" || data.feedbackAt) setFeedbackSent(true);
      }
      if (data.feedbackAt) setFeedbackSent(true);
      setMessages(data.messages || []);
      setQuickActions(data.quickActions || []);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  async function sendMessage(text: string, guidedFlow?: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    const humanMode = status === "HUMAN_ACTIVE" || status === "ESCALATED";
    setTyping(!humanMode);
    const optimistic: ChatMsg = {
      id: `local-${Date.now()}`,
      role: "USER",
      body: message,
      createdAt: new Date().toISOString(),
    };
    const streamId = `stream-${Date.now()}`;
    setMessages((m) => [...m, optimistic]);
    try {
      const res = await fetch("/api/ai-support/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          message,
          visitorKey: getVisitorKey(),
          guidedTopic: guidedFlow,
          pageUrl: currentPageUrl(),
          stream: !humanMode,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("text/event-stream")) {
        const data = (await res.json()) as {
          conversationId?: string;
          status?: string;
          reply?: string;
          messageId?: string;
          needsEscalateForm?: boolean;
          quickActions?: QuickAction[];
          ticketNumber?: string;
          humanActive?: boolean;
          error?: string;
        };
        if (data.conversationId) {
          setConversationId(data.conversationId);
          window.localStorage.setItem(CONVO_KEY, data.conversationId);
        }
        if (data.status) setStatus(data.status);
        if (!res.ok) {
          setBanner(data.error || "Could not send");
          return;
        }
        if (data.quickActions) setQuickActions(data.quickActions);
        if (data.needsEscalateForm) setEscalateOpen(true);
        if (data.ticketNumber) setBanner(`Ticket #${data.ticketNumber} created`);
        if (data.humanActive) {
          setStatus("HUMAN_ACTIVE");
          setBanner("Message delivered — waiting for support");
        }
        if (data.reply) {
          setMessages((m) => [
            ...m,
            {
              id: data.messageId || `a-${Date.now()}`,
              role: "ASSISTANT",
              body: data.reply!,
              createdAt: new Date().toISOString(),
            },
          ]);
        } else if (conversationId || data.conversationId) {
          await refreshConversation(data.conversationId || conversationId!);
        }
        return;
      }

      if (!res.ok || !res.body) {
        setBanner("Could not send");
        return;
      }

      setTyping(false);
      setMessages((m) => [
        ...m,
        { id: streamId, role: "ASSISTANT", body: "", createdAt: new Date().toISOString() },
      ]);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() || "";
        for (const chunk of chunks) {
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          let evt: {
            type?: string;
            text?: string;
            conversationId?: string;
            messageId?: string;
            reply?: string;
            status?: string;
            quickActions?: QuickAction[];
            error?: string;
          };
          try {
            evt = JSON.parse(line.slice(6)) as typeof evt;
          } catch {
            continue;
          }
          if (evt.conversationId) {
            setConversationId(evt.conversationId);
            window.localStorage.setItem(CONVO_KEY, evt.conversationId);
          }
          if (evt.status) setStatus(evt.status);
          if (evt.quickActions) setQuickActions(evt.quickActions);
          if (evt.type === "delta" && evt.text) {
            setMessages((m) =>
              m.map((msg) => (msg.id === streamId ? { ...msg, body: msg.body + evt.text } : msg)),
            );
          }
          if (evt.type === "done") {
            setMessages((m) =>
              m.map((msg) =>
                msg.id === streamId
                  ? {
                      ...msg,
                      id: evt.messageId || msg.id,
                      body: evt.reply || msg.body,
                    }
                  : msg,
              ),
            );
          }
          if (evt.type === "error") {
            setBanner(evt.error || "Stream error");
          }
        }
      }
    } finally {
      setTyping(false);
      setBusy(false);
    }
  }

  async function escalate() {
    if (!conversationId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/ai-support/escalate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          visitorKey: getVisitorKey(),
          subject: "AI chat — talk to support",
          detail: input.trim() || "Please help with my NXRENT question.",
          name: escalateName.trim() || undefined,
          email: escalateEmail.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; ticketNumber?: string };
      if (!res.ok) {
        setBanner(data.error || "Could not escalate");
        return;
      }
      setEscalateOpen(false);
      setStatus("ESCALATED");
      setBanner(data.ticketNumber ? `Ticket #${data.ticketNumber} created` : "Support ticket created");
      setMessages((m) => [
        ...m,
        {
          id: `sys-${Date.now()}`,
          role: "SYSTEM",
          body: `Connected you with support${data.ticketNumber ? ` (#${data.ticketNumber})` : ""}. Our team will follow up.`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function sendFeedback(resolved: boolean) {
    if (!conversationId || feedbackSent) return;
    setBusy(true);
    try {
      const res = await fetch("/api/ai-support/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          visitorKey: getVisitorKey(),
          resolved,
        }),
      });
      if (!res.ok) {
        setBanner("Could not save feedback");
        return;
      }
      setFeedbackSent(true);
      if (resolved) {
        setStatus("RESOLVED");
        setBanner("Marked resolved — thanks!");
      } else {
        setEscalateOpen(true);
        setBanner("Sorry this didn’t help — open a ticket below");
      }
    } finally {
      setBusy(false);
    }
  }

  const showFeedback =
    !feedbackSent &&
    status === "AI_ACTIVE" &&
    messages.some((m) => m.role === "ASSISTANT") &&
    messages.filter((m) => m.role === "USER").length >= 1;

  const subtitle =
    status === "HUMAN_ACTIVE"
      ? "Human support · live chat"
      : status === "ESCALATED"
        ? "Escalated to support ticket"
        : status === "RESOLVED"
          ? "Marked resolved"
          : "AI-Powered Support · Available 24/7";

  return (
    <div className="nx-ai-support-widget pointer-events-none fixed bottom-4 right-4 z-[80] flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
      {open ? (
        <section
          id="nxrent-ai-support"
          className="pointer-events-auto flex h-[min(36rem,calc(100dvh-6rem))] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          role="dialog"
          aria-label="NXRENT Assistant"
        >
          <header className="flex items-start justify-between gap-2 bg-blue-600 px-4 py-3 text-white">
            <div className="min-w-0">
              <p className="text-sm font-semibold tracking-tight">NXRENT Assistant</p>
              <p className="mt-0.5 text-xs text-blue-100">{subtitle}</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="rounded-lg p-1.5 text-white/90 transition hover:bg-white/15"
                aria-label="Minimize"
                onClick={() => setOpen(false)}
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="rounded-lg p-1.5 text-white/90 transition hover:bg-white/15"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {banner ? (
            <p className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">{banner}</p>
          ) : null}

          <div
            ref={listRef}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3"
            onScroll={(e) => {
              stickToBottomRef.current = isNearBottom(e.currentTarget);
            }}
          >
            {messages.map((msg) => {
              const isUser = msg.role === "USER";
              const isSystem = msg.role === "SYSTEM" || msg.role === "TOOL";
              const isAgent = msg.role === "AGENT";
              return (
                <div key={msg.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                      isUser
                        ? "bg-blue-600 text-white"
                        : isAgent
                          ? "bg-emerald-50 text-slate-900 ring-1 ring-emerald-200"
                          : isSystem
                            ? "bg-slate-100 text-slate-700"
                            : "bg-slate-50 text-slate-900 ring-1 ring-slate-200"
                    }`}
                  >
                    {isAgent ? (
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                        Support
                      </p>
                    ) : null}
                    <p className="whitespace-pre-wrap">{msg.body}</p>
                    <p className={`mt-1 text-[10px] ${isUser ? "text-blue-100" : "text-slate-500"}`}>
                      {formatTime(msg.createdAt)}
                    </p>
                  </div>
                </div>
              );
            })}
            {typing ? (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-500 ring-1 ring-slate-200">
                  Assistant is typing…
                </div>
              </div>
            ) : null}
          </div>

          {showFeedback ? (
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-600">Did that resolve your issue?</p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendFeedback(true)}
                  className="h-7 rounded-lg bg-blue-600 px-2.5 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  Yes
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendFeedback(false)}
                  className="h-7 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
                >
                  Still need help
                </button>
              </div>
            </div>
          ) : null}

          {quickActions.length && messages.length <= 2 && status === "AI_ACTIVE" ? (
            <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-3 py-2">
              {quickActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendMessage(action.label, action.id)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}

          {escalateOpen ? (
            <div className="space-y-2 border-t border-slate-100 bg-slate-50 px-3 py-2">
              <p className="text-xs font-semibold text-slate-800">Talk to Support</p>
              {surface === "public" ? (
                <>
                  <input
                    className="h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm"
                    placeholder="Your name"
                    value={escalateName}
                    onChange={(e) => setEscalateName(e.target.value)}
                  />
                  <input
                    className="h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm"
                    placeholder="Email"
                    value={escalateEmail}
                    onChange={(e) => setEscalateEmail(e.target.value)}
                  />
                </>
              ) : null}
              <div className="flex gap-2">
                <button
                  type="button"
                  className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white"
                  disabled={busy}
                  onClick={() => void escalate()}
                >
                  Create ticket
                </button>
                <button
                  type="button"
                  className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700"
                  onClick={() => setEscalateOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          <footer className="border-t border-slate-100 p-2.5">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(input);
                  }
                }}
                placeholder={
                  status === "HUMAN_ACTIVE" || status === "ESCALATED"
                    ? "Message support…"
                    : "Ask a question…"
                }
                className="min-h-[2.5rem] max-h-24 flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                aria-label="Message"
              />
              <button
                type="button"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700 disabled:opacity-50"
                disabled={busy || !input.trim()}
                onClick={() => void sendMessage(input)}
                aria-label="Send"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-1.5 flex justify-between px-0.5">
              <button
                type="button"
                className="text-[11px] font-semibold text-blue-700"
                onClick={() => setEscalateOpen(true)}
              >
                Talk to Support
              </button>
              <span className="text-[10px] text-slate-400">
                {surface === "owner" ? "Account-aware" : "Guest mode"}
              </span>
            </div>
          </footer>
        </section>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="nx-ai-support-widget__trigger pointer-events-auto inline-flex h-14 items-center gap-2 rounded-full bg-blue-600 px-4 text-sm font-semibold text-white shadow-lg transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
        aria-expanded={open}
        aria-controls="nxrent-ai-support"
      >
        <MessageCircle className="h-5 w-5" />
        <span className="nx-ai-support-widget__label pr-1">Help</span>
      </button>
    </div>
  );
}
