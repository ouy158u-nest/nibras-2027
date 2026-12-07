// Cloudflare Pages Function: POST /api/models
// Delegates to the shared Vercel-style handler in ../../api/models.js via the adapter.
import handler from "../../api/models.js";
import { adapt } from "./_adapter.js";

const handle = adapt(handler);

export async function onRequest(context) {
  return handle(context);
}
