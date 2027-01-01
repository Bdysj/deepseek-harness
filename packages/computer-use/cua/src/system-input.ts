/** Session approval for explicit system input, shared by capable CUA providers. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { NativeError } from './native-client.ts'
import { SessionApproval, type SessionApprovalText } from './session-approval.ts'
import { systemInputControlPrompt } from './system-input-locales.ts'

/** Prompt and refusal messages for system input. */
const approvalText: SessionApprovalText = {
  id: 'cua-system-input', code: 'SYSTEM_INPUT', prompt: systemInputControlPrompt,
  pending: 'Wait for the outstanding system input request',
  unavailable: 'No human answerer is available for system input',
  cancelled: 'The system input request was dismissed. Continue without system input unless the user asks to reconsider',
  timedOut: 'The system input approval request timed out without a user response. No input was sent. Continue with non-system actions or an alternative approach, and do not re-request system input unless the user asks.',
  denied: 'The user declined system input for this session. No input was sent. Use non-system actions.',
}

/** Access is scoped to the live Session and never grants application access. */
export class SystemInputControl {
  private readonly approval: SessionApproval

  constructor(
    private readonly ctx: Context,
    private readonly requireApproval: boolean,
    approvalTimeoutMs?: number,
  ) { this.approval = new SessionApproval(ctx, approvalText, approvalTimeoutMs) }

  /**
   * Select the per-call route and any approval required before dispatch.
   * @param agent Agent owning the live Session.
   * @param requested Whether the caller explicitly requested system input.
   * @returns Native pointer mode and an optional preparation that must succeed before input.
   */
  resolve(agent: Agent, requested: boolean): { useSystemInput: boolean; prepare?: (signal: AbortSignal) => Promise<void> } {
    if (!requested) return { useSystemInput: false }
    if (agent.session.header.origin === 'subagent') {
      throw new NativeError('SYSTEM_INPUT_UNAVAILABLE', 'Delegated tasks cannot control the system keyboard or mouse. Use a window-directed action or report the required system input to the main task.')
    }
    const automatic = this.ctx.get('cuaInputPreference')?.automatic?.get() === true && this.approval.decision(agent) === undefined
    if (!this.requireApproval || automatic || this.approval.decision(agent) === true) return { useSystemInput: true }
    return { useSystemInput: true, prepare: signal => this.approval.require(agent, signal) }
  }
}
