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
        React.createElement('p', { style: { margin: '4px 0 0' } }, '下方显示你发送的指令及处理结果。plan / execute 只切换权限；附带任务文字或另发消息后，模型才会开始回复。'))
    }
    return {
      name: 'guide-command-feedback', inject: ['uiConversation', 'slots'],
      apply(ctx) {
        ctx.uiConversation.events.register(definition)
        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node', key: kind,
        }, GuideCommandHistory))
      },
    }
  },
})
