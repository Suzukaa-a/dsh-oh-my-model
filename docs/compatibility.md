# Compatibility and updates

## Requirements

| Requirement | Value |
| --- | --- |
| Node.js | `>=22.13` |
| DSH | `>=0.1.5-rc.3 <0.3.0` |
| Package | `dsh-oh-my-model` |

Peer dependencies:

- `@deepseek-ai/cordis` `^4.0.2`
- `@deepseek-ai/dsh-atomic-write`, `dsh-llm`, `dsh-launch-environment`,
  `dsh-home-paths`, `dsh-credentials`, `dsh-llm-pi-ai`
  `>=0.1.5-rc.3 <0.3.0`
- `@earendil-works/pi-ai` `^0.85.1 || ^0.87.1 || ^1.0.0` (optional)
- `chokidar` `^4.0.0 || ^5.0.0` (optional)

Installing a bundle whose declared peers fall outside the running DSH version is
rejected by the plugin manager before it downloads anything. Do not bypass the
gate by hand-editing the profile.

## Tested combinations

| DSH | pi-ai |
| --- | --- |
| `0.1.7-rc.2` | `0.85.1` |
| `0.2.0-rc.2` | `0.87.1` |
| `0.2.1-rc.1` / `0.2.1-rc.2` | not separately recorded |
| `0.2.2-rc.1` | `1.3.0` |

Per-model prompt sections locate the step's route differently across these
versions: `AssembleContext.modelSelection` on 0.2.2+, the presentation's
`provider`/`model` assembly variables on 0.2.1, then the Agent's live options
before a selection exists. One build serves both.

The plugin does not patch private adapter methods or the process-global pi-ai
prototype. DSH's native provider registry, model metadata, reasoning preflight,
and retry-policy resolver remain authoritative.

## Coexistence with the built-in Models editor

The native Models editor stores profiles in Cordis settings. It does not replace
this plugin's independent JSON document, models.dev inheritance, local aliases,
upstream ids, model cost overrides, per-model prompts, or sampling parameters,
so those features remain here.

Provider `modelOverrides` cannot accompany this plugin's explicit model list;
place those fields on the model entries instead.

## Updating an installed copy

For npm installs, select the desired `dsh-oh-my-model` version in **Plugins**,
then restart DSH. For a local directory installed through a `link:` dependency:

1. Keep the existing link; replace the files in the linked directory.
2. Restart the Harness process. A browser refresh alone cannot reload the Host
   module.
3. Reopen **Settings → Models** and reload the page. The Client artifact is
   loaded after the Host restart.

Do not reinstall the same directory just to refresh it: the plugin manager
reports that it is already installed, and removing a bundle that is currently
serving routes can interrupt active conversations. A package replacement loads a
fresh JavaScript module generation only on a process restart.

If the bundle was not previously selected, install it through the sidebar
**Plugins** page. A first install adds the dependency and enables the bundle
patch; it also needs a restart before its Client appears.

## Name and legacy compatibility

The project is **Oh My Model**; the package is `dsh-oh-my-model`. The
following keep working unchanged and should not be moved:

- an existing `models.json`;
- credential references;
- `model-split-catalog.json` and `model-split-managed.json`;
- the old `/model-split/` HTTP routes, which remain registered as compatibility
  aliases for already-open clients;
- the bundle row id `dsh-oh-my-model`.

Internal log lines and error prefixes may still say `model-split`; that is the
legacy module name, not a second installation.

## Verification

```sh
npm test     # compiler, catalog integration, document store, and the client bundle
npm run check
node tools/verify-document.mjs /path/to/models.json /path/to/model-split-catalog.json
```

The suite runs in a plain Node process and never needs the network. The test
that walks the real dataset is skipped when there is no copy at
`/tmp/oc-catalog.json`; set `MODEL_SPLIT_TEST_DATASET` to another path to
exercise it.
