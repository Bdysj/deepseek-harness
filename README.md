# DeepShit Harness

English | [中文](README.zh.md)

**DeepShit Harness** is an unofficial visual fork of DeepSeek Harness. The [fork releases](https://github.com/Bdysj/deepseek-harness/releases) are not published or endorsed by DeepSeek AI. The `@deepseek-ai` commands below refer to upstream packages.

**[Desktop 0.3.56](https://github.com/Bdysj/deepseek-harness/releases/tag/desktop-v0.3.56)** · [Windows x64](https://github.com/Bdysj/deepseek-harness/releases/download/desktop-v0.3.56/Deepshit-Harness-win-x64.exe) · [macOS Apple Silicon](https://github.com/Bdysj/deepseek-harness/releases/download/desktop-v0.3.56/Deepshit-Harness-mac-arm64.dmg)

- Computer Use keeps working in minimized windows on Windows and macOS. It restores a window only when needed and minimizes it again when the turn ends.
- New actions capture the display, zoom, use application menus, focus, drag, run steps in a batch and exchange clipboard text. Display captures show only permitted applications. Clipboard access asks once per session.
- On Windows the built-in helper opens files, folders and addresses, finds files and exchanges clipboard text without starting PowerShell for each request.

- Team mode shows Timeline immediately. By default, single-agent work shows a progress strip at three tasks and opens the panel at six on wide windows. Open a chat from Mission Control to inspect tasks and subagents.
- In Settings → General → Data management, import DeepSeek, Codex, Claude, ChatGPT, compatible Kiro exports and role-labelled Markdown or text. Generic imports keep dialogue without attachments, tool executions or rollback checkpoints.
- The composer microphone supports local Mandarin, Cantonese and English dictation. Download the model on first use and review the transcript in the draft before sending.
- The optional Powered by DeepShit badge is off by default. Read aloud and reasoning translation were removed. See the [upgrade guide](docs/upgrade-guide/v0.3.54/built-in-timeline/guide.md) for custom profiles.

- Edit an earlier question to branch without losing the original chat. Keep files or preview recorded changes and restore them locally. Other edits are protected. Undo the last restore without a GitHub account.
- Computer Use shows the agent’s orange pointer. Background actions leave your pointer in place. Foreground actions can use the system mouse. The agent can locate page controls and verify results.
- The left rail tracks user prompts. Hover to preview a question and click to highlight it for half a second. Windows Desktop responds to playback levels and pauses the animation on hover.

- Open Mission control from More in the sidebar to see chats that need you, active chats and recent results. When two chats stay active for five seconds, the sidebar shows the entry automatically. Change the threshold or visibility in General settings.
- Expand a chat to inspect its agents, models and shared tasks. Select a task to open its chat. The board uses existing session data without extra model calls.
- Context summaries reuse the last successful reply’s reasoning effort when the same model and provider still support it. This helps providers reuse cached input. Cache hits depend on the provider.
- On OpenAI Responses routes with an explicit API key, sibling agents that inherited the same session can share identical concurrent summary requests. Each agent keeps its own history and can cancel independently.
- Windows Computer Use can interact with supported desktop apps. Foreground actions may take control of your mouse and keyboard.

Download the Windows x64 EXE or Apple Silicon DMG from the fork’s [versioned releases](https://github.com/Bdysj/deepseek-harness/releases). Installed desktop builds check the fork for a newer version. Choose Update in the lower-left corner to download it with a progress ring; after you restart, the new version replaces the old one and the downloaded installer is deleted.

Upstream DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

Install `Node.js`, then run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run from a repository checkout:

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
