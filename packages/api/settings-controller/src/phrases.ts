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
const diagnostic = z.object({
  source: z.enum(['review', 'reply']),
  status: z.enum(['generated', 'skipped', 'timeout', 'cancelled', 'error', 'filtered', 'cooldown', 'noSuggestion',
    'private', 'recent', 'budget', 'completeAtLimit', 'emptyResponse', 'unsupportedEffort']),
  inputLimit: z.number().int().positive().optional(),
  turns: z.number().int().positive().optional(),
  following: z.boolean().optional(),
  route, duration: z.number().nonnegative(), input: z.number().nonnegative(), output: z.number().nonnegative(),
  maxTokens: z.number().int().positive(),
})
const config = z.object({
  inputLimit: z.number().int().min(1000).max(128000).optional(),
  outputLimit: z.number().int().min(64).max(8192).optional(),
  enabled: z.boolean(), route: route.optional(), learning: z.boolean(),
  followEffort: z.string().min(1).max(80).optional(),
  days: z.union([z.literal(30), z.literal(90), z.literal(180), z.literal(365)]),
})
const legacy = config.omit({ learning: true }).extend({
  mode: z.enum(['local', 'hybrid', 'model']), global: z.boolean(), workspace: z.boolean(),
})
const initial: PredictionConfig = { enabled: true, followEffort: 'auto', learning: false, days: 90 }
const sensitivePatterns = [
  /删除|清空|覆盖|授权|批准|付款|转账|购买|发布|部署|上传|推送|发送|提交|密码|密钥|令牌|凭证|隐私|交易|卸载|格式化|安装/iu,
  /sudo|delete|erase|destroy|allow|approve|authori[sz]|purchase|deploy|publish|upload|transfer|send|push|commit|install|overwrite/iu,
  /password|secret|token|credential|api.?key|https?:|[\w.-]+@|[a-z]:\\|[a-z0-9_-]{23}|\d{6}|\x60{3}/iu,
]

function unsafe(text: string): boolean {
  return sensitivePatterns.some(pattern => pattern.test(text))
}
const short = z.string().trim().min(2).max(8192).regex(/^[\p{L}\p{M}\p{N} ,.!?，。！、？“”《》’'：:（）()-]+$/u).refine(x => !unsafe(x))
const edit = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), config }),
  z.object({ action: z.literal('clear') }),
])

/**
 * Keep technical text and line breaks. Suppress only explicit abstention and recognizable credential values.
 * @param text - Provider completion.
 * @returns Plain editor text or an empty string.
 */
export function filterReply(text: string): string {
  const value = text.trim().replace(/^(\x60{3})(?:text|markdown)?\r?\n([\s\S]+)\r?\n\1$/iu, '$2')
    .replace(/^(?:预测结果|建议输入|suggestion|prediction)\s*[:：]\s*/iu, '').trim()
  if (/^(?:none|null|skip|n\/a|无|无建议)[。.！!]?$/iu.test(value)) return ''
  return hasCredential(value) ? '' : value
}

/**
 * Detect concrete secret values without excluding discussions of authentication.
 * @param text - An excerpt or generated suggestion.
 * @returns Whether to withhold the content.
 */
