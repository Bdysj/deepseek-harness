---
kind: upgrade-guide
description: "桌面和 Web 应用移除账号菜单的意见反馈问卷及其配置字段。"
---

# 移除账号菜单的意见反馈设置

[English](guide.md) | 中文

## 变更

账号菜单此前可打开可配置的意见反馈问卷。菜单操作和桌面桥接方法 `dshDesktop.deviceInfo()` 已移除。

## 迁移

1. 从自定义 `cordis.yml` 或 `cordis.patch.yml` 的 `ui-settings-account` 项中移除 `contactFormUrl` 和 `contactSource`。
2. 从自定义 Client 插件中移除对 `dshDesktop.deviceInfo()` 的调用。
3. 打开侧栏账号菜单，确认设置以及登录或退出登录操作可用。
