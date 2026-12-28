/** Per-user reply preferences, independent of installation files. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { PredictionConfig, PredictionEdit, PredictionSnapshot } from './types.ts'

const route = z.object({
  provider: z.string().min(1).max(256), model: z.string().min(1).max(256),
  reasoningEffort: z.string().min(1).max(80).optional(),
})
const config = z.object({
  enabled: z.boolean(), mode: z.enum(['local', 'hybrid', 'model']), route: route.optional(),
  global: z.boolean(), workspace: z.boolean(), days: z.union([z.literal(30), z.literal(90), z.literal(180), z.literal(365)]),
})
const initial: PredictionConfig = { enabled: false, mode: 'hybrid', global: false, workspace: false, days: 90 }
const intent = z.enum(['start', 'continue', 'test', 'explain', 'review'])
type Intent = z.infer<typeof intent>
const sensitivePatterns = [
  /删除|清空|覆盖|授权|批准|付款|转账|购买|发布|部署|上传|推送|发送|提交|密码|密钥|令牌|凭证|隐私|交易|卸载|格式化|安装/iu,
  /sudo|delete|erase|destroy|allow|approve|authori[sz]|purchase|deploy|publish|upload|transfer|send|push|commit|install|overwrite/iu,
  /password|secret|token|credential|api.?key|https?:|[\w.-]+@|[a-z]:\\|[a-z0-9_-]{23}|\d{6}|\x60{3}/iu,
]

function unsafe(text: string): boolean {
  return sensitivePatterns.some(pattern => pattern.test(text))
}
const short = z.string().trim().min(2).max(80).regex(/^[\p{L}\p{M}\p{N} ,.!?，。！、？’'：:（）()-]+$/u).refine(x => !unsafe(x))
const edit = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), config }),
  z.object({ action: z.literal('clear') }),
  z.object({ action: z.literal('delete'), text: z.string().max(80) }),
  z.object({ action: z.literal('pin'), intent, text: short, previous: z.string().max(80).optional() }),
])

/**
 * Reject multiline, sensitive, or ambiguous generated replies.
 * @param text - Provider completion.
 * @returns A short plain reply or an empty string.
 */
export function filterReply(text: string): string {
  return !/\p{L}/u.test(text) || /^(?:none|null|skip|n\/a|无|无建议)$/iu.test(text.trim()) ? '' : short.safeParse(text).data ?? ''
}

const actions: [Intent, RegExp, string, string][] = [
  ['test', /测试|验证|test|verify/iu, '请运行测试并告诉我结果。', 'Please run the tests and report the results.'],
  ['explain', /解释|展开|详细|explain|elaborate/iu, '请详细解释一下。', 'Please explain in more detail.'],
  ['review', /审查|检查|复查|review|check/iu, '请继续检查并列出问题。', 'Please review it and list any issues.'],
  ['start', /执行|实现|开始|动手|开发|实施|修改|落地|implement|start|proceed|apply/iu, '可以，开始执行。', 'Please proceed.'],
  ['continue', /继续|下一步|continue|go on/iu, '请继续。', 'Please continue.'],
]

/**
 * Identify an offered next step without evaluating the whole conversation.
 * @param reply - Final assistant text.
 * @param prompt - Most recent user text.
 * @returns A local suggestion, an open follow-up, or nothing for sensitive content.
 */
export function nextAction(reply: string, prompt: string): { kind: Intent | undefined; text: string } | undefined {
  if (unsafe(reply) || unsafe(prompt)) return
  const tail = reply.trim().split(/[\n。！？!?]/u).filter(Boolean).at(-1)?.trim() ?? ''
  if (/是否|要不要|需要我|想让我|我可以|如果你|吗|shall i|would you|do you|should i|i can|if you want/iu.test(tail)
    && !/还是|或者|哪种|哪个|选项|选择|\bor\b/iu.test(tail)) {
    for (const [kind, pattern, zh, en] of actions) {
      if (pattern.test(tail)) return { kind, text: /\p{Script=Han}/u.test(tail) ? zh : en }
    }
  }
  return { kind: undefined, text: '' }
}

function learnable(text: string): boolean {
  if (text.length > 48 || !filterReply(text)) return false
  const words = text.toLowerCase().replace(/\b(?:ok|okay|yes|please|go|ahead|proceed|start|continue|run|the|tests|it|implement|plan|and|report|results|check|review|explain|more|in|detail|thanks)\b/gu, '')
    .replace(/可以|好的|没问题|麻烦|帮我|给我|按照|按|这个|上面|刚才|方案|计划|就|这样|先|再|直接|开始|执行|请|继续|下一步|进行|实施|开发|实现|修改|做完|完成|之后|以后|运行|测试|验证|告诉我|结果|一下|详细|解释|展开|说明|分析|给出|审查|检查|复查|并且|并|和|然后|谢谢|好|行|吧|了|的|去|做|嗯|对|[ ,.!，。！、]/gu, '')
  return !words && /好|行|可以|继续|开始|做|测试|验证|解释|说明|审查|检查|开发|实现|没问题|执行|[a-z]/iu.test(text)
}

