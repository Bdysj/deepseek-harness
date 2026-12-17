---
description: "Private per-Session directory for intermediate files, deleted with its Session, for users and maintainers composing Session deletion."
kind: "package-reference"
---

# @deepseek-ai/dsh-session-scratch

English | [中文](README.zh.md)

## Summary

`dsh-session-scratch` gives each Session one private directory for files that are only a means to its result, such as helper scripts, working images, converted copies, and logs. The model is told to put such files there and to write only results to the user's folder. The directory is outside every project, so deleting a Session deletes it without reading or judging the user's own files. The `dsh-web-app` bundle mounts it.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin in a composition with `@deepseek-ai/dsh-fs`, `@deepseek-ai/dsh-sandbox-policy`, `@deepseek-ai/dsh-system-prompt`, and `@deepseek-ai/dsh-working-directory` providers. Directories are removed only when `@deepseek-ai/dsh-workspace` is mounted too, because its registry runs Session deletion.

```yaml
- name: '@deepseek-ai/dsh-session-scratch'
```

`root` selects the directory that holds one subdirectory per Session; when it is omitted, `cache/session-scratch` under the Harness home is used. A leading `~` is expanded.

`ctx.sessionScratch.directoryOf(sessionId)` returns the directory of a Session whether or not it exists. `ctx.sessionScratch.measure(sessionIds, signal)` counts the files in the directories of some Sessions and their total size without following symlinks; the deletion dialog shows that count.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design of the plugin; the observable behavior is covered in [Use this package](#use-this-package).

### Design concept

The directory name is derived from a hash of the Session id, so deletion finds it without a record, also after a restart. The plugin creates the directory when the Session's Agent is created and again before each prompt assembly, because a command may have removed it and the sandbox refuses a missing one. It registers the directory with `ctx.sandboxPolicy.registerWritableRoot`, which makes it writable under `workspace-write`, and releases the registration when the Agent is disposed. When the directory cannot be created, the Session runs without one, the model is not told about it, and one warning is logged.

On `workspace/session-deleting` the plugin removes the directory of every deleted Session. A directory that cannot be removed is reported through `retain` and shown to the user; the deletion itself continues.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: the `ctx.sessionScratch` service, the context entry, and the removal listener |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough.

- [`dsh-workspace`](../../workspace/workspace/README.md) — Session deletion and the events its resource owners handle.
- [`dsh-sandbox-policy`](../../sandbox/sandbox-policy/README.md) — writable roots registered per Session.
- [Session deletion decision](../../../.agents/notes/implemented/architecture/2026-12-16-session-deletion.md) — why files in the user's folder are never deleted.
- [Session package map](../README.md) — adjacent persistence and projection packages.

-----

<a id="model-experience"></a>
## Model Experience

### Scratch directory context

#### What the model sees

One optional runtime-context entry for every Agent whose Session has a scratch directory. `<path>` is JSON-quoted and never interpolated. The entry is absent while the Session works on an execution host or its file tools run on another machine, where the directory does not exist.

##### Runtime-context text

```markdown
Scratch directory of this Session: "<path>". Put files that are only a means to the result there, such as helper scripts, images you work from, converted copies, and logs. Write to the user's folder only files that belong to the result, including anything the user asks to keep. Deleting the Session deletes the scratch directory, so copy what the user needs out of it before you finish.
```

#### Token effect

About 90 tokens in each runtime-context snapshot. The text does not change while the Session stays on one host, so it adds nothing to later requests by itself.

#### KV Cache effect

The text stays out of the system prompt, so the cached prefix is the same in every Session; a changed value appends one runtime-context snapshot after retained history.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Guidance, not enforcement** — a model can still write an intermediate file to the user's folder. Such a file is not recorded and deleting the Session leaves it in place.
- **Only Session deletion removes a directory** — an archived Session keeps its directory, and no age or size limit applies.
- **Sessions on an execution host have none** — commands on that host receive no scratch directory.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
