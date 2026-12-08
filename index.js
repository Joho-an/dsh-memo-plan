/**
 * Host half of the plan-memo bundle.
 *
 * Owns three things:
 *  - the `memoPlan` session projection (folded from the session log, so the memo
 *    survives resume/fork without any plugin-owned event type);
 *  - the `memo_plan` tool, which records the plan and opens the confirmation
 *    card that gates execution;
 *  - the `tools/pre-execute` gate that refuses state-changing tools until the
 *    user has approved a plan for the current instruction.
 */
const PLAN_TOOL = 'memo_plan'
const PROJECTION_KEY = 'memoPlan'
const QUESTION_ID = 'plan-review'
const STATE_VERSION = 2
const HISTORY_LIMIT = 20

const PHASES = new Set(['idle', 'awaiting', 'approved', 'changes', 'rejected'])
const STATUSES = new Set(['pending', 'active', 'done', 'blocked'])

const EMPTY = Object.freeze({
  rev: 0,
  title: '',
  note: '',
  steps: Object.freeze([]),
  phase: 'idle',
  callId: null,
  at: 0,
  approved: false,
  history: Object.freeze([]),
})

/** Read-only and turn-local tools that never need an approved plan. */
const DEFAULT_ALLOWED = Object.freeze([
  'read', 'read_image', 'glob', 'grep', 'lsp',
  'web_search', 'web_fetch', 'skill',
  'todo_write', 'ask_user_question', 'present', PLAN_TOOL,
  'get_goal', 'list_agents', 'list_subagent_models', 'wait_agent',
  'job_list', 'job_output',
  'cordis_inspect_list', 'cordis_inspect_query', 'cordis_inspect_self',
  'schedule_list', 'schedule_view',
  'session_search', 'session_trace', 'session_event_read',
  'session_event_search', 'session_event_trace',
])

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

const isStep = step =>
  isPlainObject(step) && typeof step.text === 'string' && typeof step.status === 'string'

const isHistoryEntry = entry =>
  isPlainObject(entry)
  && typeof entry.rev === 'number'
  && typeof entry.title === 'string'
  && typeof entry.phase === 'string'
  && typeof entry.at === 'number'
  && Array.isArray(entry.steps)
  && entry.steps.every(isStep)

/** True when `value` is exactly the plain JSON shape the projection publishes. */
function isMemoState(value) {
  if (!isPlainObject(value)) return false
  if (typeof value.rev !== 'number' || typeof value.title !== 'string') return false
  if (typeof value.note !== 'string' || typeof value.phase !== 'string') return false
  if (value.callId !== null && typeof value.callId !== 'string') return false
  if (typeof value.at !== 'number' || typeof value.approved !== 'boolean') return false
  if (!Array.isArray(value.steps) || !value.steps.every(isStep)) return false
  if (!Array.isArray(value.history) || !value.history.every(isHistoryEntry)) return false
  return true
}

// The projection service only calls `parse`; a local validator keeps the plugin
// dependency-free so a linked install needs no package resolution.
const stateSchema = {
  parse(value) {
    if (!isMemoState(value)) throw new Error('memo-plan: projection state has an unexpected shape')
    return value
  },
}

/**
 * Validate the loader row's config.
 * @param {unknown} raw - raw `config` from `cordis.patch.yml`.
 * @returns {object} a detached config with every default applied.
 */
export function resolveConfig(raw) {
  const c = raw !== null && typeof raw === 'object' ? raw : {}
  const pickString = (value, fallback) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
  const stringList = value => (Array.isArray(value)
    ? value.filter(name => typeof name === 'string' && name !== '')
    : [])
  // `allowedTools` replaces the built-in read-only set; `extraAllowedTools`
  // adds to it, so a one-line config can exempt a tool without restating the
  // whole list.
  const base = Array.isArray(c.allowedTools) ? stringList(c.allowedTools) : DEFAULT_ALLOWED
  const extra = stringList(c.extraAllowedTools)
  return {
    gate: c.gate !== false,
    applyToSubagents: c.applyToSubagents === true,
    resetOnUserMessage: c.resetOnUserMessage !== false,
    allowedTools: new Set([...base, ...extra]),
    approveLabel: pickString(c.approveLabel, '确认开始执行'),
    changesLabel: pickString(c.changesLabel, '需要修改'),
    approveDescription: pickString(c.approveDescription, '开始执行这份计划'),
    changesDescription: pickString(c.changesDescription, '在输入框说明要改什么，或直接输入修改意见'),
    questionHeader: pickString(c.questionHeader, '执行计划'),
    question: pickString(c.question, '确认按这份计划执行吗？'),
    promptSection: typeof c.promptSection === 'string' ? c.promptSection : undefined,
  }
}

