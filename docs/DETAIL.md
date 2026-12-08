# Task plan memo

A floating memo over the conversation that holds the agent's plan for the current instruction, and the gate that makes the agent wait for your decision before it changes anything.

## What it adds

**A floating memo.** While a plan exists, a small draggable panel sits above the conversation. It shows the task title, the review state, a progress bar, and every step with its own state (pending, in progress, done, blocked). Drag it by its header, collapse it with the arrow, and it remembers both between reloads. The panel renders nothing until the agent has proposed a plan.

**A plan first, then work.** When you give the agent a task, it writes the plan and calls `memo_plan`, which puts the plan in the memo and opens a confirmation card:

- **确认开始执行 / Approve** — the plan is approved and the agent starts.
- **需要修改 / Request changes** — type what should change in the card's answer field, or select the option and describe it in your next message. The agent revises the plan and asks again.

**An execution gate.** State-changing tools are refused until a plan is approved for the current instruction. A refusal tells the agent to propose a plan and retry. Read-only tools — file reads, search, web fetch, inspection, questions — are never blocked, so a question you can answer with reads needs no plan at all.

**Progress that stays current.** While working, the agent updates the same memo instead of starting a new one, so the panel always reflects the whole plan rather than the last step.

**Past tasks.** When a new plan replaces one that was approved, the old plan is kept as history. The header gains a `历史 N` / `History N` button that lists each past task with its status, completion count, and local time; each row expands to that plan's steps, and `返回` / `Back` returns to the current plan. Only approved plans are archived — an unconfirmed, dismissed, or re-drafted proposal never becomes history — and the newest 20 are kept. History is folded from the session log like the current plan, so it survives reload, resume, and fork.

## Behaviour to be aware of

- The gate lives in the Host, so it holds even if the model ignores the instructions; the memo is a view of the recorded plan, not a second source of truth.
- A new message from you clears the approval: the plan returns to "未确认" and the next state-changing tool needs a fresh confirmation. Follow-ups that only read files still work without one.
- Approving covers the whole current instruction. There is no per-tool approval prompt and no automatic approval.
- The plan is folded from the session log, so it survives reload, resume, and fork. Nothing is stored in a separate plugin file.
- The confirmation card is the standard question card; the memo itself is read-only and does not accept edits. Change requests go through the card's answer field.
- The gate does not apply to subagent sessions by default, so delegated work is not blocked twice.
- Plan titles, step text, `todo_write` items, and subagent descriptions follow the language you are writing in — Chinese in a Chinese conversation. The plugin's guidance section tells the model to keep this user-facing task text out of English.

## Configuration

The plugin row in `cordis.patch.yml` accepts:

| Key | Default | Meaning |
| --- | --- | --- |
| `gate` | `true` | Enforce the pre-execution gate. `false` keeps the memo and the confirmation card only. |
| `allowedTools` | read-only set | Tool names that never need an approved plan; **replaces** the built-in set entirely. |
| `extraAllowedTools` | `[]` | Tool names **added** to the built-in set, such as `pwsh` or `bash`. Use this to exempt one tool without restating the whole list. |
| `applyToSubagents` | `false` | Also gate subagent sessions. |
| `resetOnUserMessage` | `true` | Clear the approval when you send a new message. |
| `approveLabel` | `确认开始执行` | Approve option label. Change it and the tool matches the new label. |
| `changesLabel` | `需要修改` | Request-changes option label. |
| `questionHeader` | `执行计划` | Header of the confirmation card. |
| `question` | `确认按这份计划执行吗？` | Question shown on the confirmation card. |
| `promptSection` | built-in text | Replaces the guidance section given to the model. |

## Limits

- The memo appears while a conversation is open; it is not a global inbox across sessions.
- The panel is positioned bottom-right by default and can be dragged; its position is stored per browser, not per session.
- Only English and Chinese UI strings ship with the bundle.
