---
kind: upgrade-guide
description: "Model discovery no longer follows redirects; providers with a redirecting model listing need the final base URL."
---

# Use the final base URL for model discovery

English | [中文](guide.zh.md)

## Change

In v0.3.0-rc.1, **Fetch available models** followed redirects when it queried a custom provider. It now rejects redirects. Discovery reuses credentials and deployment headers from a saved route only when the draft targets the same model-listing URL with the same API protocol. Existing settings are not changed by the upgrade.

## Migration

1. If fetching models reports a redirect, open the provider in **Settings → Models**. Set **Base URL** to the API base address that serves the model listing directly, not the full listing URL.
2. If the new listing endpoint requires a key, enter its key in **API key** before fetching again. Discovery does not reuse credentials from the previous destination.
3. Select **Fetch available models** and confirm that the available models appear. Review the draft and save the provider to keep the new address.
