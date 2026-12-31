<div align="center">

# DeepShit Harness

**Shit everything you want**

[中文](README.md) | English

[![Latest release](https://img.shields.io/github/v/release/Bdysj/deepseek-harness?filter=desktop-v*&label=release&color=4D6BFE)](https://github.com/Bdysj/deepseek-harness/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20x64%20%7C%20macOS%20Apple%20Silicon-333)

</div>

> At first glance: a serious AI agent workbench from a big tech lab.
> At second glance: a blue whale is straining hard on your screen.

**DeepShit Harness** is an unofficial joke fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The core is untouched, still the serious everything-is-a-plugin agent harness; the skin is thoroughly ruined. The installers here are published by the community and are **not published or endorsed by DeepSeek AI**.

## What’s new in 0.3.54

- Edit an earlier question to branch without losing the original chat. Keep files or preview recorded changes and restore them locally. Other edits are protected. Undo the last restore without a GitHub account.
- Computer Use shows the agent’s orange pointer. Background actions leave your pointer in place. Foreground actions can use the system mouse. The agent can locate page controls and verify results.
- Hover over a tick on the left to preview a question and click to jump. Windows Desktop responds to playback levels and pauses the animation on hover.

## 🎬 The whole thing in 32 seconds

https://github.com/user-attachments/assets/9c5bdf21-984f-4e98-9bc1-953c497e0348

## 💩 Highlights

- **Startup splash:** a 5-second cartoon intro. The whale poses as a serious brand, then drops one, and `Deepseek` gets blasted into `DeepShit`. Light and dark versions, with sound.
- **Blank Session whale:** a whale floats in every new Session; poke it for a show.
- **Thinking queue:** no spinner while the model thinks, just a four-slot queue where the fifth one enters and the first one slides out.
- **Sidebar badge:** shows the numeric version and plays an animation on click.
- **Token levels:** the turn token meter evolves through five levels; set the full-level goal and the per-turn maximum in Effects settings.
- **Context pressure tank:** context usage fills from 0% to 100% and shakes with a warning above 90%.
- **Session deletion effects:** right-click a Session to delete it with one of three full-window effects.
  - 🚽 **Toilet flush:** the Session falls into a toilet and gets flushed.
  - 🕳️ **Black hole:** a black hole swallows the Session and bursts into stars.
  - 🧽 **Screen wash:** mud covers the window and a pressure washer cleans it off.
  - Sound is optional; the Session is removed once the effect covers the window. Sessions in the default workspace also remove their temporary files.
- **In-app update:** choose Update in the lower-left corner, watch the download progress, and restart once. Installed installers are deleted automatically.

## 📦 Download

Get the latest `desktop-v*` release from the [Releases page](https://github.com/Bdysj/deepseek-harness/releases):

| System | File |
| --- | --- |
| Windows x64 | `Deepshit-Harness-win-x64.exe` |
| macOS Apple Silicon | `Deepshit-Harness-mac-arm64.dmg` |

The installers are unsigned. If macOS refuses to open the app the first time, right-click it in Applications and choose Open; if Windows SmartScreen appears, choose More info, then Run anyway.

After the first install, update from inside the app.

## 📝 Changelog

Versions are numeric, without commit IDs.

- **0.3.4:** fetching available models now fills in the reasoning levels the endpoint lists; for Claude models missing from the built-in catalog, extra-high and max are sent as selected.
- **0.3.3:** rewrote per-turn usage tier copy with plain usage guidance and a fresh-context tip at high usage instead of outage wording.
- **0.3.2:** reasoning effort now applies to models on third-party base URLs.
- **0.3.1:** fixed known issues.
- **0.3.0-rc.3.20261219.8.1:** installed installers are deleted after the update restart.
- **0.3.0-rc.3.20261218.7.1:** added three Session deletion effects and the Effects settings page (effect, sound, preview, token levels).
- **0.3.0-rc.3.20261218.6.1:** in-app update shows download progress and replaces the app after restart.
- **0.3.0-rc.3.20261217.x:** releases switched to numeric versions, with Windows and macOS installers published together.
- **0.3.0-rc.1 previews:** DeepShit brand, startup splash, thinking queue, token levels, context pressure tank, and Session deletion.

## 🐳 The serious part

The core of DeepShit Harness is upstream DeepSeek Harness (`dsh`), an open-source agent harness developed by [DeepSeek AI](https://deepseek.com), built on an everything-is-a-plugin architecture and powered by [Cordis](https://github.com/cordiverse/cordis).

- Upstream documentation: [deepseek-harness.github.io](https://deepseek-harness.github.io/deepseek-harness/)
- Run from source and develop: see the repository [README](https://github.com/Bdysj/deepseek-harness/blob/master/README.md) and the [development guide](https://github.com/Bdysj/deepseek-harness/blob/master/docs/development.md)
- Read the [safety notice](https://github.com/Bdysj/deepseek-harness/blob/master/SAFETY.md) before running the project

## License

[MIT](https://github.com/Bdysj/deepseek-harness/blob/master/LICENSE). Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](https://github.com/Bdysj/deepseek-harness/blob/master/THIRD_PARTY_NOTICES.md).
