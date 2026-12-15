// order-activation-gate — Cloudflare Workers edition
//
// Sell a digital product through a marketplace whose auto-delivery only
// supports ONE fixed link + access code for every buyer (no per-order
// license keys). Buyers activate with the shared access code + their own
// order number; each order binds to a limited number of devices, and the
// paid content is only served after activation.
//
// Required bindings / vars:
//   KV namespace binding:  GATE_KV
//   ACCESS_CODE            shared code sent to every buyer
//   ADMIN_KEY              secret for the /api/admin/* endpoints
//   MAX_DEVICES            optional, default 2
//   ORDER_PATTERN          optional regex source for order numbers,
//                          default ^[A-Z0-9]{12,32}$ (after stripping
//                          spaces/hyphens and upper-casing)

const GATE_HTML = "__GATE_HTML_PLACEHOLDER__";
const CONTENT_HTML = "__CONTENT_HTML_PLACEHOLDER__";

// Best-effort in-memory rate limit: 30 activation attempts / IP / 10 min.
const attempts = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  attempts.set(ip, list);
  return list.length > 30;
}

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function safeEqual(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function normalizeOrderNo(raw) {
  return String(raw || "").replace(/[\s-]/g, "").toUpperCase();
}

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function getAccessCode(env) {
  // A code rotated via the admin API overrides the configured one, so a
  // leaked link+code can be killed without redeploying.
  const saved = await env.GATE_KV.get("settings:accessCode");
  return saved || env.ACCESS_CODE || "";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const maxDevices = parseInt(env.MAX_DEVICES || "2", 10);
    const orderRe = new RegExp(env.ORDER_PATTERN || "^[A-Z0-9]{12,32}$");

    // Activation page
    if (request.method === "GET" && url.pathname === "/") {
      return new Response(GATE_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    // Activate: access code + order number + device id
    if (request.method === "POST" && url.pathname === "/api/activate") {
      if (rateLimited(ip)) return json(429, { ok: false, error: "TOO_MANY", message: "Too many attempts, please try again later." });
      let body;
      try { body = await request.json(); } catch (e) {
        return json(400, { ok: false, error: "BAD_REQUEST", message: "Invalid request body." });
      }
      const accessCode = String(body.accessCode || "").trim();
      const orderNo = normalizeOrderNo(body.orderNo);
      const deviceId = String(body.deviceId || "").trim();

      if (!safeEqual(accessCode, await getAccessCode(env))) {
        return json(403, { ok: false, error: "BAD_CODE", message: "Incorrect access code. Please check your delivery message." });
      }
      if (!orderRe.test(orderNo)) {
        return json(400, { ok: false, error: "BAD_ORDER", message: "That order number doesn't look right. Please copy the full order number from your orders page." });
      }
      if (deviceId.length < 8 || deviceId.length > 64) {
        return json(400, { ok: false, error: "BAD_DEVICE", message: "Device check failed. Please refresh and try again." });
      }

      const key = "order:" + orderNo;
      const now = new Date().toISOString();
      let order = await env.GATE_KV.get(key, "json");
      if (!order) order = { createdAt: now, devices: [] };
      let dev = order.devices.find((d) => d.id === deviceId);
      if (!dev) {
        if (order.devices.length >= maxDevices) {
          return json(403, {
            ok: false, error: "DEVICE_LIMIT",
            message: "This order is already bound to " + maxDevices + " devices. Contact the seller to switch devices.",
          });
        }
        dev = { id: deviceId, token: randomToken(), firstSeen: now, lastSeen: now };
        order.devices.push(dev);
      } else {
        dev.lastSeen = now;
      }
      await env.GATE_KV.put(key, JSON.stringify(order));
      await env.GATE_KV.put("token:" + dev.token, orderNo);
      return json(200, { ok: true, token: dev.token });
    }

    // Paid content: only served with a valid activation token, so the
    // content itself never ships in the public page source.
    if (request.method === "GET" && url.pathname === "/api/content") {
      const token = request.headers.get("x-token") || url.searchParams.get("token") || "";
      const orderNo = token ? await env.GATE_KV.get("token:" + token) : null;
      if (!orderNo) return json(401, { ok: false, error: "UNAUTHORIZED", message: "Please activate with your access code and order number first." });
      return new Response(CONTENT_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    // Admin API (x-admin-key header required)
    if (url.pathname.startsWith("/api/admin/")) {
      if (!env.ADMIN_KEY || !safeEqual(request.headers.get("x-admin-key") || "", env.ADMIN_KEY)) {
        return json(401, { ok: false, error: "UNAUTHORIZED", message: "Invalid admin key." });
      }
      if (request.method === "GET" && url.pathname === "/api/admin/orders") {
        const listed = await env.GATE_KV.list({ prefix: "order:" });
        const orders = [];
        for (const k of listed.keys) {
          const order = await env.GATE_KV.get(k.name, "json");
          if (order) orders.push({
            orderNo: k.name.slice(6),
            createdAt: order.createdAt,
            deviceCount: order.devices.length,
            devices: order.devices.map((d) => ({ firstSeen: d.firstSeen, lastSeen: d.lastSeen })),
          });
        }
        return json(200, { ok: true, total: orders.length, orders });
      }
      if (request.method === "POST" && url.pathname === "/api/admin/reset") {
        let body;
        try { body = await request.json(); } catch (e) { body = {}; }
        const orderNo = normalizeOrderNo(body.orderNo);
        const order = await env.GATE_KV.get("order:" + orderNo, "json");
        if (!order) return json(404, { ok: false, error: "NOT_FOUND", message: "No activation record for that order." });
        for (const d of order.devices) await env.GATE_KV.delete("token:" + d.token);
        await env.GATE_KV.delete("order:" + orderNo);
        return json(200, { ok: true, message: "Reset done. The order can activate again." });
      }
      if (request.method === "POST" && url.pathname === "/api/admin/set-access-code") {
        let body;
        try { body = await request.json(); } catch (e) { body = {}; }
        const code = String(body.accessCode || "").trim();
        if (code.length < 4) return json(400, { ok: false, error: "BAD_CODE", message: "Access code must be at least 4 characters." });
        await env.GATE_KV.put("settings:accessCode", code);
        return json(200, { ok: true, message: "Access code updated. Already-activated buyers are unaffected; remember to update your auto-delivery message." });
      }
      return json(404, { ok: false, error: "NOT_FOUND", message: "Unknown endpoint." });
    }

    return new Response("Not Found", { status: 404 });
  },
};
