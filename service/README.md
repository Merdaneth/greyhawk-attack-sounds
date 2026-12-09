# Private JEV classifier service

Run this companion on the Foundry host. It requires Node 22+ or Docker, an
OpenRouter key, and a random **classifier service token**. The browser only gets
the service token, which authorizes this restricted sound-classification endpoint.
The OpenRouter key stays in the server environment and is never returned by API
responses, included in a module ZIP, or stored in Foundry settings.

## Docker

Clone this repository on the server. In its `service` directory:

```sh
cp .env.example .env
chmod 600 .env
# Edit .env locally on the server; do not commit it.
openssl rand -hex 32
# Use that random string for CLASSIFIER_TOKEN.
docker compose up -d --build
```

Set `.env` to your real OpenRouter key, your random token, and the exact Foundry
origin (`https://pits.greyhawk.nl`). Keep `CLASSIFIER_HOST=0.0.0.0` inside Docker:
Compose publishes it only on the host's loopback interface. The persistent Docker
volume stores the classification cache. The application stores no raw action
descriptions in that server cache, only hashed request keys and resulting choices.

The Docker build context is the repository root, not the service folder. The
service image explicitly copies the catalog and code; no audio is included.

Add this location **inside the existing HTTPS server block** in your reverse
proxy (Nginx example). Preserve your current Foundry and WebSocket routing:

```nginx
location /sound-classifier/ {
    client_max_body_size 16k;
    proxy_pass http://127.0.0.1:3188/;
    proxy_read_timeout 10s;
    proxy_set_header Host $host;
}
```

Do not expose port 3188 directly to the Internet. This snippet is an example to
adapt to the existing proxy; test its configuration before reloading the proxy.
The API requires the service token even when proxied on the Foundry hostname.

## Without Docker

Copy the example environment file, set `CLASSIFIER_HOST=127.0.0.1`, and change
`CLASSIFIER_CACHE` to a persistent path **outside the Foundry public Data folder**.
Use the same HTTPS proxy location as above. From the repository root:

```sh
node --env-file=service/.env service/server.mjs
```

Run this as an unprivileged user with a service manager for persistence. The
classification cache directory must be writable by that user. Do not run
multiple independent instances against the same JSON cache file.

## Configure Foundry

1. Install/update Greyhawk Attack Sounds to 0.3.0 or later.
2. Log in as the active GM. With multiple active GMs, the lowest user ID handles
   automatic classification; configure its browser. New decisions require that
   connected GM to be able to see the action's message.
3. Open **Game Settings → Greyhawk Attack Sounds → Open Sound Library**.
4. Enter **CLASSIFIER_TOKEN**, not the OpenRouter key, and save it. It is stored
   only in that browser's local storage. “Forget service token” removes it there.
5. Set **Classifier service URL** to `/sound-classifier/classify` and enable
   **Use cached AI sound matching**. Checks are included by default; toggle them
   separately if desired. All listeners must have the module enabled.
6. Use a disposable ability, refresh the library's recent actions, and inspect its
   pool and confidence. Customize it, then use it again to verify the cached choice.
   Preview plays locally; it does not consume another model request.

The library deliberately offers Silent as a choice: this pack has weapons and
magic, not a bespoke sound for every skill. Custom sound files can be assigned
to existing pools using the library editor. Catalog descriptions sent to JEV are
maintained by the service; rebuild it after changing the shipped catalog.

## API and limits

- `GET /health` (authenticated): returns readiness, model ID and cache count.
- `POST /classify`: `{ "action": { "name": "…", "description": "…" }, "force": false }`.
  The service sanitizes and bounds known action fields, uses its own candidate
  catalog, and validates the typed returned category and confidence.
- `force: true` bypasses the service cache, for explicit reclassification.
- Only the configured Origin is accepted. Requests without Origin still require
  authentication, for server-side diagnostics. No wildcard CORS.
- Maximum request body 16 KiB; upstream timeout 6.5 seconds; default 40 uncached
  calls/minute and 2,000/day per service process. These counters reset on restart;
  they are not an account billing cap. Configure spending limits on the
  OpenRouter key as appropriate. Cached requests do not consume those counters.
- Shared world cache holds up to 5,000 assignments; server cache up to 50,000.
- Upstream refusal, malformed choice, authentication failure, timeout or rate
  limit does not become a successful permanent assignment.

The service token is a restricted credential for spending on sound decisions;
share it only with trusted GMs and rotate it in `.env` if needed. Players receive
sound choices through Foundry messages, not either service credential.

The module sends action descriptions to OpenRouter only after AI is explicitly
enabled. Provider data handling follows the OpenRouter/TypeSafe account settings.
Automated tests mock upstream decisions. A separate live smoke test passed five
synthetic cases on 9 December 2026 using `typesafe/jev-1.14-20261014`; cached replay
made zero additional model calls. This is a small integration check, not an
accuracy benchmark for every D&D ability.

References:

- [OpenRouter Decisions API](https://openrouter.ai/docs/guides/features/decisions)
- [TypeSafe models](https://docs.typesafe.ai/models)
