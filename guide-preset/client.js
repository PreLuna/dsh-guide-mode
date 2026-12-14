window.__ModuleLoader__.load({
  id: '@local/dsh-guide-preset',
  factory(require) {
    const React = require('react')
    const kind = 'guide-command-history'
    // A real guide-owned heading makes command-only history an active Chat view.
    // DSH rc.3 excludes native command nodes from its empty-session predicate.
    // Keep the native command rows and their durable outcomes as the only result UI.
    const definition = {
      kind, target: 'chat',
      match: {
        'command/run': event => event.data.name === 'guide-mode'
          ? { id: 'guide-mode', role: 'start' } : null,
      },
      start: () => ({}),
      update: context => context.state,
      buildViewNode(context) {
        const first = context.matches[0]
        if (!first) return null
        return { key: context.key, id: context.id, kind, target: 'chat',
          anchorSeq: first.event.seq - 0.01, location: first.location,
          visibility: 'visible', data: {} }
      },
    }
    function GuideCommandHistory() {
      return React.createElement('section', { 'aria-label': '指导指令记录', style: { padding: '8px 0', color: 'var(--dsw-alias-label-secondary)', fontSize: 13 } },
        React.createElement('strong', null, '指导指令记录'),
        React.createElement('p', { style: { margin: '4px 0 0' } }, '下方显示你发送的指令及处理结果。授权后，请在这里告诉指导具体要做什么。'))
    }

    // ── composer slash source ─────────────────────────────────────────────
    // The child composer has no reachable Host command catalog on 0.2.2
    // (`ui-commands` returns [] before `commands.list`); this source restores
    // the old slash menu/autocomplete and the Enter gesture for live guide
    // children. A live Enter is executed through the panel's scoped command
    // route, so it leaves only command/run + command/done (no user message).
    // Cold children fall back to the normal prompt path, where the preset's
    // pre-step executes the same line.
    const COMMAND_LINE = /^\/guide-mode(?:\s|$)/u
    const skillCache = new Map()

    function guideRouteUrl() {
      try {
        return new URL('./guide/api/command', window.document.baseURI).toString()
      } catch {
        return '/guide/api/command'
      }
    }

    function guideSkillsUrl() {
      try {
        return new URL('./guide/api/skills', window.document.baseURI).toString()
      } catch {
        return '/guide/api/skills'
      }
    }

    function isGuideSession(ctx, sessionId) {
      try {
        const address = ctx.sessions?.subagentAddress?.(sessionId)
        if (address === undefined) return false
        const summary = ctx.sessions?.list?.getSnapshot?.()?.byId?.[sessionId]
        const subagent = summary?.projections?.values?.subagent
        if (subagent?.mode === 'one-shot') return false
        if (typeof subagent?.label === 'string' && subagent.label.startsWith('指导: ')) return true
        // Legacy/renamed summaries: the panel pins this prefix, but a user
        // rename can remove it; the durable descriptor label above is primary.
        return address.mode === 'continuable'
          && typeof summary?.displayTitle === 'string' && summary.displayTitle.startsWith('指导: ')
      } catch {
        return false
      }
    }

    /** Session-addressed skill catalog through the Host's read-only route. */
    function skillEntry(ctx, sessionId) {
      const existing = skillCache.get(sessionId)
      if (existing !== undefined) return existing
      const promise = (async () => {
        const address = ctx.sessions?.subagentAddress?.(sessionId)
        if (address === undefined) return []
        const response = await fetch(guideSkillsUrl(), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId: address.parentSessionId, childId: sessionId }),
          signal: AbortSignal.timeout(5000),
        })
        if (!response.ok) return []
        const body = await response.json().catch(() => null)
        return body?.ok === true && Array.isArray(body.value?.skills) ? body.value.skills : []
      })()
      const entry = { promise, settled: undefined }
      promise.then(value => { entry.settled = value }, () => { skillCache.delete(sessionId) })
      skillCache.set(sessionId, entry)
      return entry
    }

    const source = {
      trigger: '/',
      name: 'guide',
      order: 1,
      showGroupTitle: true,
      warm(session) {
        try {
          if (isGuideSession(source.ctx, session.sessionId)) void skillEntry(source.ctx, session.sessionId).promise
        } catch {}
      },
      async candidates(session, req) {
        const ctx = source.ctx
        if (!isGuideSession(ctx, session.sessionId)) return []
        const query = req.query.trim()
        const rows = []

        if ('guide-mode'.startsWith(query) || query === '') {
          rows.push({
            name: 'guide-mode',
            label: '/guide-mode',
            description: '切换指导模式 / 授权工作项（discuss / plan W1 / execute W1 …）',
            value: 'command',
            section: '指导指令',
          })
        }
        if (query.startsWith('guide-mode')) return rows
        const entry = skillEntry(ctx, session.sessionId)
        let skills = entry.settled
        if (skills === undefined) {
          try { skills = await entry.promise } catch { skills = [] }
        }
        for (const skill of skills) {
          if (!skill.name.startsWith(query)) continue
          rows.push({
            name: skill.name,
            label: `/${skill.name}`,
            description: skill.description,
            value: `skill:${skill.name}`,
            section: '技能',
          })
        }
        return rows
      },
      onPick(pick) {
        const value = pick.candidate.value
        if (typeof value === 'string' && value.startsWith('skill:')) {
          return { text: `/${value.slice('skill:'.length)} ` }
        }
        if (typeof value === 'string' && value.startsWith('command:')) {
          return { text: `/guide-mode ${value.slice('command:'.length)} ` }
        }
        return { text: '/guide-mode ' }
      },
      async matchEnter(session, line, signal, envelope) {
        const ctx = source.ctx
        const text = line.trim()
        if (!isGuideSession(ctx, session.sessionId) || !COMMAND_LINE.test(text)) return undefined
        if (envelope?.attachments > 0) throw new Error('指导指令不能在带附件的草稿上执行；请先移除附件')
        const address = ctx.sessions?.subagentAddress?.(session.sessionId)
        if (address === undefined) throw new Error('指导命令无法定位父会话；请重新打开这个指导对话后再试')
        const response = await fetch(guideRouteUrl(), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId: address.parentSessionId, childId: session.sessionId, line: text }),
          signal,
        })
        const body = await response.json().catch(() => null)
        if (!response.ok || body?.ok !== true) {
          throw new Error(body?.error?.message ?? body?.message ?? '指导命令没有送达宿主；命令未执行，请重试')
        }
        // 'handled' does not clear the composer; native command sources
        // consume the exact draft through the session-scoped input face.
        try {
          const scope = ctx.sessions?.scope?.(session.sessionId)
          scope?.bail?.(scope, 'slash/input-consume-token', {
            guard: { kind: 'bare-token', token: text },
          })
        } catch {}
        return 'handled'
      },
    }

    function guideSkillsUrl() {
      try {
        return new URL('./guide/api/skills', window.document.baseURI).toString()
      } catch {
        return '/guide/api/skills'
      }
    }

    function guideApiUrl(method) {
      try {
        return new URL(`./guide/api/${method}`, window.document.baseURI).toString()
      } catch {
        return `/guide/api/${method}`
      }
    }

    async function guidePost(method, payload, signal) {
      const response = await fetch(guideApiUrl(method), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        const message = typeof body?.error?.message === 'string' ? body.error.message : `HTTP ${response.status}`
        throw new Error(message)
      }
      return body?.value
    }

    const GUIDE_LEVELS = {
      1: { rgb: '100 116 139', label: '纯指导' },
      2: { rgb: '37 99 235', label: '委托规划' },
      3: { rgb: '124 58 237', label: '委托验证' },
      4: { rgb: '217 119 6', label: '委托执行' },
    }

    function guideLevelStyle(level) {
      const value = GUIDE_LEVELS[level] ?? GUIDE_LEVELS[1]
      const rgb = value.rgb
      return {
        rgb,
        label: value.label,
        background: `color-mix(in srgb, rgb(${rgb}) 8%, var(--dsw-alias-bg-l1, #ffffff))`,
        borderColor: `color-mix(in srgb, rgb(${rgb}) 42%, var(--dsw-alias-border-l2, #cbd5e1))`,
        badgeBackground: `color-mix(in srgb, rgb(${rgb}) 8%, var(--dsw-alias-bg-l1, #ffffff))`,
        badgeColor: `color-mix(in srgb, rgb(${rgb}) 65%, var(--dsw-alias-label-primary, #1f2937))`,
        accent: `rgb(${rgb})`,
      }
    }

    function GuideQuestionOverlay(props) {
      const h = React.createElement
      const { ctx, sessionId, useSessions } = props
      const [question, setQuestion] = React.useState(null)
      const [runtime, setRuntime] = React.useState(null)
      const [hiddenId, setHiddenId] = React.useState('')
      const [selected, setSelected] = React.useState('')
      const [custom, setCustom] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [note, setNote] = React.useState('')

      // The dock is session-scoped, so sessionId is the guide child. The parent
      // id comes from the durable subagent address; useSessions is a fallback
      // for the first frame after a cold start.
      const parentFromList = typeof useSessions === 'function'
        ? useSessions(state => state?.byId?.[sessionId]?.parentId)
        : undefined
      let address
      try { address = ctx.sessions?.subagentAddress?.(sessionId) } catch { address = undefined }
      let guideIdentity = false
      try { guideIdentity = isGuideSession(ctx, sessionId) } catch { guideIdentity = false }
      const parentSessionId = address?.parentSessionId ?? parentFromList
      const guide = parentSessionId !== undefined && parentSessionId !== null
        && (guideIdentity || parentFromList !== undefined)

      React.useEffect(() => {
        if (!guide || parentSessionId === undefined || parentSessionId === null) return undefined
        let cancelled = false
        const controller = new AbortController()
        const load = async () => {
          try {
            const value = await guidePost('question', {
              sessionId: parentSessionId,
              childIds: [sessionId],
              strict: true,
            }, controller.signal)
            if (!cancelled) setQuestion(value?.question ?? null)
          } catch (error) {
            if (!cancelled && error?.name !== 'AbortError') setNote(String(error?.message ?? error))
          }
        }
        void load()
        const timer = setInterval(() => { void load() }, 1000)
        return () => {
          cancelled = true
          controller.abort()
          clearInterval(timer)
        }
      }, [ctx, guide, parentSessionId, sessionId])

      React.useEffect(() => {
        if (!guide || parentSessionId === undefined || parentSessionId === null) return undefined
        let cancelled = false
        const controller = new AbortController()
        const load = async () => {
          try {
            const value = await guidePost('runtime', {
              sessionId: parentSessionId,
              childIds: [sessionId],
            }, controller.signal)
            if (!cancelled) setRuntime(value?.runtimes?.[sessionId] ?? null)
          } catch {}
        }
        void load()
        const timer = setInterval(() => { void load() }, 2500)
        return () => {
          cancelled = true
          controller.abort()
          clearInterval(timer)
        }
      }, [ctx, guide, parentSessionId, sessionId])

      React.useEffect(() => {
        setSelected('')
        setCustom('')
        setNote('')
      }, [question?.questionId])

      const submit = async (action, choiceId = null, customText = null) => {
        if (question === null || busy) return
        setBusy(true)
        setNote('')
        try {
          const value = await guidePost('answer', {
            sessionId: parentSessionId,
            childId: sessionId,
            questionId: question.questionId,
            action,
            choiceId,
            customText,
          })
          if (value?.ok !== true) {
            setNote(value?.code === 'GUIDE_ASK_STALE'
              ? '这个问题已结束或已被回答。'
              : value?.code === 'GUIDE_ASK_SKIP_CHECKPOINT'
                ? '检查点不能跳过；请选择继续、先讨论，或暂停并说明。'
                : value?.code === 'GUIDE_ASK_PAUSE_NOT_CHECKPOINT'
                  ? '只有执行检查点可以暂停并说明。'
                  : '提交失败，请重试。')
            return
          }
          setHiddenId(question.questionId)
          setQuestion(null)
          setNote(action === 'pause' ? '已暂停执行；请查看指导的说明。'
            : action === 'skip' ? '已跳过；指导会继续，不再追问。' : '')
        } catch (error) {
          setNote(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }

      const answerWithSelection = () => {
        const text = custom.trim()
        if (selected !== '') void submit('answer', selected, null)
        else if (text !== '') void submit('answer', null, text)
        else setNote('请选择或输入答案。')
      }

      if (!guide || question === null || hiddenId === question.questionId) return null
      const checkpoint = question.kind === 'checkpoint'
      const level = runtime?.level ?? 1
      const levelStyle = guideLevelStyle(level)
      const card = {
        background: levelStyle.background,
        border: `1px solid ${levelStyle.borderColor}`,
        borderLeft: level === 4 ? `3px solid ${levelStyle.accent}` : undefined,
        borderRadius: 16,
        boxShadow: 'var(--dsw-elevation-prominent, 0 18px 40px rgba(15, 23, 42, 0.22))',
        padding: '16px 18px 14px',
        color: 'var(--dsw-alias-label-primary, #1f2937)',
        font: 'inherit',
        pointerEvents: 'auto',
        width: 'min(620px, 100%)',
        maxHeight: 'min(50vh, 520px)',
        overflow: 'auto',
      }
      const wrap = {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 4,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 100,
        fontFamily: 'var(--dsw-font-family, system-ui, sans-serif)',
      }
      const header = { display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 8 }
      const eyebrow = { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary, #6b7280)' }
      const badge = {
        display: 'inline-block', marginTop: 4, padding: '1px 8px', borderRadius: 999,
        fontSize: 11, lineHeight: '18px', color: levelStyle.badgeColor,
        background: levelStyle.badgeBackground,
        border: `1px solid ${levelStyle.borderColor}`,
      }
      const close = {
        marginLeft: 'auto', border: 0, background: 'transparent', cursor: 'pointer',
        color: 'var(--dsw-alias-label-secondary, #6b7280)', fontSize: 18, lineHeight: '24px',
        padding: 0, width: 28, height: 28,
      }
      const title = { margin: '2px 0 12px', fontSize: 16, lineHeight: '24px', fontWeight: 600, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }
      const option = {
        width: '100%', display: 'flex', alignItems: 'flex-start', gap: 9, textAlign: 'left',
        margin: '0 0 7px', padding: '9px 10px', borderRadius: 9, cursor: 'pointer',
        border: '1px solid ' + (selected === '' ? 'transparent' : levelStyle.borderColor),
        background: selected === '' ? 'color-mix(in srgb, var(--dsw-alias-bg-l2, #f3f4f6) 72%, transparent)' : levelStyle.badgeBackground,
        color: 'var(--dsw-alias-label-primary, #1f2937)', font: 'inherit',
      }
      const number = {
        flex: '0 0 20px', width: 20, height: 20, borderRadius: 5, textAlign: 'center',
        lineHeight: '20px', fontSize: 12, color: 'var(--dsw-alias-label-secondary, #6b7280)',
        background: 'var(--dsw-alias-bg-l1, #fff)', border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)',
      }
      const customStyle = {
        boxSizing: 'border-box', width: '100%', minHeight: 38, resize: 'vertical',
        marginTop: 4, padding: '8px 10px', borderRadius: 9,
        border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)',
        background: 'var(--dsw-alias-bg-l1, #fff)', color: 'var(--dsw-alias-label-primary, #1f2937)',
        font: 'inherit', fontSize: 13,
      }
      const helper = { margin: '8px 0 10px', fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary, #6b7280)' }
      const footer = {
        display: 'flex', alignItems: 'center', gap: 8, marginTop: 4,
        position: 'sticky', bottom: 0, zIndex: 1,
        paddingTop: 8,
        background: levelStyle.background,
      }
      const secondary = {
        border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)', background: 'transparent',
        color: 'var(--dsw-alias-label-primary, #1f2937)', borderRadius: 8, padding: '6px 12px',
        cursor: busy ? 'default' : 'pointer', font: 'inherit', fontSize: 13,
      }
      const primary = {
        marginLeft: 'auto', border: 0, borderRadius: 8, padding: '6px 14px',
        background: levelStyle.accent, color: '#fff', cursor: busy || (selected === '' && custom.trim() === '') ? 'default' : 'pointer',
        opacity: busy || (selected === '' && custom.trim() === '') ? 0.55 : 1, font: 'inherit', fontSize: 13,
      }
      const content = React.createElement('div', { style: wrap, 'data-guide-question-overlay': true },
        React.createElement('section', { style: card, role: 'dialog', 'aria-label': checkpoint ? '执行检查点' : '决策问题' },
          React.createElement('div', { style: header },
            React.createElement('div', null,
              React.createElement('div', { style: eyebrow }, checkpoint ? '执行检查点' : '决策'),
              React.createElement('span', { style: badge, 'data-guide-level': level }, levelStyle.label),
            ),
            React.createElement('button', {
              type: 'button', style: close, disabled: busy,
              title: '收起，稍后回答', 'aria-label': '收起，稍后回答',
              onClick: () => { setHiddenId(question.questionId); setNote('') },
            }, '×'),
          ),
          React.createElement('p', { style: checkpoint ? { ...title, maxHeight: '20vh', overflowY: 'auto', fontSize: 14, lineHeight: '20px' } : title }, question.question),
          h('div', { style: checkpoint ? { display:'flex', gap:6, position:'sticky', bottom:46, background:levelStyle.background, zIndex:1 } : { marginBottom: 8 } },
            (Array.isArray(question.options) ? question.options : []).map((item, index) => h('button', {
              key: item.id,
              type: 'button',
              style: { ...option, ...(checkpoint ? { flex:1, minWidth:0, padding:6, gap:3, justifyContent:'center' } : {}),
                ...(selected === item.id ? { outline:'2px solid ' + levelStyle.accent } : { background:'transparent' }) },
              disabled: busy,
              'aria-pressed': selected === item.id,
              'data-guide-ask-option': item.id,
              onClick: () => { setSelected(item.id); setCustom('') },
            },
            h('span', { style: number }, String(index + 1)),
            h('span', null,
              h('span', { style: { fontWeight: 500 } }, item.label),
              item.description && !checkpoint ? h('span', { style: { display: 'block', marginTop: 2, fontSize: 12, color: 'var(--dsw-alias-label-secondary, #6b7280)' } }, item.description) : null,
            ))),
          ),
          question.allowCustom === true
            ? h('textarea', {
              style: customStyle,
              value: custom,
              placeholder: '其他（自己写）',
              disabled: busy,
              onChange: event => { setCustom(event.target.value); setSelected('') },
            })
            : null,
          h('p', { style: helper }, checkpoint
            ? '继续仅限清单内操作。先讨论会停止本轮执行，原委托仍在。要彻底停止，请在指导面板点「收回授权」。'
            : '跳过不会产生授权；指导会继续当前讨论，不再追问。'),
          h('div', { style: footer },
            h('button', {
              type: 'button', style: secondary, disabled: busy,
              onClick: () => { void submit(checkpoint ? 'pause' : 'skip') },
            }, checkpoint ? '暂停并说明' : '跳过'),
            h('button', { type: 'button', style: primary, disabled: busy || (selected === '' && custom.trim() === ''), onClick: answerWithSelection }, '提交'),
          ),
          note !== '' ? h('p', { style: { ...helper, marginBottom: 0 }, role: 'status' }, note) : null,
        ),
      )
      return content
    }

    return {
      name: 'guide-command-feedback',
      inject: ['uiConversation', 'slots', 'inputTriggers', 'sessions'],
      apply(ctx) {
        ctx.uiConversation.events.register(definition)
        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node', key: kind,
        }, GuideCommandHistory))
        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay', id: 'guide-question-overlay', order: 50,
        }, props => React.createElement(GuideQuestionOverlay, { ...props, ctx })))
        source.ctx = ctx

        if (typeof ctx.inputTriggers?.registerSource === 'function') {
          const register = () => ctx.inputTriggers.registerSource(source)
          if (typeof ctx.effect === 'function') ctx.effect(register)
          else register()
        }
      },
    }
  },
})
