# Pluggie plugin kit: Cloudflare Worker

The same Pluggie plugin as [`starter-plugin-container`](https://github.com/pluggie-app/starter-plugin-container), as a Cloudflare Worker with D1 for data: the **reviews** sample. Same manifest, same endpoints (`/.well-known/pluggie-plugin`, `POST /ops/<name>`, `POST /events`, `GET /admin/moderation`, `/healthz`), same wire checks (EdDSA context against the gateway's JWKS, HMAC on events). `src/plugin/` is byte-identical in both kits; only the storage (`src/d1/`) and the entry (`src/worker.ts`) differ.

It never imports Pluggie code.

## Run it locally

```sh
npm ci
cp .dev.vars.example .dev.vars          # set EVENT_SIGNING_SECRET once the plugin is enabled
# set KERNEL_JWKS_URL in wrangler.toml [vars] to your Pluggie API
npm run db:migrate:local
npm run dev                             # http://localhost:8787
```

Check it: `curl localhost:8787/.well-known/pluggie-plugin`.

## Deploy

You need a Cloudflare account; nothing here deploys for you.

```sh
npx wrangler login
npx wrangler d1 create pluggie-plugin-reviews     # copy the database_id it prints into wrangler.toml
npm run db:migrate:remote
npx wrangler secret put EVENT_SIGNING_SECRET      # after enabling the plugin (see below); until then /events answers 503
npm run deploy
```

Set `KERNEL_JWKS_URL` in `wrangler.toml` to `<your Pluggie API>/.well-known/pluggie-external-jwks.json` first. The Worker URL is what Pluggie calls.

## Install it into Pluggie

```sh
export PLUGGIE_API_URL=https://api.example.com
export PLUGGIE_MANAGEMENT_TOKEN=...      # a management token with plugins.manage
export PLUGGIE_APP_ID=...
export PLUGGIE_ENVIRONMENT=dev
export PLUGIN_URL=https://pluggie-plugin-reviews.<you>.workers.dev
npm run install-plugin
```

It installs the plugin (Pluggie fetches and checks the manifest) and prints the next steps: turn on the Content service, enable the plugin with `approveGrants`, read its events secret and `wrangler secret put` it. For a local Pluggie stack that reaches `wrangler dev` on localhost, set `EXTERNAL_SERVICES_ALLOW_PRIVATE=1` and `ALLOW_PRIVATE_WEBHOOK_TARGETS=1` on Pluggie.

## Write your own op

Add the input schema to `src/plugin/model.ts` and one entry to `OPERATIONS` in `src/plugin/ops.ts`; the manifest, route and required action come from it. Add a store method and a new migration file (`migrations/0002_*.sql`; never edit a shipped one). Keep `src/plugin/` identical to the container kit's if you run both.

## Test

```sh
npm test            # unit tests, and the Worker handler against an in-memory D1 (node:sqlite)
npm run build       # typecheck and a wrangler dry run (no deploy)
npm run check       # npm ci, test, build
```

## License

MIT
