import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/worker.js";
import { actionOf } from "../src/plugin/ops.js";
import {
  ENV_A,
  ENV_B,
  EVENT_SECRET,
  createFakeD1,
  createSigner,
  signedEvent,
  sqliteAvailable,
} from "./support.js";

afterEach(() => vi.unstubAllGlobals());

let n = 0;
async function setup(vars: Record<string, string> = {}) {
  const signer = await createSigner();
  // A unique URL per test: the Worker keeps one key cache per URL for the life of the isolate.
  const jwksUrl = `http://gateway-${(n += 1)}.test/jwks`;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string | URL | Request) =>
      Promise.resolve(
        String(url) === jwksUrl ? Response.json(signer.jwks) : new Response("no", { status: 404 }),
      ),
    ),
  );
  const env: Env = {
    DB: await createFakeD1(),
    KERNEL_JWKS_URL: jwksUrl,
    EVENT_SIGNING_SECRET: EVENT_SECRET,
    ...vars,
  };
  const call = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const { token = await signer.sign(), ...rest } = init;
    return worker.fetch(
      new Request(`http://plugin.test${path}`, {
        ...rest,
        headers: { "x-pluggie-context": token, "content-type": "application/json" },
      }),
      env,
    );
  };
  return { signer, env, call };
}

describe.skipIf(!sqliteAvailable)("worker with D1", () => {
  const review = { subject: "sku-1", rating: 5, body: "Great <b>stuff</b>" };

  it("serves the manifest", async () => {
    const { env } = await setup();
    const res = await worker.fetch(
      new Request("http://plugin.test/.well-known/pluggie-plugin"),
      env,
    );
    expect(await res.json()).toMatchObject({ id: "reviews", runtime: { apiVersion: "v1" } });
  });

  it("submits, approves, lists and scopes by environment", async () => {
    const { call, signer } = await setup();
    const submitted = await call("/ops/submit", { method: "POST", body: JSON.stringify(review) });
    expect(submitted.status).toBe(201);
    const created = (await submitted.json()) as { id: string; status: string };
    expect(created.status).toBe("pending");

    const other = await signer.sign({ environmentId: ENV_B });
    expect(await (await call("/ops/list", { token: other })).json()).toEqual({ reviews: [] });
    const foreign = await call("/ops/approve", {
      method: "POST",
      token: other,
      body: JSON.stringify({ id: created.id }),
    });
    expect(foreign.status).toBe(404);

    const approved = (await (
      await call("/ops/approve", { method: "POST", body: JSON.stringify({ id: created.id }) })
    ).json()) as { status: string; approvedAt: string };
    expect(approved.status).toBe("approved");
    const again = (await (
      await call("/ops/approve", { method: "POST", body: JSON.stringify({ id: created.id }) })
    ).json()) as { approvedAt: string };
    expect(again.approvedAt).toBe(approved.approvedAt);
    const list = (await (await call("/ops/list?status=approved&limit=5")).json()) as {
      reviews: unknown[];
    };
    expect(list.reviews).toHaveLength(1);
  });

  it("refuses a missing action, a wrong audience and a bad context", async () => {
    const { call, signer } = await setup();
    const noAction = await signer.sign({ actions: [actionOf("list")] });
    expect(
      (await call("/ops/submit", { method: "POST", token: noAction, body: JSON.stringify(review) }))
        .status,
    ).toBe(403);
    const wrongAudience = await signer.sign({}, { audience: "pluggie-ext-plugin:other" });
    expect((await call("/ops/list", { token: wrongAudience })).status).toBe(401);
    expect((await call("/ops/list", { token: "nope" })).status).toBe(401);
  });

  it("records signed events once and refuses a bad signature", async () => {
    const { env } = await setup();
    const body = JSON.stringify({
      id: "evt-1",
      type: "content.entry.created",
      occurredAt: "2026-01-01T00:00:00Z",
      environmentId: ENV_A,
      data: {},
    });
    const send = async (header: string) =>
      worker.fetch(
        new Request("http://plugin.test/events", {
          method: "POST",
          headers: { "x-pluggie-signature": header },
          body,
        }),
        env,
      );
    expect(await (await send(await signedEvent(body))).json()).toEqual({
      received: true,
      duplicate: false,
    });
    expect(await (await send(await signedEvent(body))).json()).toEqual({
      received: true,
      duplicate: true,
    });
    expect(
      (await send(await signedEvent(body, ["other", "secret", "value", "xx"].join("-")))).status,
    ).toBe(401);
  });

  it("renders the admin page escaped and answers readyz", async () => {
    const { call, signer, env } = await setup();
    await call("/ops/submit", { method: "POST", body: JSON.stringify(review) });
    const ctx = await signer.sign({ actions: [] });
    const page = await worker.fetch(
      new Request(`http://plugin.test/admin/moderation?ctx=${ctx}`),
      env,
    );
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Great &lt;b&gt;stuff&lt;/b&gt;");
    expect((await worker.fetch(new Request("http://plugin.test/readyz"), env)).status).toBe(200);
  });

  it("fails fast on a bad environment", async () => {
    const { env } = await setup({ KERNEL_JWKS_URL: "nope" });
    expect(() => worker.fetch(new Request("http://plugin.test/healthz"), env)).toThrow(
      /KERNEL_JWKS_URL/,
    );
  });
});
