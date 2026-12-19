# DeepShit Harness

English | [中文](README.zh.md)

**DeepShit Harness** is an unofficial visual fork of DeepSeek Harness. The [fork releases](https://github.com/Bdysj/deepseek-harness/releases) are not published or endorsed by DeepSeek AI. The `@deepseek-ai` commands below refer to upstream packages.

Download the Windows x64 EXE or Apple Silicon DMG from the fork’s [versioned releases](https://github.com/Bdysj/deepseek-harness/releases). Installed desktop builds check the fork for a newer version. Choose Update in the lower-left corner to download it with a progress ring; after you restart, the new version replaces the old one and the downloaded installer is deleted.

Upstream DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## DeepShit highlights

[![DeepShit Harness 20-second promo](.github/assets/deepshit-promo.gif)](https://github.com/Bdysj/deepseek-harness/releases/download/deepshit-promo/deepshit-harness-promo-20s.mp4)

Click the preview to watch the 20-second promo with sound.

- **Startup splash:** a 5-second cartoon intro in light and dark themes, with sound.
- **Blank Session whale:** a new Session shows a floating whale; click it for an animation.
- **Thinking queue:** while the model thinks, the whale fills a four-slot queue instead of a spinner.
- **Sidebar badge:** the logo in the upper left shows the numeric version and plays an animation on click.
- **Token levels:** the turn token meter evolves through five levels; set the full-level goal and the per-turn maximum in Effects settings.
- **Context pressure tank:** the context meter fills from 0% to 100% and warns above 90%.
- **Session deletion:** right-click a Session to delete it after confirmation; Sessions in the default workspace also remove their temporary files.
- **Deletion effects:** toilet flush, black hole, or screen wash plays across the window, with an optional sound; the Session is removed once the effect covers the window.
- **In-app update:** download with progress, restart once, and the version refreshes on Windows and macOS.

## DeepShit changelog

Release versions are numeric: `<upstream version>.<UTC date>.<build>.<attempt>`.

- **0.3.0-rc.3.20261219.8.1:** after an update restart, the app deletes downloaded installers of the installed and older versions.
- **0.3.0-rc.3.20261218.7.1:** added three Session deletion effects and the Effects settings page (effect, sound, preview, token levels).
- **0.3.0-rc.3.20261218.6.1:** added in-app update download progress and automatic replacement after restart.
- **0.3.0-rc.3.20261217.x:** switched releases to numeric versions and published Windows x64 and macOS arm64 installers together.
- **0.3.0-rc.1 previews:** DeepShit brand, startup splash, thinking queue, token levels, context pressure tank, and Session deletion.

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
