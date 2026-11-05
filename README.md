# Oh My Model

English | [简体中文](README.zh-CN.md)

Independently managed model providers, models, and prompts for DeepSeek Harness.
Definitions live in a separate `models.json` in the Harness home directory and are edited
in the **Oh My Model** panel under **Settings → Models**, in English or Chinese
following your Harness language preference.

## Features

- Manage multiple providers and API gateways in a single configuration file.
- Inherit context window, output limits, input types, reasoning levels, and pricing
  from the [models.dev](https://models.dev) catalog.
- Reuse sibling model definitions within the same provider, specifying only overrides.
- Append dedicated system prompts per model, active only when that model is selected.
- Fine-grained control over upstream model IDs, request parameters, cost rates, and compaction policies.

Requires DSH `>=0.1.5-rc.3 <0.3.0` and Node.js `>=22.13`.

## Installation

Install `dsh-oh-my-model@0.1.0-1` from the **Plugins** page. You can also install from a local directory:

1. Open **Plugins** in the sidebar and install the package using the directory's absolute path.
2. Restart DSH, then navigate to **Settings → Models** to access the **Oh My Model** panel below.

To upgrade a local installation, keep the existing link, update the files in the directory, and
restart DSH. (Refreshing the browser alone does not reload host modules.)

## Quick start

1. Click **Add**, then enter the provider ID, display name, base URL, and protocol
   (the protocol may be left blank when it can be auto-detected).
2. Enter your key in **API key** and click **Save credential**.
3. Click **Add model** and fill in the model ID. Use **inherit from** to pick a
   catalog preset, or **alias a sibling** to reuse an existing model from this provider.
4. Unset fields inherit automatically; gray text displays the resolved values.
5. **Prompt** appends a model-specific system prompt; **Advanced settings** configures
   custom request parameters and compaction policies.
6. Click **Save**. Edits remain drafts until saved.

The search box at the top filters providers and models by name or ID; press `Escape` or
click **Clear search** to reset. The interface warns before closing or refreshing with unsaved changes,
and confirms before discarding edits or loading external revisions.

## Example: GPT-6 Luna with a fast variant

Add a provider, create `gpt-6-luna`, and select `openai/gpt-6-luna` in
**inherit from**. Add `gpt-6-luna-fast` as an alias of `gpt-6-luna`, set its
upstream model ID to `gpt-6-luna`, and add `{"service_tier":"priority"}` to its
request parameters. Click **Save**.

The same setup in `models.json`:

```json
{
  "version": 1,
  "providers": {
    "gateway": {
      "displayName": "My gateway",
      "api": "openai-responses",
      "baseURL": "https://gateway.example/v1",
      "apiKeyEnv": "GATEWAY_API_KEY",
      "models": {
        "gpt-6-luna": {
          "inherit": "openai/gpt-6-luna"
        },
        "gpt-6-luna-fast": {
          "aliasOf": "gpt-6-luna",
          "upstreamId": "gpt-6-luna",
          "name": "GPT-6 Luna · Fast",
          "samplingParams": {
            "service_tier": "priority"
          }
        }
      }
    }
  }
}
```

Replace the example URL with your endpoint and store your key under
`GATEWAY_API_KEY` using **Save credential**. The base model inherits its limits,
input modalities, reasoning options, and pricing from the catalog. The fast alias
shares those defaults and dispatches upstream as `gpt-6-luna` with priority service.
Priority service requires endpoint support. Availability, latency, and pricing
follow your provider’s priority tier. Override `cost` on the fast alias to match
your provider’s rates.

## Saving a key vs. saving models

| Item | API key | Model configuration |
| --- | --- | --- |
| Written to | Harness credentials store | `models.json` |
| Action | **Save credential** | **Save** |
| Takes effect | Immediately | After save is applied |
| Affected by **Discard** | No | Yes |
| Stored in file | Only the `apiKeyEnv` reference | Provider and model definitions |

- The API key is never written to `models.json`; the file holds only the reference name.
- After modifying a credential reference, save the model configuration for the change to take effect.

## Inheritance

- **inherit from**: Copies display name, context window, output limit, input modalities,
  reasoning levels, and cost from a models.dev entry. Explicitly set fields override inherited values.
- **alias a sibling**: Reuses another model definition from the same provider, specifying only
  overrides and inheriting its prompt.
- Mid-conversation capabilities (dynamic prompt updates, tool changes) are inherited automatically
  when the target matches pi-ai's built-in catalog. Use `inheritCompat` to opt out or specify another source.

## Prompts

- `systemPrompt` is appended after the session system prompt, matched by the local provider and model ID.
- An alias inherits its target's prompt; `""` clears it, and **↺ inherited** restores it.
- Disabled models do not contribute system prompts.
- A Harness `complete` prompt override maintains normal precedence and supersedes appended sections.

Configuration defaults to `models.json` in the Harness home directory; the catalog cache and legacy
ownership records reside alongside it. Paths are configurable, and the file is watched automatically:
valid external edits apply immediately, while broken edits are safely ignored to retain the last known good configuration.

## Documentation

| Document | Contents |
| --- | --- |
| [Configuration](docs/configuration.md) | Grammar, fields, inheritance keywords, compaction, plugin config |
| [Catalog and capabilities](docs/catalog.md) | models.dev cache, protocol inference, capability inheritance |
| [Architecture](docs/architecture.md) | Modules, host composition, prompt injection, route service, endpoints |
| [Compatibility](docs/compatibility.md) | Version ranges, tested combinations, updates |

## License

MIT. See [`LICENSE`](LICENSE).
