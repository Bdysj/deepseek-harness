/** Local, per-file checkpoint protocol. Absence differs from missing evidence. */
export interface Change {
  file: string
  from: string
  to: string
  conflict: boolean
  diff?: string
}

/** A preview is bound to exact file hashes and the current branch head. */
export interface HistoryResult {
  files: Change[]
  partial: boolean
  revision: string
  active: string
  branches: string[]
  undo: boolean
  bytes: number
  interrupted: boolean
}

/** Host-owned coordinates. The browser never supplies paths or content to restore. */
export interface HistoryRequest {
  op: 'begin' | 'finish' | 'protect' | 'gap' | 'delete' | 'preview' | 'apply' | 'undo' | 'close' | 'detail' | 'list'
  session: string
  root: string
  seq: number
  cursor?: number
  actor?: string
  call?: string
  file?: string
  version?: string
  ticket?: string
  revision?: string
  child?: string
  mode?: 'keep' | 'restore' | 'switch' | 'undo'
  message?: string
  index?: number
  deliveries?: string[]
}

/** Serialized checkpoint access for local workspace edits. */
export interface History {
  run(request: HistoryRequest): Promise<HistoryResult>
  busy(root: string): boolean
  lock(root: string): () => void
  protect(id: string, deliveries: string[]): void
  remove(id: string): Promise<void>
}
