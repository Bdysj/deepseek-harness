/** One user decision per live Session, shared by the desktop abilities that no application grant covers. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { UserQuestionError } from '@deepseek-ai/dsh-user-questions'
import { NativeError } from './native-client.ts'
import { sessionApplicationAccessDisplay } from './locales.ts'
import type { systemInputControlPrompt } from './system-input-locales.ts'

/** Question, and the message of each refusal that the model receives. */
export interface SessionApprovalText {
  /** Question id. */
  id: string
  /** Prefix of every refusal code. */
  code: string
  prompt: typeof systemInputControlPrompt
  pending: string
  unavailable: string
  cancelled: string
  timedOut: string
  denied: string
}

/** Keeps the answer until the Agent is released. A dismissed or expired question is asked again on the next use. */
export class SessionApproval {
  private readonly decisions = new WeakMap<Agent, boolean | 'asking'>()

  constructor(
    private readonly ctx: Context,
    private readonly text: SessionApprovalText,
    private readonly approvalTimeoutMs?: number,
  ) {}

  /**
   * Read the decision of this Session.
   * @param agent Agent owning the live Session.
   * @returns The answer, `asking` while a question is open, or undefined before the first answer.
   */
  decision(agent: Agent): boolean | 'asking' | undefined { return this.decisions.get(agent) }

  /**
   * Ask unless this Session already answered.
   * @param agent Agent owning the live Session.
   * @param signal Calling tool lifetime.
   * @throws NativeError when the user refuses, dismisses or does not answer the question.
   */
  async require(agent: Agent, signal: AbortSignal): Promise<void> {
    const { id, code, prompt } = this.text
    signal.throwIfAborted()
    const decision = this.decisions.get(agent)
    if (decision === 'asking') throw new NativeError(`${code}_PENDING`, this.text.pending)
    let granted = decision
    if (granted === undefined) {
      const questions = this.ctx.get('userQuestions')
      if (!questions) throw new NativeError(`${code}_APPROVAL_UNAVAILABLE`, this.text.unavailable)
      const display = { ...prompt, approve: sessionApplicationAccessDisplay.approve }
      const approve = display.approve.en
      const reject = 'Deny'
      const timeoutMs = this.approvalTimeoutMs
      this.decisions.set(agent, 'asking')
      try {
        const result = await questions.ask({ agent, signal,
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
          questions: [{
            id, question: display.question.en, detail: display.detail.en, options: [{ label: approve }, { label: reject }],
            intent: { kind: 'approval', approve, reject, display },
          }] })
        signal.throwIfAborted()
        const [answer] = result.answers
        granted = result.answers.length === 1 && answer?.id === id && !answer.custom?.trim()
          && answer.selected.length === 1 && answer.selected[0] === approve
        this.decisions.set(agent, granted)
      } catch (error) {
        this.decisions.delete(agent)
        if (error instanceof UserQuestionError && error.code === 'ASK_CANCELLED') {
          throw new NativeError(`${code}_APPROVAL_CANCELLED`, this.text.cancelled, { cause: error })
        }
        if (error instanceof UserQuestionError && error.code === 'ASK_TIMED_OUT') {
          throw new NativeError(`${code}_APPROVAL_TIMED_OUT`, this.text.timedOut, { cause: error })
        }
        throw error
      }
    }
    if (!granted) throw new NativeError(`${code}_DENIED`, this.text.denied)
  }
}
