# Agent Note: Deleting a Session removes only what it alone owns

Status: implemented

English | [中文](2026-12-16-session-deletion.zh.md)

## Problem

A Session could be archived but never deleted, so its log, worktrees, and intermediate files stayed on disk. Users asked for a delete command that also removes the files an Agent made along the way. A Session's working directory is usually the user's own project, and a project the Agent built there, a change the user asked for, and a throwaway script look the same on disk. Deleting by guess could destroy the user's work.

## Decision

- Each Session of the Web application gets a private scratch directory outside every project (`dsh-session-scratch`). The model is told to keep intermediate files there. Deletion removes that directory and never removes a file from the user's folder, including the default Workspace's folder.
- `WorkspaceRegistry.deleteSession` deletes a Session with its subagent and side-conversation descendants. Forks keep their own copy of the history and stay.
- Packages that own a resource of the Session remove it on `workspace/session-deleting`. A resource that may hold unsaved work is kept and its path is shown to the user. A worktree with uncommitted changes is always kept; the interface offers no way to force its removal.
- The registry durably marks a deletion before it stops anything, and the root log is removed last. An interruption before cleanup withdraws the deletion; a later one finishes at the next startup.
- A storage provider states whether it can delete through `supportsDelete`. JSONL can; SQLite cannot, because forks share its storage, and the dialog says so.

## Alternatives considered

**Record every file a Session created in the user's folder and delete it with the Session.** The record cannot tell a result from an intermediate file, and commands create files that no file tool sees. A list the user confirms file by file may follow if intermediate files still collect in project folders.

**Compare the folder with Git and delete untracked files.** Untracked files include the user's own, new results that were not committed, and everything in a folder without Git.

**Let the model classify its files at deletion time.** A wrong answer deletes work that cannot be restored, and the request needs a working provider at the moment the user wants to delete.

**Hide the Session and delete nothing.** Archiving already does this.

## Consequences

Deletion cannot be undone. Files that a model wrote to the project folder despite the guidance stay there. Files that Sessions wrote before this change are not collected. Attachments are shared between Sessions and stay; spilled tool output keeps its own age limit. A Session that a messaging channel or another process holds open is refused until it is released.

## Testing

`delete-session.spec.ts` covers admission, refusal, withdrawal, resumption after an interruption, and descendant order. The JSONL spec deletes every stored generation and repeats an interrupted deletion. Specs of the scratch, worktree, projection-cache, subagent, side-conversation, and Session-controller packages cover each owner's release or cleanup. Client specs cover the menu action, every dialog state, and the notices.
