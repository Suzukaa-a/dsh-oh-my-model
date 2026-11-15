# Architecture

This document describes the internal architecture of `dsh-oh-my-model` for maintainers
and downstream consumers of its host services. Everyday plugin usage does not require this knowledge.

## Modules

| Module | Role |
| --- | --- |
| `core.js` | The compiler. Source document → pi-ai provider configuration, with no imports. Structural schema errors throw; an invalid entry produces a diagnostic while its siblings still compile. |
| `catalog.js` | Adapts the models.dev dataset into the entry shape the compiler consumes, and derives a protocol from each provider's SDK package. |
| `catalog-source.js` | The disk cache and conditional refetch: the I/O layer, decoupled from refresh policy. |
| `upstream-models.js` | The live upstream model list: derives the endpoint for one provider, performs the authenticated request with a bounded timeout, and normalizes the advertised ids. An editor helper, separate from the models.dev catalog and never persisted. |
| `capabilities.js` | The pi-ai transcript-capability catalog (the five mid-conversation switches). |
| `document.js` | The file store: load, compile, watch, revision-fenced atomic save, and last-known-good behavior for invalid external edits. |
| `managed.js` | Tracks which providers this plugin installed and the serialized profile installed for each. Nothing outside this record is ever removed. |
| `index.js` | The host plugin: owns the document, registers private routes, migrates previously managed settings entries, installs compaction policy, and serves the editor. |
| `custom.js` | A private `PiAiAdapter` instance with native retry-policy resolution and explicit reasoning capability normalization. |
| `custom-auth.js` | Durable pi-ai credential records and ambient auth over Harness credentials and launch-environment services. |
| `outbound.js` | Immutable route-local `ProviderStreams` wrappers for wire IDs, request-body defaults, and model costs. |
| `credentials.js` | Credential reference validation, write-only secret entry, and redacted presence responses. |
| `prompts.js` | Exact-route prompt sections tied to the accepted model configuration. |
| `compaction.js` | Synchronizes each active `compaction-basic` engine's per-model policies with the document. |
| `client.js` | The bilingual Web Settings editor, implemented in DSH's lazy-CJS bundle protocol with no build step. |

## Host composition

The base `llm-pi-ai` plugin remains mounted for any providers it owns. This
plugin registers its compiled providers with `ctx.llm.registerAdapter()` and
does **not** register them in DSH's configurable-provider directory, which is
what populates the built-in Models cards. The Oh My Model panel owns their
configuration; conversations can still select their models normally. Independent
registration needs no native settings namespace; settings is consulted only to
migrate the exact previously managed entries.

Each configuration update creates a new provider snapshot. The private adapter:

- maps a local key such as `gpt-6-luna[fast]` to its explicit `upstreamId`;
- merges `samplingParams` through pi-ai's public `ProviderStreams` interface;
- applies cost and wire-name adjustments per route;
- leaves prepared calls on their original snapshot.

No process-global prototype patch or private adapter method is used. The native
DSH provider registry, model metadata, reasoning preflight, and retry-policy
resolver remain authoritative.

### Legacy ownership migration

On upgrade, an existing `model-split-managed.json` record identifies entries
this plugin previously wrote into `llm-pi-ai` settings. Only an entry whose
stored profile still matches that record is removed, with a revision-fenced
`settings.mutate()`. Hand-written or subsequently edited entries are never
deleted. Ownership is revoked before removal. If a same-named foreign route
remains, private registration reports a conflict instead of claiming success.
The old `llm-pi-ai` adapter and other providers are left untouched.

The ownership record is scoped to the profile, settings entry, and document
path. Any missing, unreadable, malformed, or out-of-scope record defaults to
"own nothing" — preserving an existing route is always favored over deleting user
configuration. It is written atomically via a temporary file and rename.

## Per-model prompt sections

The plugin registers a scoped section (`model-split:system-prompt`) for every
Agent and fills it after the step's route is known:

1. On DSH 0.2.2+, the route is read from `context.modelSelection`.
2. On 0.2.1, it falls back to the presentation's `provider`/`model`
   assembly variables.
3. Before either is recorded, it falls back to the Agent's live options.

A narrow `system-prompt/assemble` listener updates **only** this section after
`next()`; other sections, contexts, variables, and tools keep their identity.
The prompt table is the set compiled from routes that were successfully
registered. If a later `agent/request` waterfall selects a different route after
assembly, the request is refused before admission rather than sending another
model's instructions. Prompt text is committed through the normal Harness prompt
history.

## Compaction policy installer

The plugin discovers active compaction engines in the service store (including
isolated realms) and replaces only their resolved `config.modelPolicies`
table. It retains each engine's pristine configuration so removing a tunable
restores the default, and it re-scans on `agent/created` so an engine mounted
after the document load receives the current table. Any backend without a
`modelPolicies` array is left alone; the compaction transaction, retention
algorithm, summarizer call, request envelope, and session log are untouched.

## Host route service

`ctx.get('modelSplitRoutes')?.resolve(provider, model)` returns a detached
`{ profile, model, wireId?, samplingParams? }` for a currently registered route.

- `profile` and `model` are the compiler's provider/model entries from the last
  successful registration.
- Credentials remain references, never resolved values.
- An unknown, disabled, or unregistered route returns `undefined`.
- A failed or conflicting update keeps returning the previous successfully
  registered version.
- The service is owned by the plugin fiber and disappears when it unloads.

