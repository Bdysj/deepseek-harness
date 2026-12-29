---
description: "Host Remote owner for settings and credential configuration surfaces, including redacted reads, writes, credential references, and native document opening."
kind: "package-reference"
---
# Settings Controller

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-api-settings-controller` exposes generated `ctx.remote.settings`, `ctx.remote.credentials`, and `ctx.remote.models` namespaces for browser configuration surfaces. It returns redacted settings and credential metadata, supports settings and credential writes without returning secret values, and opens provider-owned settings or Agent preset locations on the Host desktop. The model controller requires the LLM registry and Agent default-model service.

## Table of Contents

- [Use this package](#use-this-package)
- [Configuration](#configuration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The owner-only promptPrediction namespace keeps settings, counts and optional workspace learning in `storages/prompt-prediction/preferences.sqlite` under the active user directory. Removing a chat removes its contributions. Existing local-only profiles stay off until a model is explicitly enabled.

Mount this package as a Loader entry in a profile that serves browser configuration. The entry registers the settings and credentials namespaces independently of their providers so a missing provider produces a named configuration error at invocation. Its generated descriptors enter the strict Typert registry, while the settings and credential Definitions remain plain Cordis Services with no wire obligations of their own.

`describe(refs)` answers one map keyed by the requested names, so a settings page describing every reference its rows carry settles those rows together. It accepts at most 64 names per call, reports an invalid name or empty write value as `bad-request`, and copies each answer field by field — a provider returning more than `CredentialInfo` declares cannot widen what crosses. The view may include a provider-generated `masked` preview, never the full stored value. Valid `set(ref, value)` and `unset(ref)` calls report a provider refusal as `credential-rejected`, carrying the provider's message with only the reference in its details. Full secret values cross in this direction only: no method here returns one.

`models.catalog()` lists routable providers and models, the deployment default, reasoning options, and per-provider failures. `models.initializeDefaultModel()` saves the first available account model after login when no other provider has a configured API key, and retains a saved default that names a listed account model together with its reasoning effort; credential checks use configured references independently of model availability. A provider with no available models rejects initialization with `models/provider-models-unavailable`; missing settings or credential services reject it with `models/provider-credentials-unavailable`.

`settings.describe()` returns deployment facts and every namespace under `redactSecrets: true`. `settings.update`, `settings.replace`, and `settings.mutate` expose the settings service's three write operations and return the namespace's new redacted view; stale writes use `settings-conflict` and other provider refusals use `settings-rejected`.

`settings.openSettingsDocument()` prepares the provider-owned document and opens it with the native text editor; it accepts no browser-supplied filesystem target.

-----

<a id="configuration"></a>
## Configuration

| Field | Default | Meaning |
|---|---|---|

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-api-settings-controller) is the exhaustive source for accepted fields and their JSDoc.

-----

<a id="model-experience"></a>
## Model Experience

### Input prediction

#### What the model sees

New profiles follow the current chat model by default. A saved model takes precedence. Missing routes or unsupported reasoning levels skip prediction. The chosen model gets a system instruction and one message with short, redacted excerpts of the latest user request and final answer. When reviewing history it can also receive a passage from the visible turn. Optional local style statistics contain no stored phrases. The tool-free call is logged as `session/prompt-prediction-request` before dispatch.

#### Token effect

One prediction can follow a completed reply or deliberate review of a chat idle for ten minutes. Input defaults to 2,000 tokens and output to 300. The host uses UTF-8 bytes as a conservative token bound, reserves framing space, and fits selected completed exchanges from the current chat to available model capacity. Recent messages, constraints and the reviewed turn take priority. Requests time out after 8 to 30 seconds without automatic retry. Live completion and review share one attempt per user turn. The host keeps a pending suggestion in memory until accepted, dismissed or superseded. After restart the logged request prevents another paid review. The profile stores text-free diagnostics and acceptance counts by budget.

#### KV Cache effect

The auxiliary request leaves the conversation cache unchanged. The conversation sees a suggestion only when the user sends the draft.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The batch bound is fixed at 64 references and is not a deployment-configurable field.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
