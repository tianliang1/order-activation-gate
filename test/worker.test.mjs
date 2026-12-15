import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

function mockEnv() {
  const store = new Map();
  return {
    ACCESS_CODE: "DEMO2026",
    ADMIN_KEY: "test-admin-key",
    MAX_DEVICES: "2",
    GATE_KV: {
      async get(key, type) {
        const v = store.get(key);
        if (v === undefined) return null;
        return type === "json" ? JSON.parse(v) : v;
      },
      async put(key, value) { store.set(key, value); },
      async delete(key) { store.delete(key); },
      async list({ prefix }) {
        return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) };
      },
    },
  };
}

function req(path, { method = "GET", body, headers = {} } = {}) {
  return new Request("https://example.com" + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const ORDER = "2026121500012345";
const DEV1 = "device-00000001";
const DEV2 = "device-00000002";
const DEV3 = "device-00000003";

async function activate(env, overrides = {}) {
  const res = await worker.fetch(req("/api/activate", {
    method: "POST",
    body: { accessCode: "DEMO2026", orderNo: ORDER, deviceId: DEV1, ...overrides },
  }), env);
  return { status: res.status, data: await res.json() };
}

test("gate page is served at /", async () => {
  const res = await worker.fetch(req("/"), mockEnv());
  assert.equal(res.status, 200);
});

test("wrong access code is rejected", async () => {
  const { status, data } = await activate(mockEnv(), { accessCode: "WRONG" });
  assert.equal(status, 403);
  assert.equal(data.error, "BAD_CODE");
});

test("malformed order number is rejected", async () => {
  const { status, data } = await activate(mockEnv(), { orderNo: "123" });
  assert.equal(status, 400);
  assert.equal(data.error, "BAD_ORDER");
});

test("order number is normalized (spaces, hyphens, case)", async () => {
  const env = mockEnv();
  const a = await activate(env, { orderNo: "2026-1215 0001-2345" });
  assert.equal(a.data.ok, true);
  const b = await activate(env, { orderNo: ORDER, deviceId: DEV2 });
  assert.equal(b.data.ok, true);
});

test("same device can re-activate and keeps its token", async () => {
  const env = mockEnv();
  const a = await activate(env);
  const b = await activate(env);
  assert.equal(a.data.token, b.data.token);
});

test("third device is blocked at MAX_DEVICES=2", async () => {
  const env = mockEnv();
  await activate(env);
  await activate(env, { deviceId: DEV2 });
  const { status, data } = await activate(env, { deviceId: DEV3 });
  assert.equal(status, 403);
  assert.equal(data.error, "DEVICE_LIMIT");
});

test("content requires a valid token", async () => {
  const env = mockEnv();
  const noToken = await worker.fetch(req("/api/content"), env);
  assert.equal(noToken.status, 401);
  const { data } = await activate(env);
  const ok = await worker.fetch(req("/api/content", { headers: { "x-token": data.token } }), env);
  assert.equal(ok.status, 200);
});

test("admin endpoints require the admin key", async () => {
  const env = mockEnv();
  const res = await worker.fetch(req("/api/admin/orders"), env);
  assert.equal(res.status, 401);
});

test("admin can list orders, reset an order, and rotate the access code", async () => {
  const env = mockEnv();
  const admin = { "x-admin-key": "test-admin-key" };
  const { data } = await activate(env);

  const list = await (await worker.fetch(req("/api/admin/orders", { headers: admin }), env)).json();
  assert.equal(list.total, 1);
  assert.equal(list.orders[0].deviceCount, 1);

  // Rotate the code: old code stops working, activated token still works.
  const rotate = await worker.fetch(req("/api/admin/set-access-code", {
    method: "POST", headers: admin, body: { accessCode: "NEWCODE99" },
  }), env);
  assert.equal(rotate.status, 200);
  const oldCode = await activate(env, { deviceId: DEV2 });
  assert.equal(oldCode.data.error, "BAD_CODE");
  const stillOk = await worker.fetch(req("/api/content", { headers: { "x-token": data.token } }), env);
  assert.equal(stillOk.status, 200);

  // Reset: tokens die, order can activate from scratch with the new code.
  const reset = await worker.fetch(req("/api/admin/reset", {
    method: "POST", headers: admin, body: { orderNo: ORDER },
  }), env);
  assert.equal(reset.status, 200);
  const dead = await worker.fetch(req("/api/content", { headers: { "x-token": data.token } }), env);
  assert.equal(dead.status, 401);
  const fresh = await activate(env, { accessCode: "NEWCODE99", deviceId: DEV3 });
  assert.equal(fresh.data.ok, true);
});
