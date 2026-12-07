// Cloudflare Pages Function: POST /api/score
// Delegates to the shared Vercel-style handler in ../../api/score.js via the adapter.
import handler from "../../api/score.js";
import { adapt } from "./_adapter.js";

const handle = adapt(handler);

export async function onRequest(context) {
  return handle(context);
}
