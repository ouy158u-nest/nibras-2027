// Cloudflare Pages Function: POST /api/ask
// Delegates to the shared Vercel-style handler in ../../api/ask.js via the adapter.
import handler from "../../api/ask.js";
import { adapt } from "./_adapter.js";

const handle = adapt(handler);

export async function onRequest(context) {
  return handle(context);
}
