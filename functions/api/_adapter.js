// Shared adapter: wraps a Vercel-style handler (req, res) as a Cloudflare Pages Function.
// The handlers only use: req.method, req.body, res.setHeader,
// res.status(code).json(obj), res.status(code).end() — so a small mock is enough.
// Based on netlify/adapter.mjs in the Netlify project (same handlers, different host).
//
// NOTE: this file is an import-only module. It does not export onRequest, and its name
// starts with an underscore, so Cloudflare Pages does not route it — only files
// exporting onRequest become routes.
export function adapt(vercelHandler) {
  return async (context) => {
    const { request, env } = context;

    // Cloudflare Workers have no process.env. The api code reads process.env.*
    // (GROQ_API_KEY, GEMINI_API_KEY, HF_TOKEN) at call time, so shim it per
    // request before invoking the handler. Secrets come from context.env
    // (set with `wrangler pages secret put`) and are never stored in code.
    globalThis.process = { ...(globalThis.process || {}), env: { ...env } };

    const headers = {};
    let status = 200;
    let body = "";
    let ended = false;

    const res = {
      setHeader(name, value) { headers[name] = value; },
      status(code) {
        status = code;
        return {
          json(obj) {
            headers["Content-Type"] = "application/json; charset=utf-8";
            body = JSON.stringify(obj);
            ended = true;
          },
          end(data) {
            body = data ?? "";
            ended = true;
          }
        };
      }
    };

    let rawBody = "";
    try { rawBody = await request.text(); } catch { rawBody = ""; }
    const mockReq = { method: request.method, body: rawBody };

    await vercelHandler(mockReq, res);
    if (!ended) body = body || "";

    return new Response(body, { status, headers });
  };
}
