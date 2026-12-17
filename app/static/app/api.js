// The /app API client. Every call throws Error(detail) on a non-2xx answer, where detail
// is the server's `detail` text (FastAPI), and the error carries the HTTP `status`.

function detailOf(body, status) {
  const d = body?.detail;
  if (typeof d === "string" && d) return d;
  if (Array.isArray(d) && d.length) return d.map((e) => e?.msg ?? String(e)).join("; ");
  return `HTTP ${status}`;
}

async function call(path, { method = "GET", body } = {}) {
  const resp = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const err = new Error(detailOf(data, resp.status));
    err.status = resp.status;
    throw err;
  }
  return data;
}

/** Start a staged check: POST /api/jobs -> {id}. */
export function startCheck({ text, images = [], worry }) {
  return call("/api/jobs", { method: "POST", body: { text, images, worry: worry || "legitimacy" } });
}

/** The public view of a job (spec 6.1 poll target). */
export function getJob(id) {
  return call(`/api/jobs/${encodeURIComponent(id)}`);
}

/** Answer a gate: decision go|stop|document|custom (custom carries `text`). Returns the job. */
export function sendGate(id, decision, text) {
  const body = text ? { decision, text } : { decision };
  return call(`/api/jobs/${encodeURIComponent(id)}/gate`, { method: "POST", body });
}

/** One chat turn (chat skills and quick mode). */
export function sendChat({ mode, text, images = [], conversation_id = null }) {
  return call("/api/chat", { method: "POST", body: { mode, text, images, conversation_id } });
}

/** A stored chat: {id, mode, title, messages:[{role, content, sources?, indicators?, sections?}]}. */
export function getConversation(id) {
  return call(`/api/conversations/${encodeURIComponent(id)}`);
}

/** Delete a chat (checks cannot be deleted). */
export function deleteConversation(id) {
  return call(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Checks and chats merged, newest first: {items:[{kind,id,title,created,status,indicators}]}. */
export function history(limit = 50) {
  return call(`/api/history?limit=${limit}`);
}
