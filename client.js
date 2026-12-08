window.__ModuleLoader__.load({
  id: 'dsh-memo-plan',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    // A portal keeps the panel out of the composer's scroll/overflow context.
    // The module table does not guarantee react-dom, so it stays optional.
    let createPortal = null
    try {
      const reactDom = require('react-dom')
      if (reactDom && typeof reactDom.createPortal === 'function') createPortal = reactDom.createPortal
    } catch {
      createPortal = null
    }

    const PLAN_KEY = 'memoPlan'
    const NS = 'memoPlan'
    const PREF_KEY = 'dsh-memo-plan:prefs:v1'
    const PANEL_WIDTH = 320

    const CSS = `
.dshmp-panel{position:fixed;z-index:60;width:${PANEL_WIDTH}px;max-width:calc(100vw - 24px);box-sizing:border-box;
background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);
border:1px solid var(--dsw-alias-border-l1);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18);
font-size:13px;line-height:1.45;display:flex;flex-direction:column;overflow:hidden}
.dshmp-head{display:flex;align-items:center;gap:8px;padding:9px 10px;cursor:grab;user-select:none;
border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.dshmp-head:active{cursor:grabbing}
.dshmp-mark{width:8px;height:8px;border-radius:2px;background:var(--dsw-alias-brand-primary);flex:0 0 auto}
.dshmp-title{flex:1 1 auto;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshmp-chip{flex:0 0 auto;font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid currentColor;opacity:.95;white-space:nowrap}
.dshmp-chip.idle{color:var(--dsw-alias-state-idle-primary)}
.dshmp-chip.awaiting,.dshmp-chip.changes{color:var(--dsw-alias-state-warn-primary)}
.dshmp-chip.approved{color:var(--dsw-alias-state-success-primary)}
.dshmp-chip.rejected{color:var(--dsw-alias-state-error-primary)}
.dshmp-toggle{flex:0 0 auto;border:0;background:transparent;color:var(--dsw-alias-label-secondary);
cursor:pointer;font-size:13px;line-height:1;padding:2px 4px;border-radius:6px}
.dshmp-toggle:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dshmp-hbtn{flex:0 0 auto;border:1px solid var(--dsw-alias-border-l1);background:transparent;
color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:11px;line-height:1.4;padding:2px 7px;border-radius:999px}
.dshmp-hbtn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dshmp-body{padding:9px 10px 10px;overflow:auto;display:flex;flex-direction:column;gap:8px}
.dshmp-progress{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary);font-size:11px}
.dshmp-track{flex:1 1 auto;height:4px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
.dshmp-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .2s ease}
.dshmp-steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px}
.dshmp-step{display:flex;gap:7px;align-items:flex-start}
.dshmp-glyph{flex:0 0 auto;width:14px;text-align:center;font-size:11px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dshmp-step.done .dshmp-text{color:var(--dsw-alias-label-secondary);text-decoration:line-through}
.dshmp-step.done .dshmp-glyph{color:var(--dsw-alias-state-success-primary)}
.dshmp-step.active .dshmp-glyph{color:var(--dsw-alias-brand-primary)}
.dshmp-step.active .dshmp-text{font-weight:600}
.dshmp-step.blocked .dshmp-glyph{color:var(--dsw-alias-state-error-primary)}
.dshmp-step.blocked .dshmp-text{color:var(--dsw-alias-state-error-primary)}
.dshmp-text{flex:1 1 auto;min-width:0;word-break:break-word}
.dshmp-note{padding-top:7px;border-top:1px solid var(--dsw-alias-border-l1);
color:var(--dsw-alias-label-secondary);font-size:12px;word-break:break-word}
.dshmp-foot{color:var(--dsw-alias-label-secondary);font-size:11px;opacity:.8}
.dshmp-hlist{display:flex;flex-direction:column;gap:6px}
.dshmp-hitem{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:hidden}
.dshmp-hrow{display:flex;flex-direction:column;gap:3px;width:100%;text-align:left;background:transparent;
border:0;color:inherit;cursor:pointer;padding:7px 8px;font:inherit}
.dshmp-hrow:hover{background:var(--dsw-alias-bg-layer-2)}
.dshmp-htop{display:flex;align-items:center;gap:6px}
.dshmp-htitle{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.dshmp-hmeta{color:var(--dsw-alias-label-secondary);font-size:11px}
.dshmp-hsteps{padding:0 8px 8px;margin:0}
.dshmp-empty{color:var(--dsw-alias-label-secondary);font-size:12px;padding:2px 0}
`

    const LOCALES = {
      zh: {
        title: '任务计划',
        progress: '进度',
        collapse: '收起',
        expand: '展开',
        'phase.idle': '未确认',
        'phase.awaiting': '待确认',
        'phase.approved': '执行中',
        'phase.changes': '需修改',
        'phase.rejected': '已取消',
        'step.pending': '待办',
        'step.active': '进行中',
        'step.done': '已完成',
        'step.blocked': '受阻',
        rev: '第 {rev} 版',
        'history.open': '历史',
        'history.title': '历史任务',
        'history.back': '返回',
        'history.empty': '暂无历史任务',
      },
      en: {
        title: 'Task plan',
        progress: 'Progress',
        collapse: 'Collapse',
        expand: 'Expand',
        'phase.idle': 'Not confirmed',
        'phase.awaiting': 'Awaiting review',
        'phase.approved': 'In progress',
        'phase.changes': 'Changes requested',
        'phase.rejected': 'Dismissed',
        'step.pending': 'Pending',
        'step.active': 'In progress',
        'step.done': 'Done',
        'step.blocked': 'Blocked',
        rev: 'Revision {rev}',
        'history.open': 'History',
        'history.title': 'Past tasks',
        'history.back': 'Back',
        'history.empty': 'No past tasks yet',
      },
    }

    const PHASE_KEY = {
      idle: 'phase.idle',
      awaiting: 'phase.awaiting',
      approved: 'phase.approved',
      changes: 'phase.changes',
      rejected: 'phase.rejected',
    }

    const GLYPH = { pending: '○', active: '◐', done: '✓', blocked: '!' }

    function readPrefs() {
      try {
        const raw = window.localStorage.getItem(PREF_KEY)
        if (raw === null) return { collapsed: false, left: null, top: null }
        const value = JSON.parse(raw)
        return {
          collapsed: value?.collapsed === true,
          left: Number.isFinite(value?.left) ? value.left : null,
          top: Number.isFinite(value?.top) ? value.top : null,
        }
      } catch {
        return { collapsed: false, left: null, top: null }
      }
    }

    function writePrefs(next) {
      try {
        window.localStorage.setItem(PREF_KEY, JSON.stringify(next))
      } catch {
        // Storage may be unavailable; a lost preference is harmless.
      }
    }

    /** Compact local timestamp: HH:MM today, M/D HH:MM otherwise. */
    function formatTime(at) {
      if (!Number.isFinite(at) || at <= 0) return ''
      const date = new Date(at)
      const now = new Date()
      const pad = value => String(value).padStart(2, '0')
      const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
      const sameDay = date.getFullYear() === now.getFullYear()
        && date.getMonth() === now.getMonth()
        && date.getDate() === now.getDate()
      return sameDay ? clock : `${date.getMonth() + 1}/${date.getDate()} ${clock}`
    }

    const doneCount = list => list.filter(step => step.status === 'done').length

    // Read once per page load: the reader is not a hook and must not touch
    // storage on every render.
    const INITIAL_PREFS = readPrefs()

    function MemoPanel(props) {
      const plan = props.useProjection(PLAN_KEY)
      const t = typeof props.t === 'function' ? props.t : key => key
      const [collapsed, setCollapsed] = useState(INITIAL_PREFS.collapsed)
      const [pos, setPos] = useState(
        INITIAL_PREFS.left === null ? null : { left: INITIAL_PREFS.left, top: INITIAL_PREFS.top },
      )
      const [dragging, setDragging] = useState(false)
      const [view, setView] = useState('current')
      const [openIndex, setOpenIndex] = useState(-1)
      const posRef = useRef(pos)
      const panelRef = useRef(null)
      const dragRef = useRef(null)
      posRef.current = pos

      const steps = Array.isArray(plan?.steps) ? plan.steps : []
      const history = Array.isArray(plan?.history) ? plan.history : []
      const done = doneCount(steps)
      const total = steps.length
      const percent = total === 0 ? 0 : Math.round((done / total) * 100)

      const persist = useCallback((next) => {
        writePrefs({
          collapsed: next.collapsed,
          left: next.left ?? null,
          top: next.top ?? null,
        })
      }, [])

      const onToggle = useCallback(() => {
        setCollapsed((value) => {
          const next = !value
          persist({ collapsed: next, left: pos?.left, top: pos?.top })
          return next
        })
      }, [persist, pos])

      const onShowHistory = useCallback(() => {
        setView('history')
        setOpenIndex(-1)
      }, [])

      const onShowCurrent = useCallback(() => {
        setView('current')
        setOpenIndex(-1)
      }, [])

      const onPointerDown = useCallback((event) => {
        if (event.button !== 0 || !panelRef.current) return
        const rect = panelRef.current.getBoundingClientRect()
        dragRef.current = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top }
        setDragging(true)
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture is an optimization, not a requirement.
        }
      }, [])

      const onPointerMove = useCallback((event) => {
        const start = dragRef.current
        if (start === null) return
        const width = panelRef.current?.offsetWidth ?? PANEL_WIDTH
        const left = Math.min(
          Math.max(6, start.left + event.clientX - start.x),
          Math.max(6, window.innerWidth - width - 6),
        )
        const top = Math.min(
          Math.max(6, start.top + event.clientY - start.y),
          Math.max(6, window.innerHeight - 48),
        )
        setPos({ left, top })
      }, [])

      const onPointerUp = useCallback(() => {
        if (dragRef.current === null) return
        dragRef.current = null
        setDragging(false)
        persist({ collapsed, left: posRef.current?.left, top: posRef.current?.top })
      }, [collapsed, persist])

      useEffect(() => () => {
        dragRef.current = null
      }, [])

      if (total === 0 && history.length === 0) return null

      // With no current plan, history is the only thing worth showing.
      const showingHistory = total === 0 || view === 'history'
      const phase = plan?.phase ?? 'idle'
      const headerText = showingHistory
        ? t('history.title')
        : (typeof plan?.title === 'string' && plan.title.trim() !== '' ? plan.title.trim() : t('title'))

      const stopDrag = event => event.stopPropagation()

      const headerButtons = []
      if (showingHistory) {
        if (total > 0) {
          headerButtons.push(h('button', {
            key: 'back',
            type: 'button',
            className: 'dshmp-hbtn',
            onPointerDown: stopDrag,
            onClick: onShowCurrent,
          }, t('history.back')))
        }
      } else if (history.length > 0) {
        headerButtons.push(h('button', {
          key: 'history',
          type: 'button',
          className: 'dshmp-hbtn',
          onPointerDown: stopDrag,
          onClick: onShowHistory,
        }, `${t('history.open')} ${history.length}`))
      }

      const header = h('div', {
        className: 'dshmp-head',
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onPointerCancel: onPointerUp,
      },
      h('span', { className: 'dshmp-mark', 'aria-hidden': true }),
      h('span', { className: 'dshmp-title', title: headerText }, headerText),
      showingHistory ? null : h('span', { className: `dshmp-chip ${phase}` }, t(PHASE_KEY[phase] ?? 'phase.idle')),
      ...headerButtons,
      h('button', {
        type: 'button',
        className: 'dshmp-toggle',
        'aria-label': collapsed ? t('expand') : t('collapse'),
        title: collapsed ? t('expand') : t('collapse'),
        onPointerDown: stopDrag,
        onClick: onToggle,
      }, collapsed ? '▾' : '▴'))

      const renderSteps = (list, className) => h('ol', { className },
        list.map((step, index) => {
          const status = step.status ?? 'pending'
          return h('li', { key: `${index}-${step.text}`, className: `dshmp-step ${status}` },
            h('span', { className: 'dshmp-glyph', 'aria-hidden': true }, GLYPH[status] ?? '○'),
            h('span', { className: 'dshmp-text' }, step.text))
        }))

      const historyBody = h('div', { className: 'dshmp-body' },
        history.length === 0
          ? h('div', { className: 'dshmp-empty' }, t('history.empty'))
          : h('div', { className: 'dshmp-hlist' },
            history.map((entry, index) => {
              const entrySteps = Array.isArray(entry.steps) ? entry.steps : []
              const entryPhase = entry.phase ?? 'idle'
              const open = openIndex === index
              return h('div', { key: `${entry.rev}-${index}`, className: 'dshmp-hitem' },
                h('button', {
                  type: 'button',
                  className: 'dshmp-hrow',
                  'aria-expanded': open,
                  onClick: () => setOpenIndex(open ? -1 : index),
                },
                h('span', { className: 'dshmp-htop' },
                  h('span', { className: 'dshmp-htitle', title: entry.title }, entry.title || t('title')),
                  h('span', { className: `dshmp-chip ${entryPhase}` }, t(PHASE_KEY[entryPhase] ?? 'phase.idle'))),
                h('span', { className: 'dshmp-hmeta' },
                  `${doneCount(entrySteps)}/${entrySteps.length} · ${formatTime(entry.at)}`)),
                open ? renderSteps(entrySteps, 'dshmp-steps dshmp-hsteps') : null)
            })))

      const currentBody = h('div', { className: 'dshmp-body' },
        h('div', { className: 'dshmp-progress' },
          h('span', null, t('progress')),
          h('span', null, `${done}/${total}`),
          h('span', { className: 'dshmp-track' },
            h('span', { className: 'dshmp-fill', style: { width: `${percent}%` } }))),
        renderSteps(steps, 'dshmp-steps'),
        typeof plan?.note === 'string' && plan.note.trim() !== ''
          ? h('div', { className: 'dshmp-note' }, plan.note)
          : null,
        plan?.rev
          ? h('div', { className: 'dshmp-foot' }, t('rev').replace('{rev}', String(plan.rev)))
          : null)

      const style = pos === null
        ? { right: '20px', bottom: '84px' }
        : { left: `${pos.left}px`, top: `${pos.top}px`, right: 'auto', bottom: 'auto' }

      const panel = h('div', {
        ref: panelRef,
        className: 'dshmp-panel',
        style: { ...style, cursor: dragging ? 'grabbing' : undefined },
        role: 'complementary',
        'aria-label': t('title'),
      }, h('style', null, CSS), header, collapsed ? null : (showingHistory ? historyBody : currentBody))

      return createPortal ? createPortal(panel, document.body) : panel
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, LOCALES), 'memo-plan: dictionaries')
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'memo-plan',
          order: 50,
          locale: NS,
        }, MemoPanel))
      },
    }
  },
})
