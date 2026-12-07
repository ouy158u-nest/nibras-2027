// functions/admin.js — Cloudflare Pages Function: GET/POST /admin
// Thin wrapper: maps the Pages request/env onto the platform-agnostic core
// in ../api/_admin.js. No business logic lives here.
import { handleAdmin } from "../api/_admin.js";

export async function onRequest(context) {
  const { request, env } = context;

  // The api modules read process.env at call time (providers/store shims);
  // mirror the Pages env into it per request, like functions/api/_adapter.js.
  globalThis.process = { ...(globalThis.process || {}), env: { ...env } };

  const url = new URL(request.url);
  const query = {};
  url.searchParams.forEach((v, k) => { query[k] = v; });

  let fields = {};
  let files = [];
  if (request.method === "POST") {
    const ct = request.headers.get("content-type") || "";
    if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      for (const [name, value] of form.entries()) {
        if (typeof value === "string") {
          if (name in fields) {
            fields[name] = Array.isArray(fields[name]) ? [...fields[name], value] : [fields[name], value];
          } else {
            fields[name] = value;
          }
        } else {
          // File value: read bytes once, hand the core base64.
          // (No Buffer here — Workers-safe chunked base64 via btoa.)
          const bytes = new Uint8Array(await value.arrayBuffer());
          let bin = "";
          const CHUNK = 0x8000;
          for (let i = 0; i < bytes.length; i += CHUNK) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
          }
          files.push({ name, filename: value.name || "file", mime: value.type || "application/octet-stream", base64: btoa(bin), size: bytes.length });
        }
      }
    } else {
      // Unknown content type: pass the raw body as a single field so the core
      // can still render a clean error instead of crashing.
      fields = { _raw: await request.text().catch(() => "") };
    }
  }

  const result = await handleAdmin({
    method: request.method,
    headers: request.headers,
    fields,
    files,
    env,
    url: request.url,
    query,
    basePath: "/admin"
  });

  const body = result.body instanceof Uint8Array ? result.body : result.body;
  return new Response(body, { status: result.status, headers: result.headers });
}
