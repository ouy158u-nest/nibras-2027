// Cloudflare Pages Function: POST /api/official
// Delegates to the shared Vercel-style handler in ../../api/official.js via the adapter.
import handler from "../../api/official.js";
import { adapt } from "./_adapter.js";

const handle = adapt(handler);

export async function onRequest(context) {
  return handle(context);
}