export function hasCredential(text: string): boolean {
  return /-----BEGIN .*PRIVATE KEY|\bsk-[\w-]{12,}|bearer\s+[\w.=-]{8,}/iu.test(text)
    || /(?:password|secret|token|credential|api.?key|密码|密钥|令牌|凭证|验证码|口令|私钥)["']?\s*(?:[:：=]|是|为)\s*["']?\S+/iu.test(text)
}

function learnable(text: string): boolean {
  if (text.length > 48 || !short.safeParse(text).success || !filterReply(text)) return false
  const words = text.toLowerCase().replace(/\b(?:ok|okay|yes|please|go|ahead|proceed|start|continue|run|the|tests|it|implement|plan|and|report|results|check|review|explain|more|in|detail|thanks)\b/gu, '')
    .replace(/可以|好的|没问题|麻烦|帮我|给我|按照|按|这个|上面|刚才|方案|计划|就|这样|先|再|直接|开始|执行|请|继续|下一步|进行|实施|开发|实现|修改|做完|完成|之后|以后|运行|测试|验证|告诉我|结果|一下|详细|解释|展开|说明|分析|给出|审查|检查|复查|并且|并|和|然后|谢谢|好|行|吧|了|的|去|做|嗯|对|[ ,.!，。！、]/gu, '')
  return !words && /好|行|可以|继续|开始|做|测试|验证|解释|说明|审查|检查|开发|实现|没问题|执行|[a-z]/iu.test(text)
}

/** Disposable SQLite store scoped to the launcher-selected user directory. */
export class PhraseStore {
  private readonly db: DatabaseSync
  /** Save only the latest diagnostic, without request text or identifiers.
   * @param attempt - outcome, route and token counts.
   */
  record(attempt: NonNullable<PredictionSnapshot['last']>): void {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES(2,?)').run(JSON.stringify(diagnostic.parse(attempt)))
  }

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
    if (!saved) return { ...initial }
    const raw: unknown = JSON.parse(String(saved['value']))
    const parsed = config.safeParse(raw)
    if (parsed.success) return parsed.data
    const old = legacy.parse(raw)
    return {
      enabled: old.enabled && old.mode !== 'local' && Boolean(old.route || old.followEffort),
      ...old.route ? { route: old.route } : { followEffort: old.followEffort ?? 'auto' },
      inputLimit: old.inputLimit, outputLimit: old.outputLimit, learning: old.workspace || old.global, days: old.days,
    }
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
      if (change?.action === 'save') {
        if (change.config.route && change.config.followEffort) throw new Error('Choose one prediction route.')
        if (change.config.enabled && !change.config.route && !change.config.followEffort) throw new Error('Select a prediction model.')
        const { learning, ...options } = change.config
        this.db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(JSON.stringify({
          ...options, mode: 'model', global: false, workspace: learning,
        }))
      }
      if (change?.action === 'clear') {
        this.db.exec('DELETE FROM replies; DELETE FROM counts; DELETE FROM settings WHERE id=2')
      }
      const settings = this.settings()
      this.prune(settings.days)
      const counts = Object.fromEntries(this.db.prepare('SELECT * FROM counts').all().map(row => [String(row['name']), Number(row['n'])]))
      const row = this.db.prepare('SELECT value FROM settings WHERE id=2').get()
      const last = row && diagnostic.parse(JSON.parse(String(row['value'])))
      this.db.exec('COMMIT')
      return { config: settings, counts, ...last ? { last } : {} }
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * Record only allowlisted, submitted short replies in their workspace.
   * @param options - accepted preferences.
   * @param sid - originating chat.
   * @param scope - workspace hash.
   * @param text - text submitted by the user.
   */
  learn(options: PredictionConfig, sid: string, scope: string, text: string): void {
    if (!options.enabled || !options.learning || !scope || !learnable(text)) return
    this.db.prepare("INSERT INTO replies VALUES(?,?,'continue',?,1,?) ON CONFLICT DO UPDATE SET score=score+1,updated=excluded.updated")
      .run(sid, scope, text, Date.now())
  }

  /**
   * Derive style from aggregate statistics. Never forward stored phrases or pins.
   * @param scope - workspace hash.
   * @param days - retention interval.
   * @returns short style instructions once there are enough observations.
   */
  style(scope: string, days: number): string {
    if (!scope) return ''
    const row = this.db.prepare(`SELECT sum(score) n, sum(length(text)*score) total,
      sum(CASE WHEN text LIKE '%请%' OR lower(text) LIKE '%please%' THEN score ELSE 0 END) polite
      FROM replies WHERE scope=? AND sid<>'' AND updated>=?`).get(scope, Date.now() - days * 86400000)
    const count = Number(row?.['n'])
    if (count < 2 || !count) return ''
    const tone = Number(row?.['polite']) >= count / 2 ? 'polite' : 'direct'
    return ' Prefer ' + tone + ' wording, about ' + String(Math.round(Number(row?.['total']) / count)) + ' characters.'
  }
}
