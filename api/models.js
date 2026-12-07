import { REGISTRY, REGISTRY_COUNTS, REGISTRY_TOTAL } from "./_registry.js";
import { WORKING, LEVELS } from "./_providers.js";

// Provider summary reflecting REAL key presence at call time.
// Values are never exposed — only statuses and counts.
//   working       — key is set on this server and the seats answer
//   needs-key     — account/key exists somewhere but is not wired here yet
//   not-configured— no key, no account
//   catalog       — listed in the registry but not answering (no paid credit)
function providerSummary() {
  const env = (typeof process !== "undefined" && process.env) || {};
  const geminiWorking = env.GEMINI_API_KEY ? WORKING.filter(m => m.provider === "Gemini").length : 0;
  const groqWorking = env.GROQ_API_KEY ? WORKING.filter(m => m.provider === "Groq").length : 0;
  return [
    { id: "gemini",    status: geminiWorking > 0 ? "working" : "needs-key",     working: geminiWorking },
    { id: "groq",      status: groqWorking > 0 ? "working" : "needs-key",       working: groqWorking },
    { id: "openai",    status: "not-configured", working: 0 },
    { id: "anthropic", status: "not-configured", working: 0 },
    { id: "openrouter", status: "needs-key", working: 0 },
    { id: "hf",        status: "catalog", working: 0 }
  ];
}

export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  const levels = {};
  for (const [k, v] of Object.entries(LEVELS)) {
    levels[k] = { label: v.label, cap: v.cap, budgetSec: v.budgetSec, asked: v.models.length, models: v.models.map(m => m.id) };
  }
  return res.status(200).json({
    total: REGISTRY_TOTAL,
    counts: REGISTRY_COUNTS,
    working: WORKING,
    capabilities: WORKING.map(m => ({ id: m.id, provider: m.provider, vision: !!m.vision })),
    providers: providerSummary(),
    levels,
    models: REGISTRY
  });
}
