# Catalog and capabilities

Two different catalogs feed a compiled route:

- the **models.dev dataset** answers *what a model is* — name, limits,
  modalities, reasoning levels, cost — and powers `inherit`;
- **pi-ai's installed provider table** answers *how a model's wire dialect
  behaves inside a conversation* and powers automatic mid-conversation
  capability inheritance.

They are separate on purpose. models.dev has richer metadata; pi-ai has the
protocol switches.

## models.dev

The metadata catalog is [models.dev](https://models.dev/api.json). At the time
of writing it describes 223 providers and 8133 models, against pi-ai's 39
providers and 1354 models. The plugin fetches it at startup, caches it beside
`models.json` (`model-split-catalog.json`), and refreshes it conditionally with
the stored `ETag`.

- **Second origin.** `https://models.opencode.ai/api.json` is opencode's mirror
  of the same file and is tried if the first origin is unreachable. Each origin
  gets a 20-second timeout.
- **Offline and cold-start use.** The cache is what makes the plugin usable with
  no network: a failed refresh is logged and the cached dataset stays in use.
- **Shape check.** A response must look like a provider table (at least one
  entry with a `models` object) before it replaces the cache, so a captive
  portal or error page cannot silently become the catalog.
- **Refresh is non-fatal.** A refresh that fails only means a missed update. The
  document is recompiled when a new dataset arrives.

### What is adapted

| models.dev | Becomes |
| --- | --- |
| `name` | `name` |
| `limit.context` | `contextWindow` |
| `limit.output` | `maxTokens` |
| `modalities.input` | `input`, restricted to `text` and `image` |
| `reasoning` + `reasoning_options` | `reasoningEfforts` (a level-to-wire map) |
| `cost` | `cost` with `input`, `output`, `cacheRead`, `cacheWrite` |
| `provider.npm` | An inferred wire protocol where the package is unambiguous |

The effort vocabulary is narrowed to the levels the route profile accepts
(`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`). models.dev's `none`
is deliberately not turned into a selectable level: the Responses and
chat-completions builders fall back to `"none"` for *every* request that names
no effort, so inheriting it would put `"none"` on default requests that many
gateways reject. A cross-provider route
that genuinely wants that spelling declares `reasoningEfforts: { off: "none" }`
and owns the choice. A model whose only option is `off` is treated as a
non-reasoning model.

Cost records without finite `input` and `output` are treated as absent rather
than guessed; the route then falls back to the adapter's zero default unless the
entry declares its own rates. For an inherited cost, the cache rates default to
zero so pi-ai's pricing arithmetic never sees `undefined`.

### Protocol inference

models.dev carries no wire protocol: its provider `api` field is a base URL.
A protocol is therefore derived only from the provider's SDK package, and only
for unambiguous packages:

| `provider.npm` | Protocol |
| --- | --- |
| `@ai-sdk/anthropic` | `anthropic-messages` |
| `@ai-sdk/openai` | `openai-responses` |
| `@ai-sdk/openai-compatible` | `openai-completions` |

Everything else yields no derivation, and the document must state `api`. A
declared `api` always wins over the derivation. This matters for a gateway that
resells OpenAI models over the Responses API while its package suggests
chat-completions: the derivation is a fallback, not an authority.

## Mid-conversation capabilities (pi-ai)

DSH 0.2.1+'s pi-ai adapter reports two per-model transcript capabilities: a
system-prompt update inside the history (`systemPromptUpdate: "in-history"`)
and a dynamic tool-list change (`toolUpdate`). It derives them from `compat`
flags that pi-ai records per model. models.dev has no such field, so `inherit`
cannot reach them.

The plugin reads pi-ai's installed provider table once, at load, and indexes
every model's five transcript switches:

- `supportsMidConvoSystemMessages`
- `supportsMidConvoToolChanges`
- `supportsMidConvoToolAdditions`
- `supportsAdditionalTools`
- `supportsToolSearch`

**Inheritance is automatic.** An entry whose `inherit` names a model pi-ai also
ships picks up that model's switches without stating anything more. The document
already stated the identity, so a second field restating it would only be a way
to forget.

Controls, in increasing order of specificity:

| Where | Effect |
| --- | --- |
| Plugin config `inheritCapabilities: false` | Turns the automatic part off document-wide. Explicit `inheritCompat: "provider/model"` still resolves. |
| Entry `inheritCompat: false` | This entry claims no capabilities. |
| Entry `inheritCompat: "provider/model"` | Reads from another pi-ai model instead of the inherited one. |
| Entry `compat: { … }` | Shallow-merges over the result, flipping one flag without restating the rest. |

The source model's protocol must match the route's, because the flags describe
what one wire dialect does with a mid-conversation message. A mismatch copies
nothing and reports a per-entry warning. An explicit source that pi-ai does not
know is also a warning; an automatic miss is simply a model with no recorded
capabilities, which is the ordinary case. An `aliasOf` entry inherits the block
its target resolved.

Only those five switches are copied. pi-ai's compat objects also carry
request-shaping switches (`forceAdaptiveThinking`, `supportsStrictTools`,
`allowedFallbackModels`, cache-control format, …); those belong to the vendor's
own endpoint, so copying them onto a gateway that merely speaks the same dialect
would change request bodies for a route they were never measured on. A route
that needs one declares it in `compat`.

> **No pi-ai install needed for the document itself.** `@earendil-works/pi-ai`
> is an optional peer. Without it, every route still compiles and
> `inheritCompat` simply resolves nothing, with a warning. The models.dev
> catalog is still available from its cache.

## What is not inherited

- **Cost** is inherited (vendor list price) and can be overridden per entry.
- **`compat` request-shaping flags** are not inherited.
- **Provider-level fields** other than `api` are not inherited from the catalog;
  a custom provider states its own base URL, credentials, headers, timeouts, and
  retry policy.
- **`inheritCompat`** never invents a capability: a catalog entry that records
  no switches contributes none.