Native consumers must preserve `model.id` as the local conversation, selection,
checkpoint, and replay identity. Use `wireId ?? model.id` only for the upstream
request body, and `samplingParams` as model defaults underneath per-request
values. A changed wire mapping must not reinterpret durable provider state that
was produced under the old mapping. The Codex Bridge, for example, consumes this
service rather than guessing private routes from the built-in settings namespace.

## Transport

The page talks to its host half over same-origin routes:

```
/dsh-oh-my-model/{describe,catalog,validate,save,reload,credential,models}
```

The legacy `/model-split/` prefix remains registered for already-open clients
during the rename. Every request goes through
`connection.requestRejection(req)` first, so the Host/Origin fence and the
browser login cookie guard these endpoints exactly like `/api`.

- `describe` and `catalog` are `GET`; the rest are `POST`.
- `POST` requires `content-type: application/json` and a JSON object body,
  bounded to 1 MiB.
- `save` is a full-document replacement fenced by the revision the client
  edited from. Errors respond with `409` for a revision conflict and `400` for an invalid
  document, retaining the previously accepted routes.
- Validation never touches the disk.

The document mutation surface stays deliberately small: every document write is one
atomic file replacement. Saving the editor's typed keys is a separate credentials-store
write performed before the document save; the key never enters the document.

### Upstream model list

`POST /dsh-oh-my-model/models` asks one provider's endpoint which models it
advertises; the editor uses it to add ids instead of having them typed. Every body
field is optional: `provider` (used only to fall back to a pi-ai built-in base URL),
`api` (default `openai-completions`), `baseURL`, `apiKeyEnv`, and `headers` (extra
upstream request headers, a plain object of string values). It uses the same
connection fence, login-cookie guard, JSON content-type check, and 1 MiB body bound
as the other `POST` routes, and is a thin proxy around one `fetch` with redirects
followed and a 15-second timeout:

- The endpoint is the base URL with trailing slashes trimmed and `/models` appended
  unless the pathname already ends with it. A bare-origin `anthropic-messages` base
  gets `/v1/models`, matching pi-ai's `https://api.anthropic.com` default.
- `openai-*` sends `authorization: Bearer <key>`; `anthropic-messages` sends
  `x-api-key` and `anthropic-version: 2023-06-01` — both only when a key resolved.
  Caller headers are applied last and win on a case-insensitive name collision.
  Without a reference no auth header is sent, so keyless local gateways work.
- Credentials stay references: `apiKeyEnv` is resolved from the credentials store,
  then from the launch environment, exactly like a compiled route. The key never
  reaches the response, the document, or a log line.

A success is `{ ok: true, models: [{ id, name? }], count, url }`, with `url` naming
the derived endpoint actually called. A bare array, `{ data: [...] }` and
`{ models: [...] }` are all accepted; entries may be strings or objects, with the id
taken from `id|model|modelId|slug|name` and the display name from
`name|display_name|displayName|label`. Ids are trimmed, ids containing whitespace
and duplicates are dropped, upstream order is preserved, and at most 2000 entries
are returned. A `name` equal to the id or empty is omitted. Failures are
`{ ok: false, code, message }`:

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `invalid-upstream-request` | A field has the wrong type, the base URL is not plain http(s) (or carries userinfo, a query, or a fragment), the `api` is unsupported, or `headers` is not a plain dictionary of valid string headers. |
| 400 | `missing-upstream-base-url` | No explicit base URL and no pi-ai built-in for `provider`. |
| 400 | `missing-credential` | `apiKeyEnv` was given but neither the credentials store nor the launch environment has a value. |
| 502 | `upstream-unauthorized` | The upstream answered 401 or 403. |
| 502 | `upstream-not-found` | The upstream answered 404. |
| 502 | `upstream-http-error` | Any other non-2xx; the message names the status. |
| 502 | `upstream-unreachable` | The request failed before a response arrived. |
| 502 | `upstream-invalid-response` | The body is not JSON or carries no recognized list. |
| 504 | `upstream-timeout` | The 15-second timeout fired. |

Messages may name the derived endpoint, the provider or the credential reference, and
the HTTP status; they never carry the key or the request headers. The route is
read-only: it writes neither the document nor the credential store. The editor keeps
the returned ids in its draft; nothing is persisted until Save. A fetched id becomes
the same `{}` entry a manually typed id would be, and the list is not cached or
merged into `models.json` on its own.

## Files and permissions

- `models.json` is written atomically under a file lock with mode `0600`; its
  directory is created with `0700`.
- The save compares the revision **inside** the lock, so two writers cannot both
  pass a stale check and then overwrite each other.
- The document is fully compiled before anything is written, so a document that
  parses but fails compilation cannot destroy or corrupt the existing working file.
- The catalog cache and ownership record are also written through temporary
  files and renamed.
- The file watcher ignores its own writes by comparing text; an identical
  observation is a no-op.

## Tests

`npm test` runs the compiler, catalog integration, upstream-model discovery,
document store, credentials, prompt, compaction, and client-bundle tests in a
plain Node process. The suite never needs the network: the catalog and the
upstream model route are exercised against an injected `fetch`, and the test that
walks the real dataset is skipped unless a copy exists at `/tmp/oc-catalog.json`
(override with `MODEL_SPLIT_TEST_DATASET`).

`npm run check` syntax-checks every published module and tool, and
`node tools/verify-document.mjs <models.json> <cached-catalog.json>` compiles a
real document, registers its routes, and asserts that every source route stays
advertised and resolvable without making a provider request or resolving a
credential.
