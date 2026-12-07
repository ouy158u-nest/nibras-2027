// api/_store.js — KV-aware persistence for the question bank, answer key,
// and content library. Single place that knows how data is stored.
//
// Cloudflare Pages: when the NEBRAS_KV binding exists (bound to the
// nibras-2027 project, production + preview), KV is the source of truth —
// admin edits land here and are visible to every visitor immediately.
// Otherwise (Netlify, local dev): the static bundled files are used.
// KV values: bank:questions (JSON array), bank:key (JSON object),
// library:index (JSON array of metadata), library:file:<id> (base64 file).
import { QUESTIONS as STATIC_QUESTIONS } from "./_questions.js";
import { ANSWER_KEY as STATIC_KEY } from "./_key.js";

export const KV_QUESTIONS_KEY = "bank:questions";
export const KV_KEY_KEY = "bank:key";
export const KV_LIBRARY_INDEX_KEY = "library:index";
export const KV_LIBRARY_FILE_PREFIX = "library:file:";

// env is either a Pages context.env or the process.env shim (the Cloudflare
// adapter copies context.env into process.env per request, bindings included).
export function kvBinding(env) {
  const e = env || (typeof process !== "undefined" ? process.env : undefined) || {};
  const kv = e.NEBRAS_KV;
  return kv && typeof kv.get === "function" && typeof kv.put === "function" ? kv : null;
}

export async function getQuestions(env) {
  const kv = kvBinding(env);
  if (kv) {
    try {
      const raw = await kv.get(KV_QUESTIONS_KEY, "json");
      if (Array.isArray(raw) && raw.length) return raw;
    } catch { /* fall through to static */ }
  }
  return STATIC_QUESTIONS;
}

export async function getKey(env) {
  const kv = kvBinding(env);
  if (kv) {
    try {
      const raw = await kv.get(KV_KEY_KEY, "json");
      if (raw && typeof raw === "object") return raw;
    } catch { /* fall through to static */ }
  }
  return STATIC_KEY;
}

export async function saveQuestions(env, questions) {
  const kv = kvBinding(env);
  if (!kv) throw new Error("KV غير مربوط — لا يمكن الحفظ على السيرفر.");
  await kv.put(KV_QUESTIONS_KEY, JSON.stringify(questions));
}

export async function saveKey(env, key) {
  const kv = kvBinding(env);
  if (!kv) throw new Error("KV غير مربوط — لا يمكن الحفظ على السيرفر.");
  await kv.put(KV_KEY_KEY, JSON.stringify(key));
}

export async function getLibraryIndex(env) {
  const kv = kvBinding(env);
  if (kv) {
    try {
      const raw = await kv.get(KV_LIBRARY_INDEX_KEY, "json");
      if (Array.isArray(raw)) return raw;
    } catch { /* fall through */ }
  }
  return [];
}

export async function saveLibraryIndex(env, index) {
  const kv = kvBinding(env);
  if (!kv) throw new Error("KV غير مربوط — لا يمكن الحفظ على السيرفر.");
  await kv.put(KV_LIBRARY_INDEX_KEY, JSON.stringify(index));
}

export const KV_STRUCTURE_DRAFT_KEY = "admin:structure-draft";
export const KV_STRUCTURE_PUBLISH_REQUEST_KEY = "admin:structure-publish-request";

// Draft helpers (additive — existing functions untouched). A draft is NEVER
// applied live by saving it; it only becomes live when the coordinator
// applies the approved draft to the repo files and redeploys.
export async function getStructureDraft(env) {
  const kv = kvBinding(env);
  if (kv) {
    try {
      const raw = await kv.get(KV_STRUCTURE_DRAFT_KEY, "json");
      if (raw && typeof raw === "object") return raw;
    } catch { /* fall through */ }
  }
  return null;
}

export async function saveStructureDraft(env, draft) {
  const kv = kvBinding(env);
  if (!kv) throw new Error("KV غير مربوط — لا يمكن الحفظ على السيرفر.");
  await kv.put(KV_STRUCTURE_DRAFT_KEY, JSON.stringify(draft));
}

export async function getStructurePublishRequest(env) {
  const kv = kvBinding(env);
  if (kv) {
    try {
      const raw = await kv.get(KV_STRUCTURE_PUBLISH_REQUEST_KEY, "json");
      if (raw && typeof raw === "object") return raw;
    } catch { /* fall through */ }
  }
  return null;
}

export async function saveStructurePublishRequest(env, req) {
  const kv = kvBinding(env);
  if (!kv) throw new Error("KV غير مربوط — لا يمكن الحفظ على السيرفر.");
  await kv.put(KV_STRUCTURE_PUBLISH_REQUEST_KEY, JSON.stringify(req));
}
export async function getLibraryFile(env, id) {
  const kv = kvBinding(env);
  if (!kv) return null;
  try {
    return await kv.get(KV_LIBRARY_FILE_PREFIX + id, "text");
  } catch {
    return null;
  }
}

export async function saveLibraryFile(env, id, base64) {
  const kv = kvBinding(env);
  if (!kv) throw new Error("KV غير مربوط — لا يمكن الحفظ على السيرفر.");
  await kv.put(KV_LIBRARY_FILE_PREFIX + id, base64);
}

export async function deleteLibraryFile(env, id) {
  const kv = kvBinding(env);
  if (!kv) return;
  try { await kv.delete(KV_LIBRARY_FILE_PREFIX + id); } catch { /* ignore */ }
}
