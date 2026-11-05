# Troubleshooting

The editor's header, its inline diagnostics, and the Harness log (lines starting
with `model-split:`, the legacy module name) report most problems. This page
maps a symptom to its cause.

## The panel says "no file yet" / absent

There is no `models.json` yet. The existing provider configuration is untouched.
Add a provider in the panel and save, or create the file explicitly:

```json
{ "version": 1, "providers": {} }
```

An empty file is treated as damaged while a previous document exists, on purpose:
an empty file is more likely a failed write than a request to delete every
route. Write the explicit empty document above to remove routes.

## The panel says "invalid" and the file is reported as JSON

The file cannot be read or parsed, usually after an external edit. The last good
routes stay live. Fix the file, then use **Reload**. The panel keeps the last
good document so the editor does not vanish while you repair it.

Saving a document whose *structure* is broken is refused before the disk is
touched. Entries with a local problem (unknown `inherit`, alias cycle, invalid
field, missing protocol) can still be saved: they are dropped from the compiled
routes and reported as diagnostics.

## The status is "rejected" and an error is shown

The document compiled, but the adapter refused the routes. The previous accepted
routes remain live. Common causes:

| Message or symptom | Cause |
| --- | --- |
| unsupported custom protocol | The provider's `api` is not one of the three supported protocols. |
| requires a baseURL | An independent route with no `baseURL`, and the provider id does not match a provider pi-ai ships. |
| `modelOverrides` cannot accompany an explicit `models` list | Move those fields onto the model entries. |
| `headers` must be a plain string dictionary | A header value is not a string, or the object is not plain. |
| must be a positive … | A size, limit, or timeout is zero, negative, or not an integer where one is required. |
| must declare a thinking level | A model is treated as a reasoning model but its `reasoningEfforts` offers no level beyond `off`. |
| unknown reasoning effort | A key in `reasoningEfforts` is not one of `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. |
| duplicate / conflict | Another route with the same provider name exists. Rename yours; foreign providers are never overwritten. |

Expand the panel's details to see the exact message and document path.

## "There is already a provider/model with this id"

A rename is refused when the target id already exists, because renaming onto it
would delete the other entry. Use a different id, or remove the existing entry
first.

## My save was refused with a revision conflict

The file changed since the panel loaded it — another tab, an external editor, or
a script. Choose **Reload the newer revision** to keep the external edit and
re-apply your change, or **Overwrite with my draft** to replace it. The fence is
what keeps two tabs from silently discarding each other's work.

## A request fails with "credential … is not configured"

The route's `apiKeyEnv` names a credential entry that has no value and no
environment fallback. Enter the key in the provider's API-key field and click
**Save credential**, or configure the named environment variable. If the
reference itself changed, also save the model draft. Removing a stored key can
expose an environment fallback, so "configured" can remain true after removal.

## The appended system prompt does not appear

Check, in order:

1. **The route is enabled.** Disabled models contribute no prompt.
2. **The right route ran.** Prompt matching uses the local provider/model id,
   not `upstreamId`.
3. **An alias's prompt.** An alias inherits its target's text; `systemPrompt: ""`
   deliberately clears it.
4. **A `complete` override.** A Harness `complete` system-prompt override keeps
   its normal precedence and suppresses appended sections.
5. **The save was applied.** The prompt table updates only after route
   registration succeeds.

If a plugin reroutes the request after assembly, the request is refused with
"request route changed after prompt assembly". Select the model before assembly
instead; the plugin will not send one model's instructions to another.

## Mid-conversation capabilities are not inherited

The flags come from pi-ai's own catalog, not models.dev. Check:

- `inherit` names a model pi-ai actually ships;
- the source model's protocol matches the route's protocol;
- the entry has not opted out with `inheritCompat: false`;
- the document-wide `inheritCapabilities` setting is not `false`.

A mismatch is a warning and copies nothing; it never rejects the document. The
editor shows the effective outcome in plain words.

## Compaction policy does not apply

- The model must declare a non-empty `compaction` object.
- Only a compaction backend exposing `modelPolicies` is touched; another backend
  is left alone by design.
- `retainRatio` and `retainTokens` are mutually exclusive.
- `summarizationProvider` and `summarizationModel` must be set together.
- `retainRatio` must be lower than `thresholdRatio`.
- An engine mounted after the document load is picked up on the next
  `agent/created` sweep; a newly created Agent should see the policy.

## A model is missing from the conversation picker

- The entry is `disabled`, or its provider is.
- The provider has no enabled models; it is omitted with a warning.
- The document did not compile (see invalid/rejected above).
- An entry with a broken definition was dropped as a diagnostic; fix the
  reported path.

## The same route appears twice or a built-in card disappeared

This plugin registers independent routes; it does not edit the built-in Models
cards. The one settings change it can make is the legacy migration: entries it
previously wrote into `llm-pi-ai` settings are removed on upgrade, and only when
the stored profile still matches the recorded ownership. Hand-written or
subsequently edited entries are never removed.

If a route name collides with a provider owned by another adapter, the
registration is reported as a conflict and the previous accepted routes remain.
Rename the provider id.

## "install" reports already installed / the panel does not update

- This package is installed from a local directory. Do not reinstall it to pick
  up file changes; replace its files and restart the Harness process.
- A browser refresh alone cannot reload the Host module.
- A running process cannot load a fresh JavaScript module generation for a
  replaced package; restart, then reload the page.

## Where to look

- Panel header status and expanded details (source path, route list, warnings).
- Harness logs for `model-split:` lines.
- `node tools/verify-document.mjs <models.json> <cached-catalog.json>` for a
  runnable, offline verification of a document outside the Harness.
