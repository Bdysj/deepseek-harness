/** Isolated SQLite writer. The function is embedded in the Host bundle as a worker entry. */
import type { Change, HistoryRequest, HistoryResult } from './history.ts'

/** Start the checkpoint worker using only Node builtins and its private worker data. */
export function historyWorker(): void {
  const { parentPort: port, workerData: config } = process.getBuiltinModule('worker_threads') as typeof import('node:worker_threads')
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
  const fs = process.getBuiltinModule('fs') as typeof import('node:fs')
  const path = process.getBuiltinModule('path') as typeof import('node:path')
  const z = process.getBuiltinModule('zlib') as typeof import('node:zlib')
  const crypto = process.getBuiltinModule('crypto') as typeof import('node:crypto')
  const hash = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex')
  const { directory, limit, budget }: { directory: string; limit: number; budget: number } = config
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path.join(directory, 'history.sqlite'))
  const SCHEMA_VERSION = 1
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  if (version > SCHEMA_VERSION) throw Error('history version')
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY, base TEXT, prefix INTEGER, suffix INTEGER, depth INTEGER, data BLOB);
    CREATE TABLE IF NOT EXISTS edits(n INTEGER PRIMARY KEY AUTOINCREMENT, ticket TEXT UNIQUE, actor TEXT, tool TEXT,
      root TEXT, file TEXT, old TEXT, fresh TEXT, mode INTEGER, identity TEXT, final TEXT);
    CREATE TABLE IF NOT EXISTS discontinuities(n INTEGER PRIMARY KEY);
    CREATE INDEX IF NOT EXISTS edit_paths ON edits(root,file,n);
    CREATE INDEX IF NOT EXISTS pending_files ON edits(root,file) WHERE fresh IS NULL;
    CREATE TABLE IF NOT EXISTS refs(session TEXT, seq INTEGER, n INTEGER, PRIMARY KEY(session,n));
    CREATE INDEX IF NOT EXISTS by_edit ON refs(n);
    CREATE TABLE IF NOT EXISTS branches(session TEXT PRIMARY KEY, family TEXT, parent TEXT, message TEXT);
    CREATE INDEX IF NOT EXISTS by_family ON branches(family);
    CREATE TABLE IF NOT EXISTS heads(family TEXT PRIMARY KEY, session TEXT);
    CREATE TABLE IF NOT EXISTS journal(family TEXT PRIMARY KEY, src TEXT, dest TEXT, changes TEXT, state TEXT);
    CREATE TABLE IF NOT EXISTS owners(root TEXT, file TEXT, family TEXT, identity TEXT, PRIMARY KEY(root,file));
    CREATE TABLE IF NOT EXISTS outputs(family TEXT, file TEXT, PRIMARY KEY(family,file));
    CREATE TABLE IF NOT EXISTS gaps(session TEXT, seq INTEGER, PRIMARY KEY(session,seq));`)
  if (version < SCHEMA_VERSION) db.exec('PRAGMA user_version=' + String(SCHEMA_VERSION))
  const get = (sql: string, ...params: (string | number)[]) => db.prepare(sql).get(...params)
  const all = (sql: string, ...params: (string | number)[]) => db.prepare(sql).all(...params)
  const run = (sql: string, ...params: (string | number | bigint | Uint8Array | null)[]) => db.prepare(sql).run(...params)
  const tx = (fn: () => void) => {
    db.exec('BEGIN IMMEDIATE')
    try { fn(); db.exec('COMMIT') } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  const bytes = () => (Number(get('PRAGMA page_count')?.page_count) - Number(get('PRAGMA freelist_count')?.freelist_count))
    * Number(get('PRAGMA page_size')?.page_size)
  const absent = '-'
  const load = (id: string, depth = 0): Buffer => {
    if (id === absent) return Buffer.alloc(0)
    const row = get('SELECT * FROM blobs WHERE id=?', id)
    if (!row || depth > 20 || !(row.data instanceof Uint8Array)) throw Error('missing version')
    let data: Buffer = z.inflateRawSync(row.data, { maxOutputLength: limit })
    if (row.base) {
      const base = load(String(row.base), depth + 1)
      data = Buffer.concat([base.subarray(0, Number(row.prefix)), data, base.subarray(base.length - Number(row.suffix))])
    }
    if (data.length > limit || hash(data) !== id) throw Error('invalid version')
    return data
  }
  const save = (data: Buffer | null, basis?: string) => {
    if (!data) return absent
    const id = hash(data)
    if (get('SELECT 1 FROM blobs WHERE id=?', id)) return id
    let prefix = 0
    let suffix = 0
    let depth = 0
    const level = basis && get('SELECT depth FROM blobs WHERE id=?', basis)?.depth
    if (basis && typeof level === 'number' && level < 20) {
      const base = load(basis)
      const len = Math.min(base.length, data.length)
      while (prefix < len && base[prefix] === data[prefix]) ++prefix
      while (suffix < len - prefix && base[base.length - 1 - suffix] === data[data.length - 1 - suffix]) ++suffix
      if (prefix + suffix >= data.length * 0.4 && data.length > 0) depth = level + 1
      else prefix = suffix = 0
    }
    const compressed = z.deflateRawSync(data.subarray(prefix, data.length - suffix), { level: 1 })
    if (bytes() + compressed.length > budget) throw Error('quota')
    run('INSERT INTO blobs VALUES(?,?,?,?,?,?)', id, depth && basis ? basis : null, prefix, suffix, depth, compressed)
    return id
  }
  function inspect(root: string, file: string) {
    const name = path.resolve(root, file)
    const relative = path.relative(root, name)
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(':')
      || /(^|[\\/])(\.git|node_modules|\.env(?:\..*)?|\.ssh|\.dsh)([\\/]|$)/iu.test(relative)
      || name.startsWith(directory) || fs.realpathSync.native(root) !== path.resolve(root)) throw Error('outside')
    let parent = path.dirname(name)
    while (parent !== path.resolve(root)) {
      const entry = fs.lstatSync(parent)
      if (entry.isSymbolicLink() || !entry.isDirectory()) throw Error('unsafe directory')
      parent = path.dirname(parent)
    }
    const stat = fs.lstatSync(name, { bigint: true, throwIfNoEntry: false })
    if (!stat) return { name, relative, data: null, id: absent, identity: absent, mode: 0 }
    if (!stat.isFile() || stat.nlink !== 1n || stat.size > limit || fs.realpathSync.native(name) !== name) throw Error('unsupported')
    const fd = fs.openSync(name, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
    try {
      const key = (s: typeof stat) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
      if (key(fs.fstatSync(fd, { bigint: true })) !== key(stat)) throw Error('changed')
      const data = fs.readFileSync(fd)
      if (key(fs.fstatSync(fd, { bigint: true })) !== key(stat) || data.length > limit || data.includes(0)) throw Error('changed')
      return { name, relative, data, id: hash(data), identity: key(stat), mode: Number(stat.mode & 0o777n) }
    } finally { fs.closeSync(fd) }
  }
  type Step = Change & { mode: number; expected: string }
  const familyFor = (session: string) => String(get('SELECT family FROM branches WHERE session=?', session)?.family ?? session)
  function remember(root: string, family: string, file: string, identity: string) {
    run('INSERT OR REPLACE INTO owners VALUES(?,?,?,?)', root, file, family, identity)
  }
  // Never publish over an existing name. Move aside and verify the actual occupant first.
  function replace(root: string, change: Step, family: string) {
    const current = inspect(root, change.file)
    if (current.identity !== change.expected || current.id !== change.from) throw Error('changed')
    const target = current.name
    const dir = fs.mkdtempSync(path.join(path.dirname(target), '.dsh-restore-'))
    const saved = path.join(dir, 'original')
    const stage = path.join(dir, 'replacement')
    try {
      if (change.to !== absent) {
        const fd = fs.openSync(stage, 'wx', change.mode || 0o600)
        try {
          fs.writeFileSync(fd, load(change.to))
          fs.fsyncSync(fd)
        } finally { fs.closeSync(fd) }
      }
      if (inspect(root, change.file).identity !== current.identity) throw Error('changed')
      if (current.data) {
        fs.renameSync(target, saved)
        const moved = inspect(root, saved)
        if (moved.id !== current.id || moved.identity.split(':').slice(0, 2).join(':') !== current.identity.split(':').slice(0, 2).join(':')) {
          throw Error('changed')
        }
      }
      if (change.to !== absent) {
        fs.linkSync(stage, target)
        fs.unlinkSync(stage)
      }
      const result = inspect(root, change.file)
      if (result.id !== change.to) throw Error('verify')
      remember(root, family, current.relative, result.identity)
      if (current.data) {
        if (inspect(root, saved).id !== current.id) throw Error('original changed during restore')
        fs.unlinkSync(saved)
      }
    } catch (error) {
      if (fs.existsSync(saved) && !fs.existsSync(target)) fs.linkSync(saved, target)
      throw error
    } finally {
      if (fs.existsSync(stage)) fs.unlinkSync(stage)
      if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir)
    }
  }
  function collect() {
    db.exec(`DELETE FROM edits WHERE NOT EXISTS(SELECT 1 FROM refs WHERE refs.n=edits.n);
      DELETE FROM discontinuities WHERE n NOT IN (SELECT n FROM edits);
      DELETE FROM journal WHERE state<>'pending' AND family NOT IN (SELECT family FROM branches);
      DELETE FROM outputs WHERE family NOT IN (SELECT family FROM branches);
      DELETE FROM owners WHERE family NOT IN (SELECT family FROM branches);
      DELETE FROM heads WHERE family NOT IN (SELECT family FROM branches);
      WITH RECURSIVE used(id) AS (SELECT old FROM edits UNION SELECT fresh FROM edits
        UNION SELECT json_extract(value,'$.from') FROM journal,json_each(journal.changes)
        UNION SELECT json_extract(value,'$.to') FROM journal,json_each(journal.changes)
        UNION SELECT base FROM blobs JOIN used ON blobs.id=used.id WHERE base IS NOT NULL)
      DELETE FROM blobs WHERE id NOT IN (SELECT id FROM used WHERE id IS NOT NULL);`)
  }
  function handle(q: HistoryRequest): HistoryResult {
    const { session, root, seq } = q
    const family = familyFor(session)
    const active = String(get('SELECT session FROM heads WHERE family=?', family)?.session ?? session)
    const reply: HistoryResult = {
      files: [], partial: false, revision: '', active, branches: [], undo: false, bytes: 0, interrupted: false,
    }
    if (q.op === 'close') { db.close(); return reply }
    if (q.op === 'delete') {
      tx(() => {
        run('DELETE FROM refs WHERE session=?', session)
        run('DELETE FROM gaps WHERE session=?', session)
        run('DELETE FROM branches WHERE session=?', session)
        run("DELETE FROM journal WHERE (src=? OR dest=?) AND state<>'pending'", session, session)
        run('DELETE FROM heads WHERE session=?', session)
        if (session === active) {
          run('INSERT OR IGNORE INTO gaps SELECT session,? FROM branches WHERE family=?', Number.MAX_SAFE_INTEGER, family)
        }
        collect()
      })
      return reply
    }
    const gap = () => { run('INSERT OR IGNORE INTO gaps VALUES(?,?)', session, seq) }
    if (q.op === 'protect') {
      tx(() => {
        for (const file of q.deliveries ?? []) run('INSERT OR IGNORE INTO outputs VALUES(?,?)', family, path.resolve(root, file))
      })
      return reply
    }
    if (q.op === 'gap') { gap(); return reply }
    if (q.op === 'begin' || q.op === 'finish') {
      try {
        const { ticket, actor, call } = q
        if (!ticket || !actor || !call || !q.file) throw Error('missing write identity')
        const file = inspect(root, q.file)
        tx(() => {
          if (q.op === 'begin') {
            if (q.version && q.version !== file.identity) throw Error('precondition')
            run('INSERT OR IGNORE INTO branches VALUES(?,?,NULL,NULL)', session, family)
            const n = run('INSERT INTO edits(ticket,actor,tool,root,file,old,mode,identity) VALUES(?,?,?,?,?,?,?,?)',
              ticket, actor, call, root, file.relative, save(file.data), file.mode, file.identity).lastInsertRowid
            const prior = get('SELECT family,identity FROM owners WHERE root=? AND file=?', root, file.relative)
            if ((!prior || prior.family !== family || prior.identity !== file.identity)
              && get('SELECT 1 FROM edits e JOIN refs r ON e.n=r.n WHERE e.root=? AND e.file=? AND r.session=? LIMIT 1',
                root, file.relative, session)) {
              run('INSERT INTO discontinuities VALUES(?)', n)
            }
            run('INSERT INTO refs VALUES(?,?,?)', session, seq, n)
            if (session !== active) gap()
            run("DELETE FROM journal WHERE family=? AND state<>'pending'", family)
            return
          }
          const change = get('SELECT * FROM edits WHERE ticket=?', ticket)
          if (!change || file.identity !== q.version || change.file !== file.relative || change.root !== root) throw Error('unverified')
          const fresh = save(file.data, String(change.old))
          run('UPDATE edits SET fresh=?, final=?, mode=? WHERE ticket=?', fresh, file.identity, change.mode || file.mode, ticket)
          remember(root, family, file.relative, file.identity)
        })
      } catch {
        // Missing evidence protects the path even if a later write succeeds.
        gap()
        reply.partial = true
      }
      return reply
    }
    const log = get('SELECT * FROM journal WHERE family=?', family)
    reply.branches = all('SELECT session FROM branches WHERE family=? ORDER BY rowid', family).map(r => String(r.session))
    reply.bytes = bytes()
    reply.undo = !!log && log.state !== 'undone' && (log.dest === active || log.state === 'pending')
    reply.interrupted = !!log && log.state === 'pending'
    if (q.op === 'list') return reply
    const undo = q.mode === 'undo'
    const switchBranch = q.mode === 'switch'
    if (reply.interrupted && !undo) throw Error('interrupted')
    if (undo && (!log || !reply.undo)) throw Error('no undo')
    const changes = new Map<string, Step>()
    const compare = (step: Step, recovering: boolean) => {
      try {
        const file = inspect(root, step.file)
        if (recovering && file.id === step.to) return
        const owner = get('SELECT * FROM owners WHERE root=? AND file=?', root, step.file)
        if (file.id !== step.from || owner?.family !== family || owner.identity !== file.identity) step.conflict = true
        step.expected = file.identity
        if (step.from !== absent && step.to !== absent && file.mode !== step.mode) step.conflict = true
      } catch {
        // Disappearing directories, unsafe links and unreadable files stay untouched.
        step.conflict = true
      }
      changes.set(step.file, step)
    }
    if (undo && log) {
      const saved: Step[] = JSON.parse(String(log.changes))
      for (const step of saved.reverse()) compare({ ...step, from: step.to, to: step.from }, reply.interrupted)
    } else {
      const end = switchBranch ? Number.MAX_SAFE_INTEGER : seq
      const left = all('SELECT n FROM refs WHERE session=? ORDER BY n', active)
      const right = all('SELECT n FROM refs WHERE session=? AND seq<? ORDER BY n', session, end)
      let shared = 0
      while (shared < left.length && left[shared]?.n === right[shared]?.n) ++shared
      const interrupted = new Set<string>()
      const add = (n: number, forward: boolean) => {
        const e = get('SELECT edits.*,d.n AS interrupted FROM edits LEFT JOIN discontinuities d USING(n) WHERE edits.n=?', n)
        if (!e) throw Error('missing edit')
        if (e.root !== root || !e.fresh) { reply.partial = true; return }
        const file = String(e.file)
        const from = String(forward ? e.old : e.fresh)
        const to = String(forward ? e.fresh : e.old)
        const prev = changes.get(file)
        const conflict = !!prev && (prev.conflict || prev.to !== from || interrupted.has(file) || (forward && !!e.interrupted))
        if (!forward && e.interrupted) interrupted.add(file)
        changes.set(file, { file, from: prev?.from ?? from, to, conflict, mode: Number(e.mode), expected: '' })
      }
      for (const row of left.slice(shared).reverse()) add(Number(row.n), false)
      for (const row of right.slice(shared)) add(Number(row.n), true)
      for (const [key, step] of changes) {
        if (get('SELECT 1 FROM edits WHERE root=? AND file=? AND fresh IS NULL LIMIT 1', root, key)) step.conflict = true
        const delivered = step.to === absent && (q.deliveries?.some(item => path.resolve(root, item) === path.resolve(root, key))
          || get('SELECT 1 FROM outputs WHERE family=? AND file=?', family, path.resolve(root, key)))
        if (delivered || (step.from === step.to && !step.conflict)) changes.delete(key)
        else compare(step, false)
      }
      if (get('SELECT 1 FROM gaps WHERE (session=? AND seq>=?) OR (session=? AND ?<>?) LIMIT 1',
        session, seq, active, active, session)) reply.partial = true
    }
    const steps = [...changes.values()]
    reply.files = steps.map(({ file, from, to, conflict }) => ({ file, from, to, conflict }))
    reply.revision = hash(JSON.stringify([active, session, root, seq, q.cursor, steps, reply.partial, log?.state]))
    if (q.op === 'detail') {
      const index = q.index
      if (index === undefined) throw Error('missing index')
      const step = steps[index]
      const result = reply.files[index]
      if (step && result && q.revision === reply.revision) {
        const old = load(step.from).toString().split('\n')
        const next = load(step.to).toString().split('\n')
        let start = 0
        while (start < old.length && old[start] === next[start]) ++start
        while (old.length > start && next.length > start && old.at(-1) === next.at(-1)) { old.pop(); next.pop() }
        const show = (lines: string[], prefix: string) => lines.slice(start, start + 100).map(line => prefix + line).join('\n').slice(0, 8000)
        step.diff = '@@ ' + String(start + 1) + ' @@\n' + show(old, '- ') + '\n' + show(next, '+ ')
        result.diff = step.diff
      }
      return reply
    }
    if (q.op !== 'apply') return reply
    if (q.revision !== reply.revision) throw Error('stale plan')
    const keep = q.mode === 'keep'
    if (!keep && steps.some(s => s.conflict)) throw Error('conflict')
    const dest = undo ? String(log?.src) : q.child ?? session
    if (!keep) {
      // Verify every referenced version before touching the first file.
      for (const step of steps) {
        load(step.to)
        load(step.from)
      }
    }
    if (!keep && !undo && steps.length) {
      run('INSERT OR REPLACE INTO journal VALUES(?,?,?,?,?)', family, active, dest, JSON.stringify(steps), 'pending')
    }
    if (!keep) {
      for (const step of steps) replace(root, step, family)
    }
    tx(() => {
      if (q.child) {
        run('INSERT OR IGNORE INTO branches VALUES(?,?,NULL,NULL)', session, family)
        run('INSERT INTO branches VALUES(?,?,?,?)', q.child, family, session, q.message ?? '')
        const source = keep ? active : session
        const cut = keep ? Number.MAX_SAFE_INTEGER : seq
        // Retained changes are the starting files on this branch, not edits made by its next message.
        run('INSERT INTO refs SELECT ?,min(seq,?),n FROM refs WHERE session=? AND seq<?', q.child, seq - 1, source, cut)
        run('INSERT INTO gaps SELECT ?,seq FROM gaps WHERE session=? AND seq<?', q.child, source, cut)
        if (keep && (steps.length || reply.partial)) run('INSERT OR IGNORE INTO gaps VALUES(?,?)', q.child, seq)
      }
      if (undo || (!keep && steps.length)) run('UPDATE journal SET state=? WHERE family=?', undo ? 'undone' : 'done', family)
      run('INSERT OR REPLACE INTO heads VALUES(?,?)', family, dest)
    })
    reply.active = dest
    return reply
  }
  if (!port) throw Error('missing worker port')
  port.on('message', ({ id, request }: { id: number; request: HistoryRequest }) => {
    try { port.postMessage({ id, value: handle(request) }) }
    catch (error) { port.postMessage({ id, error: error instanceof Error ? error.message : 'history error' }) }
  })
}
