// Browser entry for dsh-tree-plan: a read-only "Tree Plan" tab in the right
// sidebar. It shows (1) what the plugin injects into the agent context — the
// fixed system-prompt protocol and the tool-result view — (2) the full tree in
// human-readable form, and (3) the book trees. It reads the plugin's
// authoritative per-session state from GET /tree-plan/state, never the chat
// transcript. Every block is collapsible; open blocks share the available
// height equally and are capped by their content height.

window.__ModuleLoader__.load({
  id: 'dsh-tree-plan',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const exports = {};

    const KIND = 'tree-plan';
    const KEY = 'tree-plan-panel';
    const TITLE = 'Tree Plan';
    const SLOT_BODY = 'sidebar.right.pane.tab';
    const SLOT_TITLE = 'sidebar.right.pane.tab.title';

    const LABELS = {
      zh: {
        agent: 'Agent 视角',
        user: '用户视角',
        protocol: '① 系统提示注入 · 每轮固定',
        tool: '② 工具结果注入 · 尾部追加',
        full: '完整树',
        books: '可载入的书',
        empty: '这个会话还没有计划。先调用 plan_status。',
        loading: '加载中…',
        error: '计划不可用：',
        chars: '字符',
        expand: '展开',
        collapse: '收起',
      },
      en: {
        agent: 'Agent view',
        user: 'User view',
        protocol: '① System prompt injection · fixed per turn',
        tool: '② Tool-result injection · appended at the tail',
        full: 'Full tree',
        books: 'Book trees',
        empty: 'No plan for this session yet. Call plan_status first.',
        loading: 'Loading plan…',
        error: 'Tree plan unavailable: ',
        chars: 'chars',
        expand: 'expand',
        collapse: 'collapse',
      },
    };

    const STORE_LANG = 'tree-plan:lang';
    const STORE_OPEN = 'tree-plan:open';

    function readStore(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    }

    function writeStore(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Ignore storage failures (private mode, quota).
      }
    }

    const FONT = 'var(--dsl-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)';
    const STYLE = {
      root: {
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        gap: '6px',
        padding: '10px 12px',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '12px',
      },
      header: { display: 'flex', alignItems: 'center', gap: '8px', flex: '0 0 auto' },
      title: { fontWeight: 600, fontSize: '13px', marginRight: 'auto' },
      button: {
        font: 'inherit',
        fontSize: '11px',
        border: '1px solid var(--dsw-alias-border-secondary, #8884)',
        background: 'transparent',
        color: 'inherit',
        borderRadius: '4px',
        padding: '1px 6px',
        cursor: 'pointer',
        opacity: 0.7,
        flex: '0 0 auto',
      },
      buttonActive: { opacity: 1, fontWeight: 600 },
      section: { display: 'flex', flexDirection: 'column', minHeight: 0, gap: '3px' },
      sectionTitle: {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        flex: '0 0 auto',
        opacity: 0.7,
        fontSize: '11px',
      },
      pre: {
        flex: '1 1 auto',
        minHeight: 0,
        margin: 0,
        padding: '6px 8px',
        overflow: 'auto',
        fontFamily: FONT,
        fontSize: '11.5px',
        lineHeight: '1.5',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        background: 'var(--dsw-alias-surface-raised, #0001)',
        border: '1px solid var(--dsw-alias-border-secondary, #8882)',
        borderRadius: '4px',
      },
      meta: { fontFamily: FONT, fontSize: '11px', opacity: 0.8, whiteSpace: 'pre-wrap' },
    };

    function usePlanState(sessionId, lang) {
      const [snapshot, setSnapshot] = React.useState({ phase: 'loading' });
      React.useEffect(() => {
        let alive = true;
        const read = async () => {
          try {
            const response = await fetch(
              `/tree-plan/state?session=${encodeURIComponent(sessionId)}&lang=${encodeURIComponent(lang)}`,
              { headers: { accept: 'application/json' } },
            );
            if (!response.ok) {
              const body = await response.json().catch(() => null);
              if (alive) setSnapshot({ phase: 'empty', message: body?.message ?? `HTTP ${response.status}` });
              return;
            }
            const data = await response.json();
            if (alive) setSnapshot({ phase: 'ready', data });
          } catch (error) {
            if (alive) setSnapshot({ phase: 'error', message: String(error?.message ?? error) });
          }
        };
        if (document.visibilityState === 'visible') read();
        let timer = null;
        const stop = () => {
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
        };
        const start = () => {
          if (timer !== null) return;
          read();
          timer = setInterval(read, 2000);
        };
        const onVisibility = () => {
          if (document.visibilityState === 'visible') start();
          else stop();
        };
        document.addEventListener('visibilitychange', onVisibility);
        start();
        return () => {
          alive = false;
          stop();
          document.removeEventListener('visibilitychange', onVisibility);
        };
      }, [sessionId, lang]);
      return snapshot;
    }

    // Each block's max height is its content height. Open blocks split the
    // sidebar equally, but never beyond their max; leftover space is
    // redistributed by flexbox to the blocks that still have room.
    function Section({ label, hint, open, onToggle, text }) {
      const bodyRef = React.useRef(null);
      const titleRef = React.useRef(null);
      const [contentHeight, setContentHeight] = React.useState(null);
      const [titleHeight, setTitleHeight] = React.useState(null);
      React.useEffect(() => {
        if (!open) {
          setContentHeight(null);
          setTitleHeight(null);
          return undefined;
        }
        const body = bodyRef.current;
        const title = titleRef.current;
        if (body === null || title === null) return undefined;
        let frame = 0;
        const measure = () => {
          setContentHeight(body.offsetHeight);
          setTitleHeight(title.offsetHeight);
        };
        const schedule = () => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(measure);
        };
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
        if (observer !== null) {
          observer.observe(body);
          observer.observe(title);
        }
        window.addEventListener('resize', schedule);
        return () => {
          cancelAnimationFrame(frame);
          if (observer !== null) observer.disconnect();
          window.removeEventListener('resize', schedule);
        };
      }, [open, text]);
      // content height + title line + 3px gap + 6px*2 pre padding + 1px*2 border
      const cap =
        contentHeight === null
          ? null
          : contentHeight + (titleHeight === null ? 17 : titleHeight) + 3 + 12 + 2;
      return h(
        'div',
        {
          style: open
            ? {
                ...STYLE.section,
                flex: '1 1 0',
                minHeight: 0,
                maxHeight: cap === null ? undefined : `${cap}px`,
              }
            : { ...STYLE.section, flex: '0 0 auto' },
        },
        h(
          'div',
          { style: STYLE.sectionTitle, ref: titleRef },
          h('span', null, label),
          hint ? h('span', { style: { opacity: 0.6 } }, hint) : null,
          h(
            'button',
            { type: 'button', style: STYLE.button, onClick: onToggle },
            open ? '收起' : '展开',
          ),
        ),
        open
          ? h('pre', { style: STYLE.pre }, h('div', { ref: bodyRef, style: { height: 'auto' } }, text))
          : null,
      );
    }

    function Panel({ sessionId }) {
      const [lang, setLang] = React.useState(() => {
        const saved = readStore(STORE_LANG, 'zh');
        return saved === 'en' || saved === 'zh' ? saved : 'zh';
      });
      const [open, setOpen] = React.useState(() => {
        const base = { full: true, protocol: false, tool: true, books: false };
        const saved = readStore(STORE_OPEN, null);
        return saved !== null && typeof saved === 'object' ? { ...base, ...saved } : base;
      });
      React.useEffect(() => {
        writeStore(STORE_LANG, lang);
      }, [lang]);
      React.useEffect(() => {
        writeStore(STORE_OPEN, open);
      }, [open]);
      const snapshot = usePlanState(sessionId, lang);
      const L = LABELS[lang];
      const flip = (key) => setOpen((value) => ({ ...value, [key]: !value[key] }));
      const toggle = h(
        'div',
        { style: { display: 'flex', gap: '4px' } },
        ['zh', 'en'].map((code) =>
          h(
            'button',
            {
              key: code,
              style: { ...STYLE.button, ...(lang === code ? STYLE.buttonActive : {}) },
              onClick: () => setLang(code),
              type: 'button',
            },
            code === 'zh' ? '中' : 'EN',
          ),
        ),
      );

      const header = (extra) =>
        h(
          'div',
          { style: STYLE.header },
          h('div', { style: STYLE.title }, TITLE),
          extra ? h('span', { style: { ...STYLE.meta, opacity: 0.55 } }, extra) : null,
          toggle,
        );

      if (snapshot.phase === 'loading') {
        return h('div', { style: STYLE.root }, header(null), h('pre', { style: STYLE.pre }, L.loading));
      }
      if (snapshot.phase === 'empty') {
        return h('div', { style: STYLE.root }, header(null), h('pre', { style: STYLE.pre }, snapshot.message ?? L.empty));
      }
      if (snapshot.phase === 'error') {
        return h(
          'div',
          { style: STYLE.root },
          header(null),
          h('pre', { style: STYLE.pre }, `${L.error}${snapshot.message}`),
        );
      }

      const state = snapshot.data;
      const progress = state.progress;
      const progressText = progress
        ? `current ${progress.current.done}/${progress.current.total}` +
          (progress.parent && progress.parent.total > 0 ? ` · parent ${progress.parent.done}/${progress.parent.total}` : '')
        : null;
      const meta = [state.treeName, `rev ${state.rev}`,
        state.active ? `active ${state.active}` : null, progressText, `agent ${state.agentLang}`, `view ${state.lang}`].filter(Boolean).join(' · ');
      const nextLine = state.next && state.next.hint
        ? h('div', { style: { ...STYLE.meta, opacity: 0.6, flex: '0 0 auto' } }, `next: ${state.next.hint}`)
        : null;
      const treeBody = state.treeText;
      return h(
        'div',
        { style: STYLE.root },
        header(meta),
        nextLine,
        h(Section, {
          label: L.full,
          hint: `${treeBody.length} ${L.chars}`,
          open: open.full,
          onToggle: () => flip('full'),
          text: treeBody,
        }),
        h(Section, {
          label: L.protocol,
          hint: `${state.chars.protocol} ${L.chars}`,
          open: open.protocol,
          onToggle: () => flip('protocol'),
          text: state.protocol,
        }),
        h(Section, {
          label: L.tool,
          hint: `${state.chars.view} ${L.chars}`,
          open: open.tool,
          onToggle: () => flip('tool'),
          text: state.view,
        }),
        h(Section, {
          label: L.books,
          hint: String(state.books.length),
          open: open.books,
          onToggle: () => flip('books'),
          text: state.books.join(', '),
        }),
      );
    }

    function TabTitle() {
      return h('span', null, TITLE);
    }

    function apply(ctx) {
      ctx.effect(
        () =>
          ctx.sidebarRightTabs.register({
            id: KEY,
            kind: KIND,
            title: () => TITLE,
            guide: [
              {
                id: 'open',
                order: 30,
                title: () => TITLE,
                description: () => '执行计划：注入的上下文、树、游标与可载入的书',
              },
            ],
          }),
        'tree-plan: sidebar tab kind',
      );
      ctx.effect(
        () =>
          ctx.slots.inject(SLOT_BODY, () =>
            ctx.slots.register(
              { name: SLOT_BODY, key: KEY, inject: (sessionId) => ({ sessionId }) },
              Panel,
            ),
          ),
        'tree-plan: sidebar tab body',
      );
      ctx.effect(
        () =>
          ctx.slots.inject(SLOT_TITLE, () =>
            ctx.slots.register({ name: SLOT_TITLE, key: KEY }, TabTitle),
          ),
        'tree-plan: sidebar tab title',
      );
    }

    exports.apply = apply;
    exports.inject = ['sidebarRightTabs', 'slots'];
    return exports;
  },
});
