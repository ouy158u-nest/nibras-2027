import { findOfficial, findOfficialAsync } from "./_bank.js";
import { kvBinding } from "./_store.js";

// POST { question } -> { matched, ...official answer } or { matched: false }
// The official answer comes ONLY from the exam's official answer key.
//
// KV wiring: when a KV binding is present (Cloudflare), the match runs
// against the KV-backed bank/key via findOfficialAsync, so an admin edit is
// visible immediately. Otherwise the static bank is used and the handler
// stays fully synchronous — the exact pre-existing behavior.
export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST بس." });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const question = body && typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return res.status(400).json({ ok: false, error: "ناقص السؤال." });
  const env = typeof process !== "undefined" ? process.env : undefined;
  if (!kvBinding(env)) {
    const hit = findOfficial(question);
    if (!hit) return res.status(200).json({ matched: false });
    return res.status(200).json(hit);
  }
  return findOfficialAsync(question, env).then(hit => {
    if (!hit) return res.status(200).json({ matched: false });
    return res.status(200).json(hit);
  });
}
