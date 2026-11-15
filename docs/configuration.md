# Configuration reference

Oh My Model reads one JSON document — by default `$DSH_HOME/models.json` — and
compiles it into independent pi-ai provider routes. This page is the complete
reference for that document and for the plugin's own configuration.

Related files live next to `models.json` unless configured otherwise:

| File | Default | Purpose |
| --- | --- | --- |
| `models.json` | `$DSH_HOME/models.json` | The source document. |
| `model-split-catalog.json` | beside `models.json` | models.dev dataset cache, used for `inherit`. |
| `model-split-managed.json` | beside `models.json` | Ownership record for providers this plugin previously wrote into settings. |

`$DSH_HOME` is the harness home (usually `~/.dsh`). All three paths can be
overridden — see [Plugin configuration](#plugin-configuration).

## Minimal document

```json
{
  "version": 1,
  "providers": {
    "gateway": {
      "displayName": "Gateway",
      "apiKeyEnv": "GATEWAY_API_KEY",
      "baseURL": "https://gateway.example/v1",
      "models": {
        "gpt-5": { "inherit": "openai/gpt-5" },
        "gpt-5-fast": {
          "aliasOf": "gpt-5",
          "upstreamId": "gpt-5",
          "name": "GPT-5 (fast)",
          "samplingParams": { "service_tier": "priority" }
        }
      }
    }
  }
}
```

`models.example.json` in the package is a longer, runnable example.

## Document shape

```jsonc
{
  "version": 1,                 // optional; when present it must be 1
  "providers": {                // required
    "<provider id>": {
      // provider fields, plus "models" and optional "disabled"
      "models": {               // required
        "<model id>": { /* model fields and entry keywords */ }
      }
    }
  }
}
```

- Provider ids must not contain whitespace or `/`.
- Model ids must not contain whitespace. Model ids **may** contain `/` (for
  example `deepseek/deepseek-chat-v3.1`); an `inherit` reference splits at the
  first slash only.
- An entry's object key is its local id: the id shown in the Models page, stored
  in sessions, and used when selecting a model. `upstreamId` changes only the
  name sent on the wire.

## Provider fields

Provider fields are copied into the pi-ai route profile. Except where noted,
each accepts the value pi-ai itself accepts.

| Field | Meaning |
| --- | --- |
| `displayName` | Human-readable provider name. Defaults to the provider id. |
| `apiKeyEnv` | **A credential reference name**, never a key. Resolved from the Harness credentials store, then from the launch environment. Omit it when the provider id matches one pi-ai ships (its own auth is reused); an independent route without a reference sends no API key. |
| `api` | Wire protocol: `openai-responses`, `openai-completions`, or `anthropic-messages`. May be omitted when it can be resolved — see [Protocol resolution](#protocol-resolution). |
| `baseURL` | Endpoint base URL. Required for an independent route unless the provider id matches a provider pi-ai ships (then its base URL is the fallback). |
| `compat` | Provider-level pi-ai compatibility switches. |
| `defaultContextWindow`, `defaultMaxTokens`, `defaultInput` | Fallbacks for models that do not state their own. The adapter's defaults are `262144`, `32768`, and `["text"]`. |
| `headers` | A plain object of string header values. Anything else fails validation. |
| `reasoning` | Route-wide default reasoning level, e.g. `"high"`. It must be a real selectable level; `"off"` is not representable as a route default. |
| `thinkingBudgets`, `cacheRetention`, `transport`, `timeoutMs`, `websocketConnectTimeoutMs`, `streamIdleTimeoutMs` | Passed through to pi-ai. `streamIdleTimeoutMs` defaults to `300000`. |
| `maxRequestImageBytes`, `requestImagePixelBudget`, `requestImageMaxBytes` | Image limits, defaulting to `20971520`, `4194304`, and `1048576`. |
| `retryPolicy` | Resolved by the Harness retry-policy resolver. |
| `modelOverrides` | Rejected — this plugin always compiles an explicit model list, so put those fields on the model entries instead. |
| `disabled` | `true` keeps the definition but removes the provider from compiled routes. Must be a real boolean. |

Typed API keys are not document fields. The editor's **Save** writes any typed key to
the Harness credentials store and then saves the document, and **Discard** drops
typed keys with the rest of the draft. `models.json` only ever records the
`apiKeyEnv` reference; a key never appears in the document, the draft, a validation
request, or a log.

## Model fields

| Field | Meaning |
| --- | --- |
| `name` | Display name. Defaults to the model id. |
| `contextWindow` | Positive integer, in tokens. |
| `maxTokens` | Positive integer output cap. |
| `input` | Non-empty array containing only `"text"` and/or `"image"`. |
| `reasoningEfforts` | Maps selectable levels to wire spellings, or `false` for a non-reasoning model. |
| `compat` | Model-level pi-ai compatibility switches. Shallow-merged over inherited/provider switches. |

Everything else in an entry is either an entry keyword below, or an unknown
field that is reported as a warning and ignored. A known field that the pi-ai
route profile cannot carry — for example a model-level `reasoning`, which is a
provider field — is reported rather than silently dropped.

## Entry keywords

| Keyword | Effect |
| --- | --- |
| `inherit` | Clone metadata from one models.dev catalog entry, written `"provider/model"`. |
| `aliasOf` | Compose another entry of the **same** provider. Mutually exclusive with `inherit`. |
| `disabled` | Keep the definition, drop it from the compiled routes. Must be a real boolean. |
| `samplingParams` | Extra request-body fields, applied at request time. |
| `upstreamId` | The model name to send upstream, when it differs from the key. |
| `cost` | Per-million-token rates, applied at request time. |
| `compaction` | Per-model `compaction-basic` policy. |
| `inheritCompat` | Controls mid-conversation capability inheritance: `false` opts out, `"provider/model"` picks another source. |
| `systemPrompt` | Literal prompt text appended for this route. Aliases inherit it; `""` clears inherited text. |

### inherit

`inherit` reads one entry from the models.dev dataset: display name, context
window, max output tokens, input modalities, reasoning levels, and cost. Any
field stated on the entry overrides the inherited value. Unknown or unavailable
references make that entry a diagnostic; sibling entries still compile.

```json
"gpt-5": { "inherit": "openai/gpt-5", "contextWindow": 372000 }
```

The metadata source is the installed models.dev dataset; see
[Catalog](catalog.md).

### aliasOf

`aliasOf` composes a model defined in the same provider. The alias starts from
its target's resolved metadata — including cost and `systemPrompt` — then
applies its own fields. Chains are followed, with a cycle check and a maximum of
64 hops.

```json
"gpt-5":      { "inherit": "openai/gpt-5" },
"gpt-5-fast": { "aliasOf": "gpt-5", "upstreamId": "gpt-5", "name": "GPT-5 (fast)" }
```

`aliasOf` is for sharing a definition, not for changing the wire name. If the
alias should request a different model than its key suggests, say so with
`upstreamId`. It is deliberately not inferred: a document can legitimately
contain both a bracketed variant that sends its target's name and an entry that
borrows its shape while sending its own name.

### upstreamId

The local key is what the Models page and the session know; `upstreamId` is what
the request names. Use it when the readable key differs from the real model name.

```json
"gpt-6-luna[fast]": {
  "inherit": "openai/gpt-6-luna",
  "upstreamId": "gpt-6-luna",
  "samplingParams": { "service_tier": "priority" }
}
```

Without `upstreamId`, `[fast]` would be sent upstream. Setting it to the key
itself only produces a warning.

### samplingParams

Extra fields written into the request body verbatim. The spelling is whatever
the upstream provider expects.

```json
"gpt-6-astra[fast]": {
  "aliasOf": "gpt-6-astra",
  "upstreamId": "gpt-6-astra",
  "samplingParams": { "service_tier": "priority" }
}
```

Values are merged underneath per-request caller values, so a call that supplies
its own `service_tier` wins. `samplingParams` must be a JSON object; an empty
object is reported as a warning because it adds nothing. Note that options like
`service_tier: "priority"` require upstream provider support, may carry different
pricing, and provide no performance guarantee.

### cost

Per-million-token rates in pi-ai's spelling. `input` and `output` are required
when the entry declares `cost`; `cacheRead` and `cacheWrite` default to zero.
All four rates are always present in the compiled result because pi-ai
multiplies every one while pricing a response — a missing cache rate would
report a `NaN` total rather than a free one.

Cost is inherited from the catalog and can be overridden per entry. When neither
the entry nor its source declares one, the private adapter's default is zero.

```json
"gpt-6-sol": {
  "inherit": "openai/gpt-6-sol",
  "cost": { "input": 1.25, "output": 10, "cacheRead": 0.125 }
}
```

### reasoningEfforts and reasoning

`reasoningEfforts` maps selectable level names to the value actually sent on the
wire. Levels come from the entry or its inheritance, and only a level that was
actually selected is sent.

```json
"gpt-6-sol": {
  "inherit": "openai/gpt-6-sol",
  "reasoningEfforts": { "off": "none", "low": "low", "high": "high" }
}
```

Two details matter:

- **The default request carries no reasoning field.** When no level is selected
  and the provider declares no `reasoning` default, nothing is sent, so the
  provider applies its own default.
- **`off` is not distinguishable from that default on the wire.** pi-ai's own
  stream builders rewrite an explicit `off` into "no reasoning option", exactly
  like an unset level. Therefore `off: null` means the level does not exist and
  keeps default requests free of a reasoning field. Only declare
  `off: "none"` when the gateway accepts `none` on default requests too,
  because pi-ai will send it there.

The route-wide `reasoning` field is a pi-ai level name. It must be a real level;
a route default of `"off"` is refused. The snake_case `reasoning_effort` spelling
used by some routers is not a field here and is reported as unknown.

### compat and inheritCompat

The only capabilities this plugin inherits from pi-ai's own catalog are the
five transcript switches that decide whether a conversation can change its
system prompt or tool list mid-flight:

- `supportsMidConvoSystemMessages`
- `supportsMidConvoToolChanges`
- `supportsMidConvoToolAdditions`
- `supportsAdditionalTools`
- `supportsToolSearch`

Inheritance is automatic when `inherit` names a model pi-ai ships, and only
when the source model's protocol matches the route's. Deviation is stated, not
required:

| Where | Effect |
| --- | --- |
| Plugin config `inheritCapabilities: false` | Turns the automatic part off document-wide. Explicit references still resolve. |
| Entry `inheritCompat: false` | This entry claims no such capabilities. |
| Entry `inheritCompat: "provider/model"` | Read capabilities from another pi-ai model. |
| Entry `compat: { … }` | Shallow-merged over whatever was inherited, so one flag can be flipped without restating the rest. |

Request-shaping pi-ai switches (`forceAdaptiveThinking`, `supportsStrictTools`,
`allowedFallbackModels`, …) are **not** inherited: they belong to the vendor's
own endpoint, and copying them onto a gateway that merely speaks the same
dialect would change request bodies for a route they were never measured on.
Declare them on the route if needed.

### systemPrompt

Literal text appended after the session system prompt for this route. It is
installed as a Harness prompt section, not as adapter metadata.

```json
"base":  { "inherit": "openai/gpt-5", "systemPrompt": "Explain assumptions and verify calculations." },
"fast":  { "aliasOf": "base" },
"plain": { "aliasOf": "base", "systemPrompt": "" }
```

- An alias inherits its target's prompt.
- `systemPrompt: ""` clears inherited text.
- A disabled route contributes no prompt.
- A Harness `complete` system-prompt override keeps its normal precedence and
  suppresses appended sections, including this one.

Matching is by the local provider/model id, never by `upstreamId`.

### disabled

`"disabled": true` on a provider or model keeps the definition in the document
but drops it from the compiled routes. It must be a real boolean; a quoted
`"true"` is an error rather than a silently enabled route. A provider with no
enabled models is omitted with a warning.

### compaction

Declares the `@deepseek-ai/dsh-compaction-basic` policy for one model, replacing
the per-model `modelPolicies` table that would otherwise be hand-written into
profile YAML.

```json
"gpt-6-sol": {
  "inherit": "openai/gpt-6-sol",
  "contextWindow": 372000,
  "compaction": {
    "thresholdRatio": 0.85,
    "headroomTokens": 8192,
    "retainTokens": 16384
  }
}
```

Every field of the engine's per-target policy is accepted:

| Field | Meaning |
| --- | --- |
| `thresholdRatio` | Window fraction that triggers compaction, greater than 0 and at most 1. |
| `headroomTokens` | Extra space reserved before triggering; integer of 0 or more. |
| `retainRatio` | Window fraction to retain; **exclusive with** `retainTokens`. |
| `retainTokens` | Minimum tokens to retain; **exclusive with** `retainRatio`. |
| `maxTokens` | Summary output cap; positive integer. |
| `summarizationProvider`, `summarizationModel` | Summary target; set both or neither. |
| `compactionRetries`, `maxOverflowRetries` | Retry counts; integers of 0 or more. |

The engine resolves the trigger as
`min(contextWindow × thresholdRatio, contextWindow − reserved − headroomTokens)`,
where `reserved` is the request's own output cap (the model's `maxTokens`). Two
consequences:

- `thresholdRatio` does nothing while the output reservation is the smaller
  term. On a large window, `headroomTokens` is usually what moves the trigger.
- `retainTokens` is a **minimum**, not a maximum: the engine keeps at least that
  much recent history.

A model with no `compaction` object contributes no policy and keeps the engine
defaults. `retainRatio` must be lower than `thresholdRatio`. When
`thresholdRatio` is omitted, the engine default (0.8) applies; a `retainRatio`
at or above it is reported as a warning. A retention that cannot fit the declared
window is also a warning. Only a compaction
backend that exposes a `modelPolicies` table is touched — the engine's
transaction, retention algorithm, summarizer, and session log are not modified.

## Protocol resolution

A route's wire protocol is resolved in this order:

1. The provider's declared `api` — always wins.
2. A protocol derived from the provider's SDK package in the models.dev dataset:
   `@ai-sdk/anthropic` → `anthropic-messages`,
   `@ai-sdk/openai` → `openai-responses`,
   `@ai-sdk/openai-compatible` → `openai-completions`.
3. A single protocol supplied by the models' `inherit` entries.
4. Otherwise the provider is refused with an error and must state `api`. If its
   models inherit **different** protocols, it must state which one the route
   speaks.

The Settings editor offers `auto` only where step 2 or 3 can actually resolve,
because the compiler reports that decision as `apiSources`.

## Validation, diagnostics and failure policy

- A **structurally** broken document throws and cannot be saved: not a JSON
  object, a `version` other than 1, missing/invalid `providers`, invalid ids,
  non-finite numbers (e.g. `1e309`), or nesting beyond 256 levels.
- A broken **entry** becomes a diagnostic and is dropped; its siblings still
  compile and can still be saved. Examples: unknown `inherit` reference, alias
  cycle, `inherit` + `aliasOf` together, invalid field type, missing protocol.
- Unknown fields are reported as warnings and ignored. An unknown **root** field
  also issues a warning noting that saving will drop it.
- Saving a structurally invalid draft is refused before the file is modified on disk.
- An invalid external edit leaves active routes running on the last known good snapshot;
  the editor displays the file error and current routes remain unchanged.

## Plugin configuration

The bundle patch accepts:

```yaml
- insert:
    - id: dsh-oh-my-model
      name: 'dsh-oh-my-model'
      config:
        path: !!js dshHomePath('models.json')  # the default location
        debounceMs: 100                        # external-edit settle time
        # catalogPath: ...                     # default: <dir of path>/model-split-catalog.json
        # statePath: ...                       # default: <dir of path>/model-split-managed.json
        # refreshCatalog: true                 # fetch models.dev in the background
        # inheritCapabilities: true            # automatic mid-conversation capability inheritance
```

| Key | Default | Meaning |
| --- | --- | --- |
| `path` | `<DSH home>/models.json` | Source document. |
| `catalogPath` | beside `path` | models.dev cache. |
| `statePath` | beside `path` | Ownership record for legacy managed settings entries. |
| `dshHome` | Harness home | Base used when `path` is omitted. |
| `debounceMs` | `100` | Time the file watcher waits for an external edit to settle. |
| `refreshCatalog` | `true` | Whether to refresh the cached dataset in the background. |
| `inheritCapabilities` | `true` | Document-wide switch for automatic capability inheritance. |

`path`, `catalogPath`, and `statePath` must be non-empty strings when present.
`inheritCapabilities` must be a boolean. The file is watched: an external edit
updates the live routes after the settle time, and a broken edit keeps the last
good routes.