/** Coerce one tool argument list into `{ text, status }` records. */
function normalizeSteps(input, forcePending) {
  if (!Array.isArray(input)) return []
  const steps = []
  for (const raw of input) {
    const item = raw !== null && typeof raw === 'object' ? raw : {}
    const text = typeof item.text === 'string' ? item.text.trim() : ''
    if (text === '') continue
    const status = !forcePending && STATUSES.has(item.status) ? item.status : 'pending'
    steps.push({ text, status })
  }
  return steps
}

/** Parse the logged tool-call arguments without ever throwing. */
function parseArguments(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  try {
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Render the plan as markdown for the confirmation card. */
function planMarkdown(title, steps, note) {
  const lines = [`### ${title}`, '']
  steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.text}`)
  })
  if (typeof note === 'string' && note.trim() !== '') {
    lines.push('', note.trim())
  }
  return lines.join('\n')
}

/** The fold of the `memoPlan` projection over one session log. */
export const memoProjectionDefinition = {
  key: PROJECTION_KEY,
  stateVersion: STATE_VERSION,
  stateSchema,
  init: () => ({ ...EMPTY }),
  apply: (state, event) => {
    if (event.type === 'user/message') {
      const source = event.data?.source
      if (source !== undefined && source.kind === 'user' && state.phase !== 'idle') {
        // A new instruction invalidates the previous approval: the next task
        // needs its own plan before any state-changing tool may run. `approved`
        // survives so the superseded plan can still be archived as history.
        return { ...state, phase: 'idle' }
      }
      return state
    }
    if (event.type === 'tool/call') {
      if (event.data.name !== PLAN_TOOL) return state
      const args = parseArguments(event.data.arguments)
      if (args === undefined) return state
      const isUpdate = args.action === 'update'
      const steps = normalizeSteps(args.steps, !isUpdate)
      if (steps.length === 0) return state
      const title = typeof args.title === 'string' && args.title.trim() !== ''
        ? args.title.trim()
        : state.title
      const callId = typeof event.data.callId === 'string' ? event.data.callId : null
      if (isUpdate) {
        return { ...state, rev: state.rev + 1, title, steps, phase: 'approved', approved: true, callId }
      }
      // A new proposal archives the plan it replaces, but only one that was
      // actually approved: abandoned or re-drafted proposals are not history.
      const archived = state.approved && state.steps.length > 0
        ? [{
          rev: state.rev,
          title: state.title,
          steps: state.steps,
          phase: state.phase,
          at: state.at,
        }, ...state.history].slice(0, HISTORY_LIMIT)
        : state.history
      return {
        rev: state.rev + 1,
        title,
        note: typeof args.note === 'string' ? args.note : '',
        steps,
        phase: 'awaiting',
        callId,
        at: typeof event.time === 'number' ? event.time : 0,
        approved: false,
        history: archived,
      }
    }
    if (event.type === 'tool/result') {
      const callId = event.data?.message?.toolCallId
      if (state.callId === null || callId !== state.callId) return state
      const meta = event.data.meta
      const phase = meta !== null && typeof meta === 'object' ? meta.memoPhase : undefined
      if (typeof phase === 'string' && PHASES.has(phase)) {
        const approved = state.approved || phase === 'approved'
        if (phase === state.phase && approved === state.approved) return state
        return { ...state, phase, approved }
      }
      if (event.data.error !== undefined && state.phase === 'awaiting') {
        return { ...state, phase: 'idle' }
      }
      return state
    }
    return state
  },
  wire: {
    viewSchema: stateSchema,
    view: state => state,
    summary: false,
  },
}

/** Host services this half reads through `ctx.<service>`. */
export const inject = ['tools', 'systemPrompt', 'sessionProjections']

/**
 * Apply the Host half.
 * @param {object} ctx - Host plugin context.
 * @param {unknown} rawConfig - loader row config.
 */
export async function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  let projection
  try {
    projection = await ctx.sessionProjections.register(memoProjectionDefinition)
  } catch (error) {
    throw error
  }

  /** Current folded plan for a session; never throws. */
  const stateOf = (session) => {
    try {
      return projection.stateOf(session) ?? EMPTY
    } catch {
      return EMPTY
    }
  }

  const isSubagent = (session) => {
    const header = session?.header
    return header !== undefined
      && (header.parentSession !== undefined || header.origin === 'subagent')
  }

  ctx.effect(() => {
    const disposers = []

    // --- model-facing policy -------------------------------------------------
    let order = 500
    try {
      if (typeof ctx.systemPrompt?.getSectionOrder === 'function') {
        order = ctx.systemPrompt.getSectionOrder('PLAN_POLICY') + 20
      }
    } catch {
      order = 520
    }
    const policyText = config.promptSection ?? [
      '## Execution plan memo',
      '',
      'This deployment requires an approved plan before any state-changing work.',
      '',
      '1. When the user asks you to perform a task, write a short plan: 3-8 concrete steps in the order you will do them.',
      '2. Call `memo_plan` with `action: "propose"`, a `title`, and `steps`. This shows the plan in the floating "Task plan" memo and opens a confirmation card. Wait for its result.',
      '   - `phase: "approved"` - start executing.',
      '   - `phase: "changes"` - revise the plan using the returned `feedback` and call `memo_plan` again with `action: "propose"`. Do not start work.',
      '   - `phase: "idle"` - the review was dismissed. Do not start work; wait for the user.',
      '3. While you work, keep the memo current: call `memo_plan` with `action: "update"`, the same `title`, and the complete step list, setting each `status` to `active`, `done`, or `blocked`. Exactly one step should be `active` at a time.',
      '4. State-changing tools are refused until the plan is approved. Read-only tools need no plan.',
      '5. Write the plan title, every step, your `todo_write` items, and subagent descriptions in the language the user writes in - Chinese in a Chinese conversation. Task text is user-facing: never switch it to English.',
      '',
      'A question you can answer with read-only tools needs no plan. Never call `memo_plan` twice for the same proposal without a user decision.',
    ].join('\n')
    disposers.push(ctx.systemPrompt.section({
      name: 'memo-plan:policy',
      order,
      text: policyText,
    }))

    // --- the plan tool -------------------------------------------------------
    disposers.push(ctx.tools.register({
      name: PLAN_TOOL,
      description: [
        'Record the execution plan for the current user instruction in the floating Task-plan memo and, for `propose`,',
        'ask the user to confirm or change it before any state-changing tool may run.',
        'Call with `action: "propose"` once per task; after approval call with `action: "update"` to report step progress.',
      ].join(' '),
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: {
            type: 'string',
            enum: ['propose', 'update'],
            description: '"propose" asks the user to confirm a new plan; "update" refreshes step statuses without asking.',
          },
          title: { type: 'string', description: 'Short task title shown in the memo header.' },
          steps: {
            type: 'array',
            description: 'The complete ordered step list, not a delta.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                text: { type: 'string', description: 'One concrete step.' },
                status: {
                  type: 'string',
                  enum: ['pending', 'active', 'done', 'blocked'],
                  description: 'Progress of this step; omitted means pending.',
                },
              },
              required: ['text'],
            },
          },
          note: { type: 'string', description: 'Optional extra context shown under the steps.' },
        },
        required: ['action', 'steps'],
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            phase: { type: 'string', description: 'idle | approved | changes' },
            feedback: { type: 'string', description: 'The user\'s change request, when any.' },
          },
          required: ['phase'],
        },
        render: (_args, value) => {
          const phase = value?.phase
          if (phase === 'approved') {
            return [{
              type: 'text',
              text: 'Plan approved by the user. Start executing now, and call memo_plan with action "update" as each step finishes.',
            }]
          }
          if (phase === 'changes') {
            const feedback = typeof value.feedback === 'string' ? value.feedback.trim() : ''
            return [{
              type: 'text',
              text: feedback === ''
                ? 'The user asked for changes without detail. Ask what to change, then call memo_plan again with action "propose". Do not start work yet.'
                : `The user asked for changes: ${feedback}\nRevise the plan and call memo_plan again with action "propose". Do not start work yet.`,
            }]
          }
          if (phase === 'idle') {
            return [{
              type: 'text',
              text: 'The plan review was dismissed without a decision. Do not start work; wait for the user to reply.',
            }]
          }
          return [{ type: 'text', text: `Plan recorded with status "${String(phase)}".` }]
        },
        presentationMeta: (_args, value) => ({ memoPhase: value.phase }),
      },
      presentCall: (args) => {
        const item = args !== null && typeof args === 'object' ? args : {}
        const steps = normalizeSteps(item.steps, item.action !== 'update')
        if (steps.length === 0) return undefined
        const title = typeof item.title === 'string' && item.title.trim() !== ''
          ? item.title.trim()
          : 'Task plan'
        return {
          card: 'generic',
          title,
          kind: 'other',
          content: [{ type: 'text', text: planMarkdown(title, steps, item.note) }],
        }
      },
      execute: async (args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new Error(`${PLAN_TOOL} needs a caller agent`)
        const item = args !== null && typeof args === 'object' ? args : {}
        const steps = normalizeSteps(item.steps, item.action !== 'update')
        if (steps.length === 0) throw new Error(`${PLAN_TOOL} needs at least one non-empty step`)
        if (item.action === 'update') return { phase: 'approved' }
        if (item.action !== 'propose') throw new Error(`${PLAN_TOOL} action must be "propose" or "update"`)

        const questions = ctx.get('userQuestions')
        if (questions === undefined) {
          throw new Error('no user-questions channel is available, so the plan cannot be confirmed; tell the user')
        }
        const title = typeof item.title === 'string' && item.title.trim() !== ''
          ? item.title.trim()
          : '任务计划'
        let answer
        try {
          answer = await questions.ask({
            questions: [{
              id: QUESTION_ID,
              header: config.questionHeader,
              question: config.question,
              detail: planMarkdown(title, steps, item.note),
              options: [
                { label: config.approveLabel, description: config.approveDescription },
                { label: config.changesLabel, description: config.changesDescription },
              ],
            }],
            agent,
            signal: exec.signal,
          })
        } catch (cause) {
          if (cause !== null && typeof cause === 'object' && cause.code === 'ASK_CANCELLED') {
            if (typeof exec.concludeTurn === 'function') exec.concludeTurn()
            return { phase: 'idle' }
          }
          throw cause
        }
        const answers = Array.isArray(answer?.answers) ? answer.answers : []
        const entry = answers.find(candidate => candidate?.id === QUESTION_ID)
        const custom = typeof entry?.custom === 'string' ? entry.custom.trim() : ''
        if (custom !== '') return { phase: 'changes', feedback: custom }
        const selected = Array.isArray(entry?.selected) ? entry.selected : []
        if (selected.includes(config.approveLabel)) return { phase: 'approved' }
        if (selected.length === 0) return { phase: 'idle' }
        return { phase: 'changes' }
      },
    }))

    // --- the execution gate --------------------------------------------------
    if (config.gate) {
      disposers.push(ctx.on('tools/pre-execute', async (exec, next) => {
        const agent = exec.agent
        if (agent === undefined) return next()
        if (exec.name === PLAN_TOOL) return next()
        if (config.allowedTools.has(exec.name)) return next()
        const session = agent.session
        if (session === undefined) return next()
        if (!config.applyToSubagents && isSubagent(session)) return next()
        const state = stateOf(session)
        if (state.phase === 'approved') return next()
        return { kind: 'deny', reason: denialReason(exec.name, state) }
      }))
    }

    return () => {
      for (const dispose of disposers.reverse()) {
        try {
          dispose()
        } catch {
          // Disposal is best-effort; every disposer owns its own cleanup.
        }
      }
    }
  }, 'memo-plan: policy, tool, and gate')
}

/** Explain to the model why a tool call was refused and what to do next. */
function denialReason(toolName, state) {
  const head = `Blocked by the execution-plan gate: ${toolName} changes state and no plan is approved for the current instruction.`
  if (state.phase === 'changes') {
    return `${head} The user asked for plan changes. Revise the plan and call ${PLAN_TOOL} with action "propose", then retry.`
  }
  if (state.phase === 'awaiting') {
    return `${head} A plan is waiting for the user's decision in the Task-plan memo; wait for that ${PLAN_TOOL} result.`
  }
  if (state.phase === 'rejected') {
    return `${head} The previous plan was rejected. Propose a new plan with ${PLAN_TOOL} action "propose", then retry.`
  }
  return `${head} Call ${PLAN_TOOL} with action "propose", a title, and the ordered steps to show the plan and ask the user to confirm; then retry this tool.`
}
