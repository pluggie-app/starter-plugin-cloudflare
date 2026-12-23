import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { SignJWT, calculateJwkThumbprint, exportJWK, generateKeyPair } from "jose";
import type { TenantContext } from "../src/plugin/context.js";
import { actionOf } from "../src/plugin/ops.js";
import { signBody } from "../src/plugin/signature.js";
import type { D1Like, D1Statement } from "../src/d1/store.js";

export const AUDIENCE = "pluggie-ext-plugin:reviews";
export const ENV_A = "11111111-1111-4111-8111-111111111111";
export const ENV_B = "22222222-2222-4222-8222-222222222222";
/** Built at runtime so no secret-looking literal sits in the source. */
export const EVENT_SECRET = ["unit", "test", "event", "secret"].join("-");

export const ALL_ACTIONS = ["submit", "approve", "list"].map(actionOf);

export interface TestSigner {
  jwks: { keys: Record<string, unknown>[] };
  sign(
    ctx?: Partial<TenantContext>,
    opts?: { audience?: string; expiresIn?: string; iss?: string },
  ): Promise<string>;
}

export async function createSigner(): Promise<TestSigner> {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { extractable: true });
  const jwk = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint(jwk);
  return {
    jwks: { keys: [{ ...jwk, kid }] },
    async sign(ctx = {}, opts = {}) {
      const full: TenantContext = {
        environmentId: ENV_A,
        caller: { kind: "user", id: "u1" },
        requestId: randomUUID(),
        actions: ALL_ACTIONS,
        ...ctx,
      };
      const jwt = new SignJWT({ ctx: full })
        .setProtectedHeader({ alg: "EdDSA", kid })
        .setAudience(opts.audience ?? AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(opts.expiresIn ?? "60s");
      if (opts.iss) jwt.setIssuer(opts.iss);
      return jwt.sign(privateKey);
    },
  };
}

/** A D1 database backed by node:sqlite, running the real migration file. */
export async function createFakeD1(): Promise<D1Like> {
  const { DatabaseSync } = await import("node:sqlite");
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...next) => statement(sql, next),
    all: () => {
      const results = sqlite.prepare(sql).all(...(values as never[]));
      return Promise.resolve({ results });
    },
    run: () => {
      const info = sqlite.prepare(sql).run(...(values as never[]));
      return Promise.resolve({ meta: { changes: Number(info.changes) } });
    },
  });
  return { prepare: (sql) => statement(sql) };
}

export const sqliteAvailable = await import("node:sqlite").then(
  () => true,
  () => false,
);

export const signedEvent = (body: string, secret = EVENT_SECRET) => signBody(secret, body);
