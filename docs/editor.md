# Settings editor

The editor lives in **Settings → Models**, below the built-in provider cards. It
is bilingual and follows the Harness language preference (English or Chinese).

The built-in cards edit providers owned by DSH's own adapters. Providers
maintained by this plugin appear only in the **Oh My Model** panel: their routes
are selectable in conversations like any other route, but they are not
duplicated as built-in editable cards. The panel edits the source document
(`models.json`); the cards above edit the settings projection.

## Editing model

- Every change is staged in a local draft. The header shows **unsaved** until
  **Save**.
- **Save** writes the whole document and updates the live routes.
- **Discard** drops the draft; it asks for confirmation while there are unsaved
  changes.
- **Reload** re-reads the file.
- Problems are reported live in the editor, each named by its document path,
  for example `providers.gateway.models.x.inherit: …`.
- A structurally broken draft cannot be saved. A draft with broken *entries* can
  be saved: those entries are dropped from the compiled routes and reported.
- A structurally broken draft is refused before anything is written. If the
  saved document compiles but the runtime rejects the routes, the file holds the
  new document while the live routes stay on the previous accepted set; the panel
  reports which of the two happened, and keeps your edits so they can be fixed.

### Search

The search field above the provider list, shown once at least one provider
exists, filters providers and models by name or ID. A provider stays visible when either its own name or id matches or one of its
models matches. Matching is case-insensitive and covers the provider id, display
name, model id, model name, and the resolved display name. While a query is
active, matching models are expanded automatically. **Clear search** or Escape
clears it; an empty result says no provider or model matched.

### Revision conflicts

A save is revision-fenced: it carries the content revision the panel loaded. If
the file changed on disk since then — another tab, an external editor, a script
— the save is refused instead of overwriting the newer edit. The panel offers:

- **Reload the newer revision** — adopt the file and re-apply your change. When
  the draft has unsaved changes, this asks for confirmation first; or
- **Overwrite with my draft** — replace the newer file with what you have.

That fence is also what makes two open tabs safe.

### Unsaved changes

While the draft differs from the file, refreshing or closing the page triggers the
browser's own leave confirmation. The panel does not discard the draft on its own.

## Fields inherit by default

An empty field is **not** an unset field. Grey text in the input is the value the
model actually resolves to. A `↺ inherited` control appears only once the entry
overrides it; using it returns the field to inheritance.

So capabilities are never forced:

- an alias shows its base's modalities already checked and labelled *inherited*;
- its reasoning levels are visible but read-only until touched;
- touching either one is what turns it into an explicit override.

## What each section edits

| Section | Contents |
| --- | --- |
| Connection | Provider id (rename), display name, base URL, API protocol. |
| Credentials | Credential reference and API-key entry. |
| Basic settings | Model id (rename), display name, context window, max output tokens, disabled. |
| Model source | `inherit from` (a provider select, then a model select; the large catalog is scoped by provider, with each provider's count) or `alias a sibling`. |
| Capabilities | Modalities, reasoning levels, mid-conversation capabilities. |
| Prompt | Appended system prompt. |
| Advanced settings | Request-body fields (`samplingParams`) and the compaction policy. |
| Advanced JSON | Any remaining pi-ai provider/model profile fields. |

Additional behavior worth knowing:

- **The API protocol is offered as `auto` only where it can resolve** — when
  pi-ai ships the provider, or when a model's `inherit` supplies one. The
  compiler decides that (`apiSources`), not the panel. Where neither supplies a
  protocol, the field is required and says so.
- **Choosing a provider in the inherit picker is navigation, not an edit.** The
  entry keeps what it inherited until a model is actually picked. Choosing
  *none* clears the field.
- **Alias vs inherit.** `inherit` reads the models.dev catalog; `aliasOf`
  composes another model of the same provider. They are mutually exclusive.
- **Mid-conversation capabilities** are inherited automatically from pi-ai's
  catalog when `inherit` names a pi-ai model. The editor states the outcome in
  plain words ("This route can update its system prompt in-history; tools may be
  added or removed between steps.") and offers an inheritance checkbox.
  Unchecking writes `inheritCompat: false`; an explicit source string remains
  supported for documents that need one.
- **Compaction** is edited as a form. Empty fields keep the engine defaults; the
  reset control restores them. Retention is either a token count or a window
  percentage, never both; the summary target is either inherited, the
  conversation model, or another provider/model pair.
- **Advanced JSON** accepts the remaining pi-ai fields. Unknown fields in the
  document are reported as warnings.

## Credentials vs. the model draft

The two are saved separately on purpose:

|  | API key | Model document |
| --- | --- | --- |
| Written to | The Harness credentials store | `models.json` |
| Trigger | **Save credential** (or **Remove credential**) | **Save** |
| Takes effect | Immediately | With the next successful route update |
| Undone by **Discard** | No | Yes, while the edit is still a draft |
| Stored on disk | Only the reference name (`apiKeyEnv`) | The provider/model definition |

The status line reports whether the reference is configured, writable, and
whether the value comes from the store or the environment. Replacing or removing
a key is immediate and independent of the model draft. If you change the
reference itself, save the model draft as well; route updates only pick it up
from the document.

Removing a stored key can reveal an environment fallback with the same name, so
the status may still read configured. Credentials are resolved per request:
validation and describe responses never include the key, and store errors are
reported without forwarding potentially secret values.

## Status and failure reporting

The header reports the outcome of the last applied update:

| Status | Meaning |
| --- | --- |
| `applied` / live | The private registration succeeded and the live routes match the document. |
| `applying…` | The update is in flight. |
| `rejected` | The adapter refused the compiled routes; the previous accepted routes remain live. The error is shown. |
| `invalid` | The document on disk is damaged; the last good routes remain in use. |
| `absent` / no file yet | There is no document yet; existing provider configuration is untouched. |
| `unsaved` | The draft differs from the file. |

A failed update never replaces the accepted routes. Foreign settings providers
are never overwritten; a same-name route produces a registration conflict
instead.

## Required fields and common checks

- Provider ids: no whitespace or `/`.
- Model ids: no whitespace.
- A rename onto an existing id is refused instead of deleting the other entry.
- `modelOverrides` cannot accompany an explicit model list; put those fields on
  the model entries.
- Headers must be a plain string dictionary.
- Positive numbers where sizes, limits, and timeouts are expected.
- `inherit` + `aliasOf` on one entry is an error; keep the one you meant.