/** Disposable SQLite store scoped to the launcher-selected user directory. */
export class PhraseStore {
  private readonly db: DatabaseSync
  /** @param home - Private application data directory. */
  constructor(home: string) {
    const dir = join(home, 'storages', 'prompt-prediction')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    this.db = new DatabaseSync(join(dir, 'preferences.sqlite'))
    this.db.exec('PRAGMA busy_timeout=500; PRAGMA secure_delete=ON')
    const version = this.db.prepare('PRAGMA user_version').get()?.['user_version']
    if (version === 0) this.db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS replies(sid TEXT, scope TEXT, intent TEXT, text TEXT, score INTEGER,
        updated INTEGER, PRIMARY KEY(sid,scope,intent,text));
      CREATE TABLE IF NOT EXISTS counts(name TEXT PRIMARY KEY, n INTEGER);
      PRAGMA user_version=1;
      COMMIT`)
    else if (version !== 1) {
      this.db.close()
      throw new Error('Unsupported suggestion database version')
    }
  }

  /** Release host resources on plugin teardown. */
  close(): void { this.db.close() }

  /** Read options from the current profile.
   * @returns Validated per-user options.
   */
  settings(): PredictionConfig {
    const saved = this.db.prepare('SELECT value FROM settings WHERE id=1').get()
    return saved ? config.parse(JSON.parse(String(saved['value']))) : { ...initial }
  }

  /** Remove the contributions of one deleted conversation.
   * @param sid - Deleted session identity.
   */
  forget(sid: string): void { this.db.prepare('DELETE FROM replies WHERE sid=?').run(sid) }

  /**
   * Increment a local usage counter.
   * @param name - Aggregate counter without message content.
   * @param amount - Number of actions or reported tokens.
   */
  count(name: string, amount = 1): void {
    this.db.prepare('INSERT INTO counts VALUES(?,?) ON CONFLICT DO UPDATE SET n=n+excluded.n').run(name, amount)
  }

  private prune(days: number) {
    this.db.prepare("DELETE FROM replies WHERE sid<>'' AND updated<?").run(Date.now() - days * 86400000)
  }

  /**
   * Apply an edit and read back its result in one transaction.
   * @param op - Optional edit.
   * @returns Current local settings and visible entries.
   */
  snapshot(op?: PredictionEdit): PredictionSnapshot {
    const change = op && edit.parse(op)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (change?.action === 'save') this.db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(JSON.stringify(change.config))
      if (change?.action === 'clear') this.db.exec('DELETE FROM replies; DELETE FROM counts')
      if (change?.action === 'delete') this.db.prepare('DELETE FROM replies WHERE text=?').run(change.text)
      if (change?.action === 'pin') {
        if (change.previous) this.db.prepare('DELETE FROM replies WHERE text=?').run(change.previous)
        this.db.prepare("DELETE FROM replies WHERE sid='' AND intent=?").run(change.intent)
        this.db.prepare("INSERT INTO replies VALUES('','',?,?,0,?)").run(change.intent, change.text, Date.now())
      }
      const settings = this.settings()
      this.prune(settings.days)
      const phrases = this.db.prepare("SELECT text,intent,sid='' AS manual,sum(score) AS n FROM replies GROUP BY text,intent,manual ORDER BY manual DESC,max(updated) DESC").all().map(row => ({
        text: String(row['text']), intent: String(row['intent']), manual: Boolean(row['manual']), count: Number(row['n']),
      }))
      const counts = Object.fromEntries(this.db.prepare('SELECT * FROM counts').all().map(row => [String(row['name']), Number(row['n'])]))
      this.db.exec('COMMIT')
      return { config: settings, phrases, counts }
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * Count a submitted short reply in each enabled scope.
   * @param options - Enabled scopes.
   * @param sid - Originating session.
   * @param scope - Hashed workspace identity.
   * @param action - Previous question's intent.
   * @param text - Submitted text only.
   * @param edited - Whether the user revised a suggestion.
   */
  learn(options: PredictionConfig, sid: string, scope: string, action: Intent, text: string, edited: boolean): void {
    if (!options.enabled || !learnable(text)) return
    for (const key of [options.global ? '*' : '', options.workspace ? scope : '']) {
      if (key) this.db.prepare('INSERT INTO replies VALUES(?,?,?,?,?,?) ON CONFLICT DO UPDATE SET score=score+excluded.score,updated=excluded.updated')
        .run(sid, key, action, text, edited ? 1 : 2, Date.now())
    }
  }

  /**
   * Prefer explicit wording and recurring replies in the matching language.
   * @param options - Active scopes and retention.
   * @param scope - Hashed workspace identity.
   * @param action - Matched local intent.
   * @param fallback - Generic suggestion in the turn language.
   * @returns Pinned text, repeated local wording, or the generic suggestion.
   */
  choose(options: PredictionConfig, scope: string, action: Intent, fallback: string): string {
    this.prune(options.days)
    const rows = this.db.prepare(`SELECT text,scope FROM replies WHERE intent=? AND (sid='' OR scope=? OR scope=?)
      GROUP BY scope,text HAVING scope='' OR sum(score)>=4
      ORDER BY scope='' DESC,scope=? DESC,sum(score) DESC,max(updated) DESC`)
      .all(action, options.global ? '*' : '', options.workspace ? scope : '', scope)
    for (const row of rows) {
      const text = String(row['text'])
      if (filterReply(text) && (row['scope'] === '' || /\p{Script=Han}/u.test(text) === /\p{Script=Han}/u.test(fallback))) return text
    }
    return fallback
  }
}
