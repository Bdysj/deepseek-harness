# Agent Note: On-demand model discovery for provider settings

Status: implemented

English | [中文](2026-12-12-on-demand-provider-model-discovery.zh.md)

## Problem

The installed pi-ai catalog describes how to call known models, but it cannot tell which IDs a configured gateway or account advertises now. An endpoint's listing has the opposite limitation: an ID in the list does not establish that the model accepts chat, images, or a particular reasoning effort. A settings draft can also change where the request goes before the user saves it.

## Decision

The [Models page](../../../../docs/user/guide/providers.md#discover-models) loads an installed pi-ai catalog without contacting the endpoint. An explicit fetch queries the current endpoint for built-in OpenAI and Anthropic routes and for custom APIs. The result is a list of candidates, not a runtime catalog update. The user adopts candidates into the draft, and saving is the only step that changes the configured models. With no explicit model list, new IDs from a live OpenAI or Anthropic listing need an explicit selection. Existing model settings win over discovery metadata.

The Host owns the destination check for [listing credentials and deployment headers](../../../../packages/llm/llm-pi-ai/README.md). A provider ID identifies the profile but does not authorize sending its configured credentials to a different listing URL or over a different protocol. A typed key applies to the current query. Discovery does not use provider-native ambient authentication or follow redirects, and the endpoint receives no conversation data.

## Alternatives considered

**Keep the installed catalog as the only answer for built-in providers.** That preserves offline enumeration but cannot show account-specific model IDs or gateway aliases. Separate editor initialization from the explicit endpoint query instead.

**Replace the configured catalog with each remote listing.** That would treat transient failures or omissions as model removals, discard explicit choices, and admit non-chat models without review. Discovery lists candidates without changing which models existing requests use.

**Use proxy-specific catalog extensions or management APIs.** They can expose richer metadata, but introduce platform-specific endpoints or elevated credentials. Use the selected protocol's client listing and leave capabilities the listing does not establish to existing configuration.

## Consequences

Users can discover new IDs without an adapter release. A listing does not establish successful inference or which reasoning effort to send. The adapter bounds each GET and the full query separately because authentication, pagination, and retry delays all contribute to the wait. A failed or incomplete query does not return candidates. The [DeepSeek API-key route](../architecture/2026-10-22-deepseek-official-model-listing.md) retains its separate automatic catalog policy.

## Verification

The [provider editor tests](../../../../packages/client/ui-settings-models/tests/provider-form.client.spec.tsx) distinguish the automatic catalog read from the explicit fetch and exercise candidate selection. The [adapter tests](../../../../packages/llm/llm-pi-ai/tests/discovery.spec.ts) check credential destination matching, redirect refusal, retry limits, and rejection of incomplete paginated replies. The [composition tests](../../../../packages/llm/llm-pi-ai/tests/loader-composition.spec.ts) exercise discovery through the configured adapter.
