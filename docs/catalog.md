# Catalog and capabilities

Two different catalogs feed a compiled route:

- the **models.dev dataset** answers *what a model is* — name, limits,
  modalities, reasoning levels, cost — and powers `inherit`;
- **pi-ai's installed provider table** answers *how a model's wire dialect
  behaves inside a conversation* and powers automatic mid-conversation
  capability inheritance.

They are separate on purpose. models.dev has richer metadata; pi-ai has the
protocol switches.

## Live upstream model list

A third list is not a catalog: a provider can be asked which models it currently
advertises. The editor's **Fetch upstream models** button calls the host's `models`
route with the provider's base URL, protocol, and credential reference, and shows
the returned ids (see [Architecture](architecture.md#upstream-model-list)).

- It is **on demand**: fetched only when asked, never cached, and never merged into
  `models.json` on its own.
- It is **not authoritative**: it says which model ids exist at that endpoint, not
  what they can do. Limits, modalities, reasoning levels, and pricing still come from
  models.dev (`inherit`), and mid-conversation switches still come from pi-ai's
  capability table.
- Its only use is **adding entries**: the editor appends the selected ids to the
  provider as plain `{}` model entries in its draft. Nothing is written until Save,
  and a fetched entry then behaves like a manually typed one — it inherits the same
  way, once it states `inherit` or `aliasOf`.

## models.dev

The metadata catalog is [models.dev](https://models.dev/api.json). At the time
of writing it describes 223 providers and 8133 models, against pi-ai's 39
providers and 1354 models. The plugin fetches it at startup, caches it beside
`models.json` (`model-split-catalog.json`), and refreshes it conditionally with
the stored `ETag`.

- **Second origin.** `https://models.opencode.ai/api.json` is opencode's mirror
  of the same file and is tried if the first origin is unreachable. Each origin
  gets a 20-second timeout.
- **Offline and cold-start operation.** The disk cache ensures the plugin works
  without network access: a failed refresh logs a warning and the cached dataset
  remains in use.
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

The reasoning effort vocabulary is narrowed to the levels accepted by the route profile
(`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`). models.dev's `none`
is deliberately excluded from selectable levels: Responses and chat-completions
stream builders fall back to `"none"` for requests without an explicit effort setting,
so inheriting it would attach `"none"` to default requests that many gateways reject.
A cross-provider route requiring that specific wire spelling can declare
`reasoningEfforts: { off: "none" }` explicitly. A model whose only option is `off`
is treated as a non-reasoning model.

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

## Non-inherited fields and route overrides

- **`compat` request-shaping flags**: Parameters such as `forceAdaptiveThinking`
  or `supportsStrictTools` belong to the upstream vendor's endpoint and are not
  inherited; declare them explicitly in `compat` if needed.
- **Provider-level settings**: Aside from inferred `api`, custom providers must
  explicitly declare their own base URL, credentials, headers, timeouts, and retry policy.
- **Catalog omissions**: `inheritCompat` never invents a capability: a catalog entry
  that records no switches contributes none.
- **Cost overrides**: Inherited pricing reflects vendor list rates and can be
  overridden per entry.
