---
kind: upgrade-guide
description: "Desktop and Web remove the account-menu feedback form and its configuration fields."
---

# Account-menu feedback settings removed

English | [中文](guide.zh.md)

## Change

The account menu used to open a configurable feedback questionnaire. The menu action and the Desktop bridge method `dshDesktop.deviceInfo()` have been removed.

## Migration

1. Remove `contactFormUrl` and `contactSource` from the `ui-settings-account` entry in any custom `cordis.yml` or `cordis.patch.yml`.
2. Remove calls to `dshDesktop.deviceInfo()` from custom Client plugins.
3. Open the sidebar account menu to confirm that Settings and the account sign-in or sign-out action are available.
