import { createPluginApp, JwksKeys, loadPluginConfig } from "./plugin/index.js";
import { createD1ReviewStore, type D1Like } from "./d1/store.js";

/** The bindings `wrangler.toml` declares: vars, secrets and the D1 database. */
export interface Env extends Record<string, unknown> {
  DB: D1Like;
}

// A Worker isolate serves many requests: keep the gateway keys (and their refetch cooldown) between them.
const keyCache = new Map<string, JwksKeys>();

function keysFor(urls: readonly string[]): JwksKeys {
  const id = urls.join(",");
  let keys = keyCache.get(id);
  if (!keys) {
    keys = new JwksKeys({ urls });
    keyCache.set(id, keys);
  }
  return keys;
}

export default {
  fetch(request: Request, env: Env): Response | Promise<Response> {
    const config = loadPluginConfig(env);
    const app = createPluginApp({
      config,
      store: createD1ReviewStore(env.DB),
      keys: keysFor(config.jwksUrls),
    });
    return app.fetch(request);
  },
};
