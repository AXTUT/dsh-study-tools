/**
 * Client 半边：把模型输出的 ```ds_tools 块渲染成可作答的卡片，
 * 提供会话独立的答题、代码编辑与要求栏。公式输入由独立插件提供。
 *
 * 浏览器里没有 JSX 和打包工具，全部用 React.createElement 手写。
 */
window.__ModuleLoader__.load({
  id: 'dsh-study-tools',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { useState, useMemo, useCallback, useEffect, useRef, useLayoutEffect, useSyncExternalStore } = React
    const quizStyles = /* QUIZ_STYLES */ ''

    function createComponents(){
    const OK = 'var(--dsw-alias-state-business-primary, #16a34a)'
    const BAD = 'var(--dsw-alias-state-error-primary, #dc2626)'
    const THIN = 'var(--dsw-alias-border-l2, rgba(0,0,0,.12))'
    const TEXT = 'var(--dsw-alias-label-primary, #1f2328)'
    const SOFT = 'var(--dsw-alias-label-secondary, #57606a)'
    const FAINT = 'var(--dsw-alias-label-tertiary, #8c959f)'
    const CARD = 'var(--dsw-alias-bg-layer-1, rgba(0,0,0,.02))'
    const CODE_BG = 'var(--dsw-alias-markdown-code-block, rgba(0,0,0,.06))'

    /* ------------------------------------------------------------------ *
     * 1. 输入文本 → LaTeX（从 input-math.js 移植，去掉符号面板）
     * ------------------------------------------------------------------ */

    const LATEX_WORDS = new Set((
      'frac dfrac tfrac cfrac sqrt sum prod int iint oint lim log ln exp sin cos tan cot sec csc '
      + 'arcsin arccos arctan sinh cosh tanh max min sup inf '
      + 'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu '
      + 'nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega '
      + 'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega '
      + 'times div cdot cdots ldots dots pm mp le leq ge geq ne neq approx sim simeq equiv cong propto '
      + 'partial nabla infty in setminus cup cap subset supset subseteq supseteq emptyset '
      + 'to rightarrow leftarrow Rightarrow Leftarrow leftrightarrow mapsto '
      + 'left right big Big bigl bigr langle rangle lvert rvert lfloor rfloor lceil rceil '
      + 'text textbf textit mathrm mathbf mathit mathbb mathcal operatorname '
      + 'bar overline underline hat widehat vec dot ddot tilde widetilde '
      + 'quad qquad hspace vspace '
      + 'begin end over choose binom pmod bmod '
      + 'deg angle triangle perp parallel mid forall exists neg land lor implies iff '
      + 'prime circ bullet star ast '
    ).split(/\s+/).filter(Boolean))

    /** 把被 JSON 当成合法转义的 LaTeX 命令（\frac 的 \f、\theta 的 \t）补成双反斜杠。 */
    function escapeLatexCommands(text) {
      return text.replace(/(?<!\\)\\([A-Za-z]{2,20}|[,;:!])/g, (match, name) => (
        name.length === 1 || LATEX_WORDS.has(name) ? `\\\\${name}` : match
      ))
    }

    function repairJson(text) {
      const out = text.replace(/\\(?![\\"/bfnrtu])/g, '\\\\')
      return escapeLatexCommands(out)
    }

    function countControl(value) {
      let count = 0
      const walk = (node) => {
        if (typeof node === 'string') {
          for (const ch of node) if (ch.charCodeAt(0) < 32) count += 1
          return
        }
        if (Array.isArray(node)) {
          for (const item of node) walk(item)
          return
        }
        if (node !== null && typeof node === 'object') {
          for (const key of Object.keys(node)) walk(node[key])
        }
      }
      walk(value)
      return count
    }

    function tryParse(text) {
      try {
        const parsed = JSON.parse(text)
        if (Array.isArray(parsed)) return parsed
        if (parsed && Array.isArray(parsed.ds_tools)) return parsed.ds_tools
        if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') return [parsed]
      } catch {
        // 交给修版重试
      }
      return null
    }

    /**
     * 解析 ds_tools 块。JSON.parse 会把 "\frac" 吃成换页符，所以只要结果里
     * 出现控制字符，就改用转义修版再 parse 一次。
     */
    function parseTools(code) {
      const body = String(code ?? '').trim()
      if (body === '') return null
      const plain = tryParse(body)
      if (plain !== null && countControl(plain) === 0) return plain
      const repaired = tryParse(repairJson(body))
      if (repaired !== null && (plain === null || countControl(repaired) < countControl(plain))) return repaired
      return plain
    }

    /* ------------------------------------------------------------------ *
     * 3. 富文本（题干/选项/解析）
     * ------------------------------------------------------------------ */

    const RichText = React.memo(function RichText({ value, style }) {
      return h('span', {
        onDoubleClick: event => {
          const code = event.target.closest('pre,code')
          if (code) navigator.clipboard.writeText(code.textContent).catch(() => {})
        },
        dangerouslySetInnerHTML: { __html: runtime.DSWTQuizText.html(value, style) },
      })
    })

    function renderRich(value,style,key){
      return h(RichText, { key, value: String(value ?? ''), style })
    }

    /* ------------------------------------------------------------------ *
     * 3.5 LaTeX → MathML（Chromium 原生渲染，不依赖 KaTeX）
     * ------------------------------------------------------------------ */

    const cardStyle = {
      marginTop: '10px',
      padding: '14px 16px',
      border: `1px solid ${THIN}`,
      borderRadius: '12px',
      background: CARD,
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }

    const buttonStyle = (active, positive) => ({
      padding: '8px 14px',
      borderRadius: '8px',
      border: `1px solid ${active ? (positive ? OK : 'var(--dsw-alias-label-secondary, #57606a)') : THIN}`,
      background: active ? (positive ? 'rgba(22,163,74,.10)' : 'var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05))') : 'transparent',
      color: TEXT,
      cursor: 'pointer',
      font: 'inherit',
      textAlign: 'left',
    })

    function Badge({ tone, children }) {
      return h(
        'span',
        {
          style: {
            fontSize: '12px',
            fontWeight: 600,
            color: tone === 'ok' ? OK : tone === 'bad' ? BAD : SOFT,
            background: tone === 'ok' ? 'rgba(22,163,74,.10)' : tone === 'bad' ? 'rgba(220,38,38,.10)' : 'transparent',
            borderRadius: '999px',
            padding: '1px 8px',
            whiteSpace: 'nowrap',
          },
        },
        children,
      )
    }

    function StarButton({ on, onClick }) {
      return h(
        'button',
        {
          type: 'button',
          onClick,
          title: on ? '取消收藏' : '收藏这题',
          'aria-pressed': on ? 'true' : 'false',
          className: 'dsh-study-star',
        },
        on ? '★' : '☆',
      )
    }

    function externalImageUrl(value) {
      if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return null
      try {
        const url = new URL(value)
        return url.protocol === 'https:' && !url.username && !url.password ? url : null
      } catch { return null }
    }

    function openExternalMedia(href) {
      window.open(href, '_blank', 'noopener,noreferrer')
    }

    function RemoteImage({ url, alt }) {
      const [state, setState] = useState('idle')
      return h('div', { style: { display: 'grid', gap: '6px', margin: '8px 0' } },
        h('div', { style: { color: SOFT, fontSize: '13px', overflowWrap: 'anywhere' } },
          '外部图片：', h('bdi', null, url.host), alt ? ` · ${alt}` : ''),
        state === 'visible'
          ? h('img', {
              src: url.href,
              alt,
              referrerPolicy: 'no-referrer',
              onError: () => setState('failed'),
              style: { maxWidth: '100%', borderRadius: '8px', border: `1px solid ${THIN}` },
            })
          : h('button', { type: 'button', style: buttonStyle(false), onClick: () => setState('visible') },
              state === 'failed' ? '重试加载这张图片' : '加载这张图片'),
        state === 'failed' ? h('div', { role: 'status', style: { color: SOFT } }, '图片加载失败；也可以在浏览器打开原图。') : null,
        h('button', { type: 'button', style: buttonStyle(false), onClick: () => openExternalMedia(url.href) }, '在浏览器打开原图'),
      )
    }

    function MediaBox({ descriptor }) {
      if (descriptor === null || typeof descriptor !== 'object') return null
      const url = externalImageUrl(descriptor.url)
      if (url) {
        // Consent belongs only to this rendered item and URL, not a whole card or session.
        return h(RemoteImage, { key: url.href, url, alt: String(descriptor.alt ?? '') })
      }
      if (typeof descriptor.prompt === 'string' && descriptor.prompt.trim() !== '') {
        return h(
          'div',
          {
            style: {
              border: `1px dashed ${THIN}`,
              borderRadius: '8px',
              padding: '10px 12px',
              color: FAINT,
              fontSize: '13px',
              lineHeight: 1.6,
            },
          },
          h('div', { style: { fontWeight: 600, marginBottom: '2px' } }, '画面描述（本发行未启用生图）'),
          descriptor.prompt,
        )
      }
      return descriptor.url != null ? h('span', { style: { color: SOFT } }, '图片地址不是有效的 HTTPS 链接。') : null
    }

    /* ------------------------------------------------------------------ *
     * 5. 题库：共享状态仓（行内卡片与右侧抽屉读同一份）
     * ------------------------------------------------------------------ */

    const BOOKMARK_KEY = 'dsh-quiz-bookmarks-v1'
    const EMPTY_ANSWER = { picked: -1, filled: '', fillResult: null, loose: null }

    function loadBookmarks() {
      try {
        const raw = window.localStorage.getItem(BOOKMARK_KEY)
        const parsed = raw === null ? null : JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        return parsed.filter((item) => item !== null && typeof item === 'object')
      } catch (error) {
        return []
      }
    }

    function saveBookmarks(list) {
      try {
        window.localStorage.setItem(BOOKMARK_KEY, JSON.stringify(list.slice(-240)))
      } catch (error) {
        // 隐私模式或配额不足时放弃持久化，不影响本次答题
      }
    }

    function textHash(text) {
      let hash = 0
      const source = String(text ?? '')
      for (let index = 0; index < source.length; index += 1) hash = (hash * 31 + source.charCodeAt(index)) | 0
      return (hash >>> 0).toString(36)
    }

    function createQuizState() {
      return {
        batches: [],
        states: {},
        reports: {},
        autoReview: {},
        bookmarks: loadBookmarks(),
        openId: null,
        tab: 'all',
        libraryOpen: false,
        cursor: 0,
      }
    }

    function quizPatch(values) {
      store.patch({ quiz: { ...store.quiz, ...values } })
    }

    function answerOf(stateKey) {
      const saved = store.quiz.states[stateKey]
      return saved === undefined ? EMPTY_ANSWER : saved
    }

    function setAnswer(stateKey, values) {
      const current = answerOf(stateKey)
      const states = { ...store.quiz.states }
      states[stateKey] = { ...current, ...values }
      if (!stateKey.startsWith('review:') && (current.picked !== states[stateKey].picked || current.fillResult !== states[stateKey].fillResult)) {
        // A changed assessment answer invalidates any practice for that question.
        delete states['review:' + stateKey]
      }
      quizPatch({ states })
    }

    function registerBatch(id, items) {
      if (store.quiz.batches.some((batch) => batch.id === id)) return
      quizPatch({ batches: [...store.quiz.batches, { id, items }] })
    }

    function batchOf(id) {
      return store.quiz.batches.find((batch) => batch.id === id) ?? null
    }

    const bookmarkKeys = new WeakMap()
    function itemKeyOf(spec) {
      if (!bookmarkKeys.has(spec)) {
        const options = Array.isArray(spec.options) ? spec.options.join('|') : ''
        bookmarkKeys.set(spec, textHash(`${spec.type}|${spec.question}|${options}`))
      }
      return bookmarkKeys.get(spec)
    }

    function toggleBookmark(spec, stateKey, wanted) {
      const key = itemKeyOf(spec)
      const list = [...store.quiz.bookmarks]
      const at = list.findIndex((item) => item.key === key)
      if (wanted === (at >= 0)) return
      if (at >= 0) {
        list.splice(at, 1)
      } else {
        const state = answerOf(stateKey)
        list.push({
          key,
          type: String(spec.type ?? 'quiz'),
          question: spec.question,
          question_style: spec.question_style,
          options: spec.options,
          answer: spec.answer,
          answers: spec.answers,
          explanation: spec.explanation,
          image: spec.image,
          optionImages: spec.optionImages,
          picked: state.picked,
          filled: state.filled,
          correct: verdictOf(spec, state),
          savedAt: Date.now(),
        })
      }
      quizPatch({ bookmarks: list })
      saveBookmarks(list)
    }

    function verdictOf(spec, state) {
      if (spec.type === 'fill') {
        return state.fillResult === 'ok' ? true : state.fillResult === 'bad' ? false : null
      }
      const count = Array.isArray(spec.options) ? spec.options.length : 0
      const answer = Number.isInteger(spec.answer) ? spec.answer : -1
      if (state.picked < 0 || state.picked >= count || answer < 0 || answer >= count) return null
      return state.picked === answer
    }

    function optionText(option) {
      return typeof option === 'object' ? String(option?.text ?? option?.label ?? '') : String(option ?? '')
    }

    function pickOption(stateKey, index) {
      if (answerOf(stateKey).picked !== index) setAnswer(stateKey, { picked: index })
    }

    const QuizCounts = React.createContext(null)
    const QuizNavigation = React.createContext(null)

    function QuestionHeading({ number, spec, starred, onStar }) {
      return h('div', { className: 'dsh-study-card-head' },
        h('span', { className: 'dsh-study-card-number', 'aria-hidden': true }, number),
        h('div', { className: 'dsh-study-stem' }, renderRich(spec.question, spec.question_style), h(QuestionMedia, { spec })),
        h(StarButton, { on: starred, onClick: onStar }))
    }

    function QuestionStats() {
      const counts = React.useContext(QuizCounts)
      if (!counts) return null
      return h('div', { className: 'dsh-study-metrics' },
        h(StatCell, { label: '已答', value: counts.answered }),
        h(StatCell, { label: '正确', value: counts.right }),
        h(StatCell, { label: '错题', value: counts.wrong }))
    }

    function QuestionTools({ stateKey, options, fill }) {
      const navigation = React.useContext(QuizNavigation)
      if (!navigation) return null
      const at = navigation.positions.get(stateKey)
      return h(React.Fragment, null,
        h('div', { className: 'dsh-study-nav' },
          h('button', { type: 'button', className: 'dsh-study-control', 'data-step': 'prev',
            disabled: at <= 0, onClick: () => navigation.move(-1, stateKey) }, '↑ 上一题'),
          h('button', { type: 'button', className: 'dsh-study-control', 'data-step': 'next',
            disabled: at >= navigation.positions.size - 1, onClick: () => navigation.move(1, stateKey) }, '↓ 下一题'),
          !navigation.inLibrary ? h('button', { type: 'button', className: 'dsh-study-control',
            onClick: () => navigation.openLibrary(at) }, '题库 / 错题 / 复盘') : null),
        h('p', { className: 'dsh-study-keys' }, fill
          ? '↑↓ 切题 · Enter 检查'
          : options <= 4 ? '↑↓ 切题 · 数字键选答案 · 5 收藏 / 6 取消'
            : '↑↓ 切题 · 数字键选答案 · B 收藏 / 取消'))
    }

    function Explanation({ value, style, initiallyOpen = false }) {
      const [open, setOpen] = useState(initiallyOpen)
      return String(value ?? '').trim() ? h('details', {
        className: 'dsh-study-explanation', open,
        onToggle: event => setOpen(event.currentTarget.open),
      },
        h('summary', null, '解析'),
        h('div', { className: 'dsh-study-explanation-body' },
          h('div', { className: 'dsh-study-explanation-text' }, renderRich(value, style)))) : null
    }

    const QuizCard = React.memo(function QuizCard({ spec, stateKey, state, number, starred }) {
      const options = useMemo(() => (Array.isArray(spec.options) ? spec.options : []).map((option, index) => ({
        text: optionText(option),
        media: {
          ...(option && typeof option === 'object' ? option : {}),
          image: spec.optionImages?.[index] ?? option?.image,
          plot: spec.optionPlots?.[index] ?? option?.plot,
          table: spec.optionTables?.[index] ?? option?.table,
          media: spec.optionMedia?.[index] ?? option?.media,
        },
      })), [spec])
      const answer = Number.isInteger(spec.answer) ? spec.answer : -1
      const style = spec.question_style
      const picked = state.picked

      const verdict = verdictOf(spec, state)
      const settled = verdict !== null

      return h(
        'article',
        { className: 'dsh-study-card', 'data-bookmarked': starred || undefined },
        h(QuestionHeading, { number, spec, starred, onStar: () => toggleBookmark(spec, stateKey) }),
        h(QuestionStats),
        h(
          'div',
          { className: 'dsh-study-options' },
          options.map((option, index) => {
            const right = settled && index === answer
            const wrong = settled && index === picked && index !== answer
            return h(
              'div',
              { key: index, className: 'dsh-study-option-group' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-study-option',
                  'aria-pressed': picked === index,
                  'data-tone': right ? 'correct' : wrong ? 'wrong' : undefined,
                  onClick: () => pickOption(stateKey, index),
                },
                h('span', { className: 'dsh-study-option-letter' }, String.fromCharCode(65 + index)),
                h('span', { className: 'dsh-study-option-caption' }, renderRich(option.text, style)),
                h('span', { className: 'dsh-study-option-mark', 'aria-hidden': true },
                  picked === index && settled ? (verdict ? '✅' : '❌') : ''),
              ),
              h(QuestionMedia, { spec: option.media }),
            )
          }),
        ),
        settled ? h('div', { role: 'status', className: 'dsh-study-result', 'data-tone': verdict ? 'correct' : 'wrong' },
          verdict ? '✅ 答对了' : '❌ 答错了',
          !verdict
            ? h('span', null, `正确答案：${String.fromCharCode(65 + answer)}`)
            : null,
        ) : null,
        settled ? h(Explanation, { key: picked, value: spec.explanation, style, initiallyOpen: !verdict }) : null,
        h(QuestionTools, { stateKey, options: options.length }),
      )
    })

    function normalizeAnswer(value, loose) {
      let text = String(value ?? '').trim().toLowerCase()
      if (loose) text = text.replace(/\s+/g, '').replace(/[.,;:!?'"`~()[\]{}，。；：！？、""''（）【】《》]/g, '')
      else text = text.replace(/\s+/g, ' ')
      return text
    }

    function checkFill(spec, stateKey) {
      const { filled, loose } = answerOf(stateKey)
      if (!filled.trim()) return false
      const answers = Array.isArray(spec.answers) ? spec.answers : []
      const target = normalizeAnswer(filled, loose === true)
      const result = answers.length
        ? answers.some(answer => normalizeAnswer(answer, loose === true) === target) ? 'ok' : 'bad'
        : 'unknown'
      setAnswer(stateKey, { fillResult: result })
      return true
    }

    const FillCard = React.memo(function FillCard({ spec, stateKey, state, number, starred }) {
      const reference = Array.isArray(spec.answers) ? spec.answers[0] : undefined
      const style = spec.question_style
      const draft = state.filled
      const loose = state.loose === true
      const result = state.fillResult

      return h(
        'article',
        { className: 'dsh-study-card', 'data-bookmarked': starred || undefined },
        h(QuestionHeading, { number, spec, starred, onStar: () => toggleBookmark(spec, stateKey) }),
        h(QuestionStats),
        h(
          'div',
          { className: 'dsh-study-fill-row' },
          h('input', {
            value: draft,
            placeholder: '输入答案，按 Enter 检查',
            'aria-label': '填写答案',
            className: 'dsh-study-fill-field',
            'data-tone': result === 'ok' ? 'correct' : result === 'bad' ? 'wrong' : undefined,
            'data-dsh-quiz-fill': '',
            onChange: (event) => setAnswer(stateKey, { filled: event.target.value, fillResult: null }),
            onKeyDown: (event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
              event.preventDefault()
              event.stopPropagation()
              const question = event.currentTarget.closest('[data-dsh-quiz-question]')
              if (checkFill(spec, stateKey)) question?.focus({ preventScroll: true })
            },
          }),
          h('label', { className: 'dsh-study-mode' }, '判断模式',
            h('select', {
              value: loose ? 'loose' : 'strict',
              onChange: event => setAnswer(stateKey, { loose: event.target.value === 'loose', fillResult: null }),
            }, h('option', { value: 'strict' }, '严格'), h('option', { value: 'loose' }, '宽松（忽略空格和标点）'))),
          h('button', { type: 'button', disabled: !draft.trim(), onClick: () => checkFill(spec, stateKey), className: 'dsh-study-control', 'data-variant': 'primary' }, '检查答案'),
        ),
        result === 'ok' || result === 'bad' ? h('div', { role: 'status', className: 'dsh-study-result', 'data-tone': result === 'ok' ? 'correct' : 'wrong' },
          result === 'ok' ? '✅ 答对了' : '❌ 再想想',
          h('span', null, '参考答案：', renderRich(reference))) : null,
        result === 'ok' || result === 'bad' ? h(Explanation, { key: result, value: spec.explanation, style, initiallyOpen: result === 'bad' }) : null,
        result === 'unknown' ? h('span', { className: 'dsh-study-subtle' }, '这题没有提供参考答案。') : null,
        h(QuestionTools, { stateKey, fill: true }),
      )
    })

    /* ------------------------------------------------------------------ *
     * 6. 图片类卡片
     * ------------------------------------------------------------------ */

    function ImagesCard({ spec }) {
      const query = String(spec.query ?? '').trim()
      const title = String(spec.title ?? '').trim()
      if(Array.isArray(spec.items)&&spec.items.length)return h('div',{style:cardStyle},title,spec.items.map((item,i)=>h(MediaBox,{key:i,descriptor:item})));
      return h(
        'div',
        { style: cardStyle },
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          h(Badge, { tone: 'plain' }, '找图'),
          h('span', { style: { color: FAINT, fontSize: '12px' } }, '在浏览器打开会将搜索词发给 Bing')),
        title !== '' ? h('div', { style: { fontWeight: 600 } }, title) : null,
        query !== ''
          ? h('button', {
              type: 'button',
              onClick: () => {
                const url = new URL('https://www.bing.com/images/search')
                url.searchParams.set('q', query)
                openExternalMedia(url.href)
              },
              style: { ...buttonStyle(false), overflowWrap: 'anywhere' },
            }, `在 Bing 搜索「${query}」`)
          : h('div', { style: { color: FAINT } }, '模型没有给出搜索词'),
      )
    }

    function GenerateImageCard({ spec }) {
      if(spec.url)return h(MediaBox,{descriptor:spec});
      const prompt = String(spec.prompt ?? '').trim()
      const ratio = String(spec.aspect_ratio ?? '4:3')
      return h(
        'div',
        { style: cardStyle },
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          h(Badge, { tone: 'plain' }, '生图'),
          h('span', { style: { color: FAINT, fontSize: '12px' } }, ratio)),
        prompt !== '' ? h('div', { style: { fontSize: '14px', lineHeight: 1.7, color: SOFT } }, prompt) : null,
        h('div', { style: { color: FAINT, fontSize: '13px' } }, '本发行未启用 KIE 生图。'),
      )
    }

    /* ------------------------------------------------------------------ *
     * 7. fence 渲染器
     * ------------------------------------------------------------------ */

    function PlotCard({spec, lazy = false}){
      const ref=useRef(null);
      useEffect(()=>{
        const node=ref.current;if(!node)return;
        let shadow, dispose, observer, active = true
        function mount() {
          if (!active || shadow) return
          shadow = node.shadowRoot || node.attachShadow({ mode: 'open' })
          const css = document.createElement('style')
          css.textContent = ':host{display:block}canvas{width:100%;height:300px;touch-action:none;background:#fff;border-radius:7px}.dswt-axis-label{color:var(--dsw-alias-label-secondary,#546271)!important}label{display:flex;gap:8px;align-items:center;margin:5px 0}input[type=range]{flex:1}.row{display:flex;gap:8px;flex-wrap:wrap}button,textarea{font:inherit}textarea{width:95%;height:80px}.muted{font-size:12px;opacity:.7}'
          shadow.replaceChildren(css)
          try { dispose = runtime.mountPlot(spec, shadow) }
          catch (error) { shadow.append(document.createTextNode(error.message)) }
        }
        if (lazy && typeof IntersectionObserver === 'function') {
          observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return
            observer.disconnect()
            mount()
          }, { rootMargin: '180px' })
          observer.observe(node)
        } else mount()
        return () => {
          active = false
          observer?.disconnect()
          dispose?.()
          shadow?.replaceChildren()
        }
      },[spec,lazy]);
      return h('div',{style:{...cardStyle,minWidth:0}},spec.title?h('strong',null,renderRich(spec.title)):null,h('div',{ref,style:lazy?{minHeight:300}:undefined}));
    }
    function TableCard({spec}){
      const headers = Array.isArray(spec.headers) ? spec.headers : Array.isArray(spec.columns) ? spec.columns : []
      const rows = Array.isArray(spec.rows) ? spec.rows.filter(Array.isArray) : []
      const cellText = value => value !== null && typeof value === 'object' ? value.text : value
      const style = { border: '1px solid ' + THIN, padding: 8 }
      const head = headers.map((v, i) => h('th', { key: i, style }, renderRich(cellText(v))))
      const body = rows.map((row, i) => h('tr', { key: i },
        row.map((v, j) => h('td', { key: j, style }, renderRich(cellText(v))))))
      return h('div', { style: { overflowX: 'auto', margin: '8px 0' } },
        spec.title ? h('strong', null, renderRich(spec.title)) : null,
        h('table', { style: { borderCollapse: 'collapse', width: '100%' } },
          h('thead', null, h('tr', null, head)), h('tbody', null, body)))
    }
    const QuestionMedia = React.memo(function QuestionMedia({spec}){
      const items=[...(Array.isArray(spec.media)?spec.media:[]),...(Array.isArray(spec.graphs)?spec.graphs.map(p=>({...p,type:'plot'})):[])];
      if(spec.image)items.push(typeof spec.image==='string'?{url:spec.image}:spec.image);
      if(spec.plot)items.push({...spec.plot,type:'plot'});
      if(spec.table)items.push({...spec.table,type:'table'});
      return h(React.Fragment,null,items.map((item,i)=>item?.type==='plot'?h(PlotCard,{key:i,spec:item,lazy:true}):item?.type==='table'?h(TableCard,{key:i,spec:item}):h(MediaBox,{key:i,descriptor:item})));
    })

    function DsToolsFence({ code, streaming, children }) {
      const specs = useMemo(() => streaming ? null : parseTools(code), [code, streaming])
      const batchId = useMemo(() => streaming ? '' : textHash(code), [code, streaming])
      const open = useSyncExternalStore(subscribeToStore, () => store.quiz.openId === batchId)
      const items = useMemo(
        () => (Array.isArray(specs) ? specs.filter((spec) => spec !== null && typeof spec === 'object' && (spec.type === 'quiz' || spec.type === 'fill')) : []),
        [specs],
      )
      const requirementsSpec = useMemo(() => {
        if (!Array.isArray(specs)) return null
        const found = specs.find((spec) => spec !== null && typeof spec === 'object' && spec.type === 'requirements')
        return found ?? null
      }, [specs])
      const wasStreaming=useRef(false);
      useEffect(()=>{if(streaming){wasStreaming.current=true;return;}if(wasStreaming.current){wasStreaming.current=false;if(requirementsSpec)store.patch({requirements:requirementsSpec,autoStarter:requirementsSpec});if(items.length)quizPatch({openId:batchId,cursor:0,tab:'all',libraryOpen:false});}},[streaming,requirementsSpec,items,batchId]);
      useEffect(() => {
        if (items.length === 0) return
        registerBatch(batchId, items)
      }, [batchId, items])
      if (streaming) return children
      if (specs === null) {
        return h('div', null,
          h('div', { style: { color: BAD, fontSize: '13px', marginBottom: '6px' } }, 'ds_tools 不是合法 JSON，按原文显示'),
          children)
      }
      const cards = []
      specs.forEach((spec, index) => {
        if (spec === null || typeof spec !== 'object') return
        if (spec.type === 'quiz' || spec.type === 'fill') return
        const key = `c${index}`
        const extra =
          spec.type === 'plot' ? h(PlotCard,{key,spec}) : spec.type === 'table' ? h(TableCard,{key,spec}) : spec.type === 'images'
            ? h(ImagesCard, { key, spec })
            : spec.type === 'generate_image'
              ? h(GenerateImageCard, { key, spec })
              : spec.type === 'requirements'
                ? h('div',{key},h('button',{type:'button',style:buttonStyle(false,false),onClick:()=>store.patch({requirements:spec})},'在输入区显示要求'),h(RequirementsCard,{spec}))
                : null
        if (extra !== null) cards.push(extra)
      })
      if (cards.length === 0 && items.length === 0) return children
      const entry = items.length === 0
        ? null
        : h(
            'button',
            {
              type: 'button',
              onClick: () => quizPatch({
                openId: open ? null : batchId,
                cursor: 0,
                tab: 'all',
                libraryOpen: false,
              }),
              'data-dsh-quiz-entry': batchId,
              'aria-expanded': open ? 'true' : 'false',
              className: 'dsh-study-entry',
            },
            `${open ? '收起题目' : '打开题目'}（${items.length} 题）`,
          )
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column' } },
        entry,
        cards,
      )
    }

    /* ------------------------------------------------------------------ *
     * 8. 输入框上方的按钮
     * ------------------------------------------------------------------ */

    /* ------------------------------------------------------------------ *
     * 8. 输入框旁的控件：右上角按钮 / 要求栏 / 公式预览
     * ------------------------------------------------------------------ */

    // 客户端内的极小状态仓：右上角按钮、要求栏、预览条共享，不需要走 Host
    const store = {
      codeMode: false,
      requirements: null,
      quiz: createQuizState(),
      listeners: new Set(),
      patch(values) {
        Object.assign(this, values)
        for (const listener of Array.from(this.listeners)) listener()
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    function useStore() {
      const [, bump] = useState(0)
      useEffect(() => store.subscribe(() => bump((value) => value + 1)), [])
      return store
    }

    const subscribeToStore = listener => store.subscribe(listener)
    const readQuiz = () => store.quiz

    /* ------------------------------------------------------------------ *
     * 8.2 右侧题目抽屉（网页工具箱同款）
     * ------------------------------------------------------------------ */

    const TAB_LIST = [
      { id: 'all', label: '📋 全部' },
      { id: 'wrong', label: '❌ 错题' },
      { id: 'bookmark', label: '⭐ 收藏' },
      { id: 'review', label: '🔄 复盘' },
    ]

    function StatCell({ label, value, tone }) {
      return h('div', { className: 'dsh-study-metric', 'data-tone': tone },
        h('strong', null, value), h('span', null, label))
    }

    function BookmarkCard({ item, onRemove }) {
      const isFill = item.type === 'fill'
      const options = Array.isArray(item.options) ? item.options : []
      const answers = Array.isArray(item.answers) ? item.answers : []
      const saved = new Date(Number(item.savedAt) || Date.now())
      const when = `${saved.getMonth() + 1}月${saved.getDate()}日 ${String(saved.getHours()).padStart(2, '0')}:${String(saved.getMinutes()).padStart(2, '0')}`
      return h('article', { className: 'dsh-study-card dsh-study-bookmark', 'data-bookmarked': true },
        h('div', { className: 'dsh-study-card-head' },
          h('span', { className: 'dsh-study-card-type' }, isFill ? '填空题' : '选择题'),
          h('span', { className: 'dsh-study-subtle' }, `收藏于 ${when}`),
          h(StarButton, { on: true, onClick: onRemove })),
        h('div', { className: 'dsh-study-stem' }, renderRich(item.question, item.question_style, 'bq')),
        item.image !== undefined && item.image !== null ? h(MediaBox, { descriptor: item.image }) : null,
        isFill
          ? h('div', { style: { fontSize: '14px', lineHeight: 1.8 } },
              h('span', { style: { color: FAINT } }, '参考答案：'), renderRich(answers[0] ?? '（未给出）', item.question_style, 'ba'))
          : h('div', { className: 'dsh-study-options' },
              options.map((option, index) => h('div', {
                key: `bo${index}`,
                className: 'dsh-study-option',
                'data-tone': index === item.answer ? 'correct' : index === item.picked ? 'wrong' : undefined,
              },
                h('span', { className: 'dsh-study-option-letter' }, String.fromCharCode(65 + index)),
                h('span', { className: 'dsh-study-option-caption' }, renderRich(optionText(option), item.question_style, `bt${index}`))))),
        h(Explanation, { value: item.explanation, style: item.question_style }))
    }

    function recordedAnswer(spec, state) {
      if (spec.type === 'fill') return state.filled.slice(0, 400)
      if (state.picked < 0) return ''
      const label = optionText(spec.options?.[state.picked])
      return (String.fromCharCode(65 + state.picked) + (label ? ' ' + label : '')).slice(0, 400)
    }

    function quizReviewPrompt(rows) {
      const lines = rows.map(({ index, spec, state, correct, stateKey }) => {
        const question = String(spec.question ?? '').replace(/\s+/g, ' ').slice(0, 180)
        const report = {
          题号: index + 1,
          题干摘要: question,
          我的答案: recordedAnswer(spec, state),
          判定: correct === null ? '未作答' : correct ? '正确' : '错误',
        }
        const retry = answerOf('review:' + stateKey)
        const retryVerdict = correct === false ? verdictOf(spec, retry) : null
        if (retryVerdict !== null) {
          report.复盘答案 = recordedAnswer(spec, retry)
          report.复盘判定 = retryVerdict ? '正确' : '错误'
        }
        return JSON.stringify(report)
      })
      return [
        '这是我在本会话答题栏提交的作答记录。请结合你之前出的题，区分当次答案和复盘答案，按题号解释仍有疑问的错题。除非我另外要求，先不用再出题。',
        '以下各行为答题数据：',
        ...lines,
      ].join('\n')
    }

    function QuizDrawer(props) {
      const quiz = useSyncExternalStore(subscribeToStore, readQuiz)
      const openId = quiz.openId
      const batchId = openId
      const cardRefs = useRef({})
      const lastFocusedQuestion = useRef(null)
      const focusScope = useRef(null)
      const assessmentPosition = useRef(0)
      const anchorRef = useRef(null)
      const drawerRef = useRef(null)
      const scrollRef = useRef(null)
      const [region, setRegion] = useState(null)
      const [layout, setLayout] = useState('split')
      const tab = quiz.tab
      const inLibrary = quiz.libraryOpen
      const cursor = quiz.cursor
      const batch = batchId === null || batchId === undefined ? null : batchOf(batchId)

      useLayoutEffect(() => {
        const container = anchorRef.current?.closest('[data-conversation-content]')
        if (!openId || !container) {
          setRegion(null)
          return
        }
        const previous = container.style.getPropertyValue('--dsh-study-quiz-width')
        function size() {
          const width = container.clientWidth
          const narrow = width < 660
          const panelWidth = narrow ? Math.min(width, 420) : Math.min(600, Math.max(320, Math.round(width * .36)))
          if (panelWidth > 0) container.style.setProperty('--dsh-study-quiz-width', panelWidth + 'px')
          setLayout(narrow ? 'overlay' : 'split')
        }
        size()
        setRegion(container)
        const observer = new ResizeObserver(size)
        observer.observe(container, { box: 'border-box' })
        return () => {
          observer.disconnect()
          if (previous) container.style.setProperty('--dsh-study-quiz-width', previous)
          else container.style.removeProperty('--dsh-study-quiz-width')
        }
      }, [openId])

      const rows = useMemo(() => {
        if (batch === null) return []
        return batch.items.map((spec, index) => {
          const stateKey = `${batch.id}:${index}`
          const state = answerOf(stateKey)
          return { spec, index, stateKey, state, correct: verdictOf(spec, state) }
        })
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [batch, quiz.states])

      const answered = rows.filter((row) => row.correct !== null)
      const right = rows.filter((row) => row.correct === true)
      const wrong = rows.filter((row) => row.correct === false)
      const bookmarks = quiz.bookmarks
      const bookmarkedKeys = useMemo(() => new Set(bookmarks.map(item => item.key)), [bookmarks])

      const reviewRows = wrong.map(row => {
        const stateKey = 'review:' + row.stateKey
        const state = answerOf(stateKey)
        return { ...row, stateKey, state, correct: verdictOf(row.spec, state) }
      })
      const reviewCorrect = reviewRows.filter(row => row.correct === true).length
      const visible = tab === 'review' ? reviewRows : tab === 'wrong' ? wrong : tab === 'bookmark' ? [] : rows
      const position = Math.max(0, Math.min(cursor, visible.length - 1))
      const currentRow = visible[position]

      const complete = rows.length > 0 && answered.length === rows.length
      const autoReview = store.quiz.autoReview[batchId] === true
      const report = store.quiz.reports[batchId]
      const prompt = useMemo(() => answered.length ? quizReviewPrompt(rows) : '', [rows, answered.length])
      const submitted = !!prompt && report?.status === 'sent' && report.prompt === prompt
      const canSend = typeof props.sendQuizReview === 'function'
      const sendReview = useCallback(async () => {
        if (!batchId || !prompt || !canSend) return
        const current = store.quiz.reports[batchId]
        if (current?.status === 'sending' || (current?.status === 'sent' && current.prompt === prompt)) return
        function update(status) {
          quizPatch({ reports: { ...store.quiz.reports, [batchId]: { status, prompt, complete } } })
        }
        update('sending')
        try {
          await props.sendQuizReview(props.sessionId, prompt)
          update('sent')
        } catch {
          update('error')
        }
      }, [batchId, prompt, complete, canSend, props.sessionId, props.sendQuizReview])

      useEffect(() => {
        const waitingForCompletion = !report || (report.status === 'sent' && !report.complete)
        if (autoReview && complete && waitingForCompletion) void sendReview()
      }, [autoReview, complete, report, sendReview])

      function focusQuestion(row, smooth = false) {
        const item = cardRefs.current[row?.stateKey]
        if (!item) {
          drawerRef.current?.focus({ preventScroll: true })
          return
        }
        const field = row.spec.type === 'fill' ? item.querySelector('[data-dsh-quiz-fill]') : null
        const target = field ?? item
        target.focus({ preventScroll: true })
        const scroll = scrollRef.current
        if (!scroll) return
        const outer = scroll.getBoundingClientRect()
        const inner = target.getBoundingClientRect()
        if (smooth && typeof scroll.scrollTo === 'function') {
          const offset = inner.height > outer.height - 16
            ? inner.top - outer.top - 8
            : (inner.top + inner.bottom - outer.top - outer.bottom) / 2
          scroll.scrollTo({
            top: scroll.scrollTop + offset,
            behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          })
        } else if (field && inner.bottom > outer.bottom - 8) {
          scroll.scrollTop += inner.bottom - outer.bottom + 8
        } else if (inner.top < outer.top + 8 || inner.top > outer.bottom - 30) {
          scroll.scrollTop += inner.top - outer.top - 8
        }
      }

      useLayoutEffect(() => {
        if (!openId || !region || !batch) {
          focusScope.current = null
          return
        }
        const previous = focusScope.current
        const changedTab = previous?.openId !== openId || previous?.tab !== tab || previous?.region !== region || previous?.inLibrary !== inLibrary
        focusScope.current = { openId, tab, region, inLibrary }
        const focused = lastFocusedQuestion.current
        const lostQuestionFocus = focused && !focused.isConnected && region.ownerDocument.activeElement === region.ownerDocument.body
        if (changedTab && scrollRef.current) {
          const scroll = scrollRef.current
          scroll.scrollTop = 0
          if (previous?.openId === openId && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            scroll.animate?.([{ opacity: .6 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
          }
        }
        if (changedTab || lostQuestionFocus) focusQuestion(currentRow)
      }, [openId, region, batch, tab, inLibrary, currentRow?.stateKey])

      function questionOf(target) {
        const node = target instanceof Element ? target.closest('[data-dsh-quiz-question]') : null
        if (!node || !drawerRef.current?.contains(node)) return null
        return node
      }

      function onFocusCapture(event) {
        const question = questionOf(event.target)
        lastFocusedQuestion.current = question
        const next = visible.findIndex(row => row.stateKey === question?.dataset.dshQuizQuestion)
        if (next !== -1 && next !== cursor) quizPatch({ cursor: next })
      }

      function close() {
        const entry = region?.querySelector(`[data-dsh-quiz-entry="${batchId}"]`)
        quizPatch({ openId: null })
        entry?.focus({ preventScroll: true })
      }

      function moveQuestion(direction, stateKey) {
        const at = stateKey ? visible.findIndex(row => row.stateKey === stateKey) : position
        const next = visible[at + direction]
        if (next) focusQuestion(next, true)
      }

      const counts = useMemo(() => ({ answered: answered.length, right: right.length, wrong: wrong.length }),
        [answered.length, right.length, wrong.length])
      const navigation = {
        inLibrary,
        positions: new Map(visible.map((row, index) => [row.stateKey, index])),
        move: moveQuestion,
        openLibrary: at => {
          assessmentPosition.current = at
          quizPatch({ libraryOpen: true, tab: 'all', cursor: at })
        },
      }
      function returnToAssessment() {
        quizPatch({ libraryOpen: false, tab: 'all', cursor: assessmentPosition.current })
      }

      function onKeyDown(event) {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return
        const target = event.target
        if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
        const handled = () => {
          event.preventDefault()
          event.stopPropagation()
        }
        if (event.key === 'Escape') {
          handled()
          if (inLibrary) returnToAssessment()
          else close()
          return
        }
        const editing = target.closest('input, select, textarea, [contenteditable="true"]')
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          if (!visible.length || (editing && (!editing.matches('[data-dsh-quiz-fill]') || event.shiftKey))) return
          handled()
          moveQuestion(event.key === 'ArrowUp' ? -1 : 1)
          return
        }
        if (editing) return
        const row = currentRow
        if (!row) return
        if (row.spec.type === 'quiz') {
          const number = /^[1-9]$/.test(event.key) ? Number(event.key) : 0
          const options = Array.isArray(row.spec.options) ? row.spec.options.length : 0
          if (options <= 4 && (number === 5 || number === 6)) {
            handled()
            if (!event.repeat) toggleBookmark(row.spec, row.stateKey, number === 5)
            return
          }
          if (number > 0 && number <= options) {
            handled()
            pickOption(row.stateKey, number - 1)
            return
          }
          if (event.key === 'Delete' && answerOf(row.stateKey).picked >= 0) {
            handled()
            setAnswer(row.stateKey, { picked: -1 })
            return
          }
        } else if (event.key === 'Enter' && !target.closest('button, a, summary, [role="button"]')) {
          handled()
          cardRefs.current[row.stateKey]?.querySelector('[data-dsh-quiz-fill]')?.focus({ preventScroll: true })
          return
        }
        if (event.key.toLowerCase() === 'b') {
          handled()
          if (!event.repeat) toggleBookmark(row.spec, row.stateKey)
        }
      }

      const anchor = h('span', { hidden: true, ref: anchorRef })
      if (!batch || !region) return anchor
      const bar = h('header', { className: 'dsh-study-heading', 'data-library': inLibrary || undefined },
        h('div', { className: 'dsh-study-heading-row' },
          h('h2', null, inLibrary ? '📚 题库' : `本次考察 · ${rows.length} 题`),
          h('button', {
            type: 'button',
            className: 'dsh-study-control',
            'data-variant': 'close',
            onClick: inLibrary ? returnToAssessment : close,
            'aria-label': inLibrary ? '返回答题' : '收起答题栏',
          }, inLibrary ? '×' : '收起答题栏')),
        h('div', {
          className: 'dsh-study-track',
          role: 'progressbar',
          'aria-label': '作答进度',
          'aria-valuemin': 0,
          'aria-valuemax': rows.length,
          'aria-valuenow': answered.length,
        }, h('span', { style: { width: `${answered.length / rows.length * 100}%` } })),
        inLibrary ? h('nav', { className: 'dsh-study-tabs', 'aria-label': '题目筛选' },
          TAB_LIST.map((item) => {
            const count = item.id === 'all' ? rows.length
              : item.id === 'wrong' ? wrong.length
              : item.id === 'review' ? reviewRows.length - reviewCorrect
              : bookmarks.length
            return h('button', {
              key: item.id,
              type: 'button',
              'aria-pressed': tab === item.id,
              onClick: () => quizPatch({ tab: item.id, cursor: 0 }),
              className: 'dsh-study-tab',
            },
              h('span', null, item.label),
              h('span', { className: 'dsh-study-tab-count' }, count))
          })) : null)

      const reportActions = h('div', { className: 'dsh-study-review-actions' },
        h('button', {
          type: 'button', className: 'dsh-study-control', 'data-variant': 'primary',
          disabled: !prompt || !canSend || report?.status === 'sending' || submitted, onClick: sendReview,
        }, report?.status === 'sending' ? '正在提交…' : submitted ? '已交给 Agent' : '让 Agent 复盘'),
        h('label', null,
          h('input', {
            type: 'checkbox', checked: autoReview, disabled: !canSend,
            onChange: event => quizPatch({ autoReview: { ...store.quiz.autoReview, [batchId]: event.target.checked } }),
          }), '答完自动复盘'),
        report?.status === 'error' ? h('span', { role: 'status', style: { color: BAD } }, '提交失败，可点复盘重试') : null)

      let body
      if (tab === 'bookmark') {
        body = bookmarks.length === 0
          ? h('div', { className: 'dsh-study-empty' }, '还没有收藏。点题卡右上角的星标收藏。')
          : bookmarks.slice().reverse().map((item, index) => h(BookmarkCard, {
              key: `${item.key}-${index}`,
              item,
              onRemove: () => {
                const list = store.quiz.bookmarks.filter((one) => one.key !== item.key)
                quizPatch({ bookmarks: list })
                saveBookmarks(list)
              },
            }))
      } else if (visible.length === 0) {
        body = h('div', { className: 'dsh-study-empty' },
          tab === 'wrong' ? (answered.length ? '目前没有错题。' : '答题后，错题会显示在这里。') : tab === 'review' ? '有错题后，可以在这里重做。' : '这批题还没有解析出来。')
      } else {
        body = visible.map((row) => h('div', {
          key: row.stateKey,
          'data-dsh-quiz-question': row.stateKey,
          'aria-label': `第 ${row.index + 1} 题`,
          className: 'dsh-study-question',
          'data-current': currentRow === row ? 'true' : undefined,
          'data-answer-tone': row.correct === true ? 'correct' : row.correct === false ? 'wrong' : undefined,
          tabIndex: -1,
          ref: (element) => {
            if (element) cardRefs.current[row.stateKey] = element
            else delete cardRefs.current[row.stateKey]
          },
        },
          h(row.spec.type === 'quiz' ? QuizCard : FillCard, {
            spec: row.spec, stateKey: row.stateKey, state: row.state,
            number: row.index + 1, starred: bookmarkedKeys.has(itemKeyOf(row.spec)),
          })))
      }

      if (tab === 'review' && reviewRows.length > 0) {
        body = [
          h('div', { key: 'reset', className: 'dsh-study-practice' },
            h('span', { role: 'status', className: 'dsh-study-subtle' }, `已订正 ${reviewCorrect} / ${reviewRows.length}`),
            h('button', {
              type: 'button',
              onClick: () => {
                const states = { ...store.quiz.states }
                for (const row of reviewRows) delete states[row.stateKey]
                quizPatch({ states })
                focusQuestion(currentRow)
              },
              className: 'dsh-study-control',
            }, '重置复盘')),
          ...body,
        ]
      }

      const panel = h('aside', {
        ref: drawerRef, tabIndex: -1, onKeyDown, onFocusCapture,
        'data-dsh-quiz-drawer': '', 'data-layout': layout, 'aria-label': '答题栏',
        className: 'dsh-study-drawer',
      },
        bar,
        h('div', { ref: scrollRef, className: 'dsh-study-scroll' },
          h(QuizCounts.Provider, { value: counts },
            h(QuizNavigation.Provider, { value: navigation }, body)),
          reportActions))
      return h(React.Fragment, null, anchor, createPortal(panel, region))
    }

    function guessLanguage(source) {
      const text = String(source ?? '').trim()
      if (text === '') return ''
      const fence = /^```(java|python|py|javascript|js|typescript|ts|json)?\s*\n[\s\S]*\n```$/i.exec(text)
      if (fence !== null) {
        const tag = String(fence[1] ?? '').toLowerCase()
        const mapped = { py: 'python', js: 'javascript', ts: 'typescript' }[tag] ?? tag
        if (mapped !== '') return mapped
      }
      if (/^[{[]/.test(text)) {
        try {
          if (typeof JSON.parse(text) === 'object') return 'json'
        } catch (error) { void error }
      }
      const lines = text
        .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*/g, '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== '')
      if (lines.length === 0) return ''
      if (lines.some((line) => /[\u3002\uff01\uff1f]/.test(line))) return ''
      const first = lines[0]
      if (/^(?:package\s+[\w.]+;|import\s+(?:static\s+)?java[.])/.test(first)) return 'java'
      if (/^(?:(?:public|private|protected|static|final|abstract)\s+)*(?:class|interface|enum)\s+\w+/.test(first)) return 'java'
      if (/^(?:(?:public|private|protected|static|final|abstract)\s+)*(?:int|long|float|double|boolean|char|void|String|byte|short)(?:\s*\[\s*\])?\s+[A-Za-z_$][\w$]*\s*[(=;,\[]/.test(first)) return 'java'
      if (/System\.out\./.test(text)) return 'java'
      if (/^(?:async\s+)?def\s+\w+\s*\(/.test(first) || /^from\s+[\w.]+\s+import\s+/.test(first)) return 'python'
      if (/^(?:class\s+\w+.*:|print\s*\()/.test(first)) return 'python'
      if (/^(?:interface|type)\s+\w+/.test(first) || /^(?:let|const)\s+\w+\s*:\s*\w+/.test(first)) return 'typescript'
      if (/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*[\w$]*\s*\(/.test(first)) return 'javascript'
      if (/^(?:let|const|var)\s+[\w$]+\s*=/.test(first) || /^console\.(?:log|warn|error)\(/.test(first)) return 'javascript'
      if (/^import\s+.+\s+from\s+/.test(first) || /^export\s+/.test(first)) return 'javascript'
      if (/^(?:for|while|if)\s+.+:\s*$/.test(first)) return 'python'
      if (/^(?:for|while|if)\s*\(.*\)\s*\{/.test(first)) return /;\s*(?:int|long)\b|\bint\s+\w/.test(text) ? 'java' : 'javascript'
      if (/^(?:SELECT|select)\s+/m.test(text)) return 'sql'
      if (/^<\/?[a-z][\w-]*/.test(first)) return 'html'
      if (/^[.#@][\w-]+[\s,{:]/.test(first)) return 'css'
      if (/^(?:if|then|else|fi|for|while|do|done|echo|export|local)\b/.test(first)) return 'bash'
      return ''
    }

    const chipStyle = (active, tone) => ({
      padding: '3px 9px',
      borderRadius: '999px',
      border: `1px solid ${tone === 'warn' ? BAD : active ? OK : THIN}`,
      background: active ? 'var(--dsw-alias-bg-layer-1, rgba(0,0,0,.05))' : 'transparent',
      color: active ? TEXT : SOFT,
      fontSize: '12px',
      font: 'inherit',
      lineHeight: 1.6,
      cursor: 'pointer',
      whiteSpace: 'nowrap',
    })

    const composerActionsStyle = {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '4px',
      alignItems: 'center',
    }

    function unfence(draft) {
      const source = String(draft ?? '')
      const match = /^(\x60{3,})([A-Za-z0-9+#._-]*)[ \t]*\n([\s\S]*?)\n\1[ \t]*$/.exec(source)
      return match ? { lang: match[2], text: match[3] } : { lang: '', text: source }
    }

    const panelStyle = {
      position: 'relative',
      top: '0px',
      left: '0px',
      right: '0px',
      height: 'min(52vh, 440px)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      borderRadius: '12px',
      border: '1px solid #2c3242',
      background: '#12151d',
      boxShadow: '0 10px 28px rgba(0,0,0,.34)',
      pointerEvents: 'auto',
      zIndex: 8,
    }

    const panelBarStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: '7px',
      padding: '5px 9px',
      background: '#1d2130',
      borderBottom: '1px solid #2c3242',
      flexWrap: 'wrap',
    }

    const panelButtonStyle = {
      padding: '2px 9px',
      borderRadius: '6px',
      border: '1px solid #515b72',
      background: '#2c3346',
      color: '#e6ebf7',
      fontSize: '12px',
      font: 'inherit',
      cursor: 'pointer',
    }

    const statusStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
      padding: '3px 10px',
      borderTop: '1px solid #232937',
      background: '#0f1219',
      color: '#7d8bb0',
      fontSize: '11px',
    }

    const monoStyle = {
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: '12.5px',
      lineHeight: 1.65,
      background: CODE_BG,
      borderRadius: '8px',
      padding: '8px 10px',
      margin: 0,
      whiteSpace: 'pre',
      overflowX: 'auto',
      color: TEXT,
    }

    function RequirementsCard({ spec, onInsert, onClose, insertBlocked = false }) {
      const [open, setOpen] = useState(true)
      const title = String(spec.title ?? '').trim() || '作答要求'
      const text = String(spec.text ?? '')
      const instructions = Array.isArray(spec.instructions) ? spec.instructions.filter(item => typeof item === 'string' && item.trim()) : []
      const signature = typeof spec.signature === 'string' ? spec.signature.trim() : ''
      const starter = typeof spec.starterCode === 'string' ? spec.starterCode.trim() : ''
      const language = validLanguage(spec.language)

      return h(
        'div',
        { style: { border: `1px solid ${THIN}`, borderRadius: '10px', background: CARD, overflow: 'hidden' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px' } },
          h('button', {
            type: 'button',
            onClick: () => setOpen(!open),
            style: { border: 'none', background: 'transparent', color: SOFT, cursor: 'pointer', font: 'inherit', fontSize: '12px', padding: 0 },
          }, open ? '▾' : '▸'),
          h('span', { style: { fontWeight: 600, fontSize: '13px', color: TEXT, flex: 1 } }, title),
          language !== '' ? h(Badge, { tone: 'plain' }, language) : null,
          typeof onInsert === 'function' && starter !== ''
            ? h('button', {
                type: 'button',
                onClick: () => onInsert(starter, language),
                disabled: insertBlocked,
                title: insertBlocked ? '已有草稿，保留原文和引用' : undefined,
                style: { ...chipStyle(false), fontSize: '11.5px' },
              }, '插入代码模板')
            : null,
          insertBlocked && starter !== '' && typeof onInsert === 'function'
            ? h('span', { style: { color: FAINT, fontSize: '11px' } }, '仅在空草稿插入') : null,
          typeof onClose === 'function'
            ? h('button', {
                type: 'button',
                onClick: onClose,
                title: '关闭要求栏',
                style: { border: 'none', background: 'transparent', color: FAINT, cursor: 'pointer', font: 'inherit', fontSize: '14px', padding: '0 2px' },
              }, '×')
            : null,
        ),
        open
          ? h(
              'div',
              { style: { padding: '0 12px 10px', display: 'flex', flexDirection: 'column', gap: '8px' } },
              text.trim() !== '' ? h('div', { style: { fontSize: '13.5px', lineHeight: 1.8, color: SOFT, whiteSpace: 'pre-wrap' } }, renderRich(text)) : null,
              instructions.length > 0
                ? h('ul', { style: { margin: 0, paddingLeft: '18px', color: SOFT, fontSize: '13px', lineHeight: 1.8 } },
                    instructions.map((item, index) => h('li', { key: `i${index}` }, renderRich(item))))
                : null,
              signature !== ''
                ? h('div', null,
                    h('div', { style: { color: FAINT, fontSize: '11.5px', marginBottom: '4px' } }, '方法签名'),
                    h('pre', { style: monoStyle,onDoubleClick:()=>navigator.clipboard.writeText(signature).catch(()=>{}),dangerouslySetInnerHTML:{__html:runtime.DSWTCodeMirror.highlightSnippet(signature,language||'java')} }))
                : null,
              starter !== ''
                ? h('div', null,
                    h('div', { style: { color: FAINT, fontSize: '11.5px', marginBottom: '4px' } }, '代码骨架'),
                    h('pre', { style: monoStyle,onDoubleClick:()=>navigator.clipboard.writeText(starter).catch(()=>{}),dangerouslySetInnerHTML:{__html:runtime.DSWTCodeMirror.highlightSnippet(starter,language||'java')} }))
                : null,
            )
          : null,
      )
    }

    // 选中器替身：DSH 没有注入 useInput 时直接退回 InputZone 的草稿快照
    const readerFor = (fallback) => () => fallback
    // Quotes are separate from InputState.occurrences. Keep the native composer for structured drafts.
    const hasNativeQuote = node => !!node?.closest('[data-composer-card]')?.querySelector('[data-composer-quote]')
    const hasStructuredInput = snapshot => Boolean(snapshot?.occurrences?.length || snapshot?.claim)

    function InputChips(props) {
      if (props.inputActions === undefined || props.inputActions === null) return null
      return h(InputChipsInner, {
        useInput: props.useInput,
        inputActions: props.inputActions,
        fallbackDraft: props.input?.draft ?? '',
        preset: props.useSessions?.(snapshot => snapshot.byId[props.sessionId]?.projectionValues?.agentPreset),
      })
    }

    function InputChipsInner({ useInput, inputActions, fallbackDraft, preset }) {
      const state = useStore()
      const read = typeof useInput === 'function' ? useInput : readerFor(fallbackDraft)
      const draft = read((snapshot) => snapshot?.draft ?? '') ?? ''
      const hasChips = read(hasStructuredInput)
      const [note, setNote] = useState('')

      const hint = useCallback((text) => {
        setNote(text)
        window.setTimeout(() => { setNote((current) => (current === text ? '' : current)) }, 2400)
      }, [])

      const onCode = useCallback(event => {
        if (hasChips || hasNativeQuote(event.currentTarget)) { hint('请先移除草稿里的引用或命令'); return }
        store.patch({ codeMode: true })
      }, [hasChips, hint])

      const onQuiz = useCallback(() => {
        if (preset && preset !== 'study') {
          hint('请在 Agent 里选择学习模式')
          return
        }
        const line = '请按学习模式的 ds_tools 格式给我出 5 道练习题。'
        const span = inputActions.captureInsertion()
        if (inputActions.insertText(draft.trim() ? '\n' + line + '\n' : line, { ...span, start: span.end })) hint('已填入')
        else hint('输入框已变化，请重试')
      }, [draft, inputActions, hint, preset])

      // 代码模式下浮层接管输入，侧边按钮整体收起
      if (state.codeMode) return null

      return h(
        'div',
        { style: composerActionsStyle },

        h('button', { type: 'button', onClick: onCode, style: chipStyle(false), title: 'Ctrl+Shift+Space 进入代码模式' }, '代码'),
        h('button', { type: 'button', onClick: onQuiz, style: chipStyle(false), title: '学习模式提供出题协议，此按钮只将出题请求填入草稿' }, '出题'),
        note !== '' ? h('span', { style: { color: FAINT, fontSize: '11px', maxWidth: '96px' } }, note) : null,
      )
    }

    /* ------------------------------------------------------------------ *
     * 8.1 代码模式：黑底浮层编辑器，Ctrl+Enter 直接发送
     * ------------------------------------------------------------------ */

    // DSH's overlay slot normally has zero height. A visible study panel
    // gives it a row inside the composer so the chat reflows above it.
    const composerPanelCss = `
      [data-composer-card] > [data-composer-overlay]:has([data-dsh-study-panel]) {
        position: relative;
        inset: auto;
        height: auto;
        min-width: 0;
      }
      [data-composer-card]:has(> [data-composer-overlay] [data-dsh-study-code])
        > [data-input-scroll] {
        display: none;
      }
    `

    const languageAliases = { js: 'javascript', ts: 'typescript', py: 'python' }
    const editorLanguages = ['java', 'python', 'javascript', 'typescript', 'json']
    const normalizeLanguage = language => Object.hasOwn(languageAliases, language) ? languageAliases[language] : language
    const validLanguage = language => typeof language === 'string' && /^[a-z0-9][a-z0-9+#._-]{0,31}$/i.test(language.trim()) ? language.trim().toLowerCase() : ''

    function codeFence(text, language) {
      if (!text) return ''
      const delimiter = '`'.repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map(match => match[0].length + 1)))
      return delimiter + language + '\n' + text + '\n' + delimiter
    }

    function NativeCodeEditor({ text, language, onChange, onSend, onSelection }) {
      const ref = useRef(null)
      const editor = useRef(null)
      const latest = useRef(null)
      const synchronizing = useRef(false)
      latest.current = { text, language, onChange, onSend, onSelection }

      useLayoutEffect(() => {
        const host = ref.current
        const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
        const container = document.createElement('div')
        container.style.height = '100%'
        shadow.append(container)
        const { text: initialText, language: initialLanguage } = latest.current
        const instance = runtime.DSWTCodeMirror.mount(
          container, initialText, initialLanguage,
          value => { if (!synchronizing.current) latest.current.onChange(value) },
          () => latest.current.onSend(),
        )
        editor.current = instance
        const { view } = instance
        view.dispatch({ selection: { anchor: initialText.length } })
        function readSelection() {
          latest.current.onSelection(view.state.selection.main.head)
        }
        function onKey(event) {
          if (event.key === 'Enter') event.stopPropagation()
          readSelection()
        }
        host.addEventListener('keydown', onKey)
        host.addEventListener('keyup', readSelection)
        host.addEventListener('pointerup', readSelection)
        view.focus()
        readSelection()
        return () => {
          host.removeEventListener('keydown', onKey)
          host.removeEventListener('keyup', readSelection)
          host.removeEventListener('pointerup', readSelection)
          view.destroy()
          container.remove()
          editor.current = null
        }
      }, [])

      useLayoutEffect(() => editor.current?.setLanguage(language), [language])
      useLayoutEffect(() => {
        const view = editor.current?.view
        if (!view || view.state.doc.toString() === text) return
        synchronizing.current = true
        try {
          view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
        } finally {
          synchronizing.current = false
        }
      }, [text])
      return h('div', { ref, style: { minWidth: 0, minHeight: 0, flex: '1 1 0' } })
    }

    function CodePanel({ useInput, inputActions }) {
      const state = useStore()
      const draft = useInput(snapshot => snapshot?.draft ?? '')
      const hasChips = useInput(hasStructuredInput)
      const draftRev = useInput(snapshot => snapshot?.draftRev)
      const marker = useRef(null)
      const blocked = useRef(false)
      const drag = useRef(null)
      const [caret, setCaret] = useState(0)
      const [height, setHeight] = useState(null)
      const [large, setLarge] = useState(false)
      const [languageChoice, setLanguageChoice] = useState(null)
      const parsed = unfence(draft)
      const detectedLanguage = normalizeLanguage(parsed.lang || guessLanguage(parsed.text))
      const chosenLanguage = languageChoice || detectedLanguage
      const language = editorLanguages.includes(chosenLanguage) ? chosenLanguage : 'java'
      const active = state.codeMode && !hasChips

      useLayoutEffect(() => {
        if (state.codeMode && (hasChips || hasNativeQuote(marker.current))) store.patch({ codeMode: false })
      }, [draftRev, state.codeMode, hasChips])

      useEffect(() => {
        if (!draft) blocked.current = false
        if (hasChips || state.codeMode || blocked.current || hasNativeQuote(marker.current)) return
        const detected = guessLanguage(draft)
        if (parsed.lang || parsed.text !== draft || (detected && editorLanguages.includes(detected))) {
          store.patch({ codeMode: true })
        }
      }, [draft, state.codeMode, hasChips])

      const close = useCallback(() => {
        blocked.current = true
        setLanguageChoice(null)
        store.patch({ codeMode: false })
        const card = marker.current?.closest('[data-composer-card]')
        requestAnimationFrame(() => card?.querySelector('[data-composer-input]')?.focus({ preventScroll: true }))
      }, [])

      useEffect(() => {
        function onKey(event) {
          const card = marker.current?.closest('[data-composer-card]')
          if (!card || !(event.target instanceof Node) || !card.contains(event.target) || event.isComposing) return
          const toggle = event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.code === 'Space'
          if ((!toggle && !(active && event.key === 'Escape')) || hasChips || hasNativeQuote(marker.current)) return
          event.preventDefault()
          event.stopImmediatePropagation()
          if (event.repeat) return
          if (active) close()
          else store.patch({ codeMode: true })
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [active, close, hasChips])

      function send() {
        if (!parsed.text.trim()) return
        const fenced = codeFence(parsed.text, languageChoice || parsed.lang || detectedLanguage)
        if (fenced !== draft) inputActions.setDraft(fenced)
        close()
        queueMicrotask(() => inputActions.submit())
      }
      function startResize(event) {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { y: event.clientY, height: marker.current.getBoundingClientRect().height }
      }
      function resize(event) {
        if (!drag.current) return
        const pixels = drag.current.height + drag.current.y - event.clientY
        setHeight(Math.max(128, Math.min(innerHeight * .65, pixels)))
      }

      if (!active) return h('span', { hidden: true, ref: marker })

      const beforeCaret = parsed.text.slice(0, caret)
      return h('div', {
        ref: marker,
        'data-dsh-study-panel': '',
        'data-dsh-study-code': 'true',
        style: { ...panelStyle, height: height ?? (large ? 'min(62vh, 640px)' : 'min(34vh, 340px)') },
      },
        h('style', null, composerPanelCss),
        h('div', {
          title: '拖动调整代码编辑器高度',
          style: { height: 8, flexShrink: 0, cursor: 'ns-resize', background: '#38445d', touchAction: 'none' },
          onPointerDown: startResize, onPointerMove: resize,
          onLostPointerCapture: () => { drag.current = null },
        }),
        h('div', { style: panelBarStyle },
          h('span', { style: { color: '#9fb0cd', fontSize: 12 } }, '代码模式'),
          h('select', {
            value: languageChoice ?? (editorLanguages.includes(normalizeLanguage(parsed.lang)) ? normalizeLanguage(parsed.lang) : ''),
            onChange: event => {
              const value = event.target.value
              setLanguageChoice(value)
              if (parsed.text) inputActions.setDraft(codeFence(parsed.text, value))
            },
            'aria-label': '代码语言',
            style: { ...panelButtonStyle, padding: '2px 4px' },
          }, ['', ...editorLanguages].map(item => h('option', { key: item, value: item }, item || '自动'))),
          h('span', { style: { flex: 1 } }),
          h('button', { type: 'button', onClick: () => { setHeight(null); setLarge(value => !value) }, style: panelButtonStyle }, large ? '复原' : '放大'),
          h('button', { type: 'button', onClick: send, disabled: !parsed.text.trim(), style: panelButtonStyle }, '发送'),
          h('button', { type: 'button', onClick: close, style: panelButtonStyle }, '退出'),
        ),
        h(NativeCodeEditor, {
          text: parsed.text, language,
          onChange: value => inputActions.setDraft(codeFence(value, languageChoice || parsed.lang || detectedLanguage)),
          onSend: send, onSelection: setCaret,
        }),
        h('div', { style: statusStyle },
          h('span', null, `行 ${beforeCaret.split('\n').length}，列 ${beforeCaret.length - beforeCaret.lastIndexOf('\n')}`),
          h('span', { style: { marginLeft: 'auto' } }, 'Ctrl+Enter 发送 · Ctrl+Shift+Space 退出'),
        ),
      )
    }

    function InputDock(props) {
      if (props.inputActions === undefined || props.inputActions === null) return null
      return h(InputDockInner, {
        useInput: props.useInput,
        inputActions: props.inputActions,
        fallbackDraft: props.input?.draft ?? '',
      })
    }

    function InputDockInner({ useInput, inputActions, fallbackDraft }) {
      const state = useStore()
      const read = typeof useInput === 'function' ? useInput : readerFor(fallbackDraft)
      const draft = read((snapshot) => snapshot?.draft ?? '') ?? ''
      const hasChips = read(hasStructuredInput)
      const insertBlocked = Boolean(hasChips || draft.trim())
      const [insertNote, setInsertNote] = useState('')
      const insert = useCallback((code, language) => {
        if (insertBlocked || typeof code !== 'string' || !code.trim()) return
        const fence = codeFence(code.replace(/\s+$/, ''), validLanguage(language))
        const span = inputActions.captureInsertion()
        if (inputActions.insertText(fence, { ...span, start: span.end })) {
          setInsertNote('')
          store.patch({ codeMode: true })
        } else setInsertNote('输入框已变化，请重试')
      }, [insertBlocked, inputActions])

      useEffect(() => {
        const spec = state.autoStarter
        if (!spec) return
        store.patch({ autoStarter: null })
        if (hasChips || draft.trim() || typeof spec.starterCode !== 'string' || !spec.starterCode.trim()) return
        const instructions = Array.isArray(spec.instructions) ? spec.instructions : []
        const prefix = instructions.filter(t => typeof t === 'string' && t.trim()).map(t => '// ' + t.replace(/[\r\n]+/g, ' ')).join('\n')
        insert((prefix ? prefix + '\n' : '') + spec.starterCode, typeof spec.language === 'string' ? spec.language : '')
      }, [state.autoStarter])
      const bar = []
      if (state.requirements !== null) {
        bar.push(h(RequirementsCard, {
          key: 'req',
          spec: state.requirements,
          onInsert: insert,
          insertBlocked,
          onClose: () => { setInsertNote(''); store.patch({ requirements: null }) },
        }))
        if (insertNote) bar.push(h('div', { key: 'insert-note', role: 'status', style: { color: SOFT, fontSize: '11px' } }, insertNote))
      }
      if (bar.length === 0) return null
      return h('div', { 'data-dsh-study-panel': '', style: { margin: '0 10px', maxHeight: '30vh', overflowY: 'auto' } }, h('style', null, composerPanelCss), bar)
    }

    /* ------------------------------------------------------------------ *
     * 9. 注册
     * ------------------------------------------------------------------ */

    return {DsToolsFence,InputChips,CodePanel,InputDock,QuizDrawer};
    }
    const sessions=new Map();
    function sessionComponent(name, sendQuizReview){
      return function SessionComponent(props){
        const session=props.useSession(snapshot=>snapshot);
        const id=props.sessionId||session?.id;
        if(!id)return null;
        if(!sessions.has(id))sessions.set(id,createComponents());
        return h(sessions.get(id)[name], name === 'QuizDrawer' ? {...props, sessionId:id, sendQuizReview} : props);
      };
    }
    return {
      inject:['slots','sessions','conversation'],
      apply(ctx){
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = quizStyles
          document.head.append(style)
          return () => style.remove()
        })
        async function sendQuizReview(sessionId, text) {
          const scope = ctx.sessions.scope(sessionId)
          const conversation = scope?.get('conversation')
          if (!conversation) throw new Error('Session conversation unavailable')
          await conversation.send(text)
        }
        for(const [name,slot,order,key] of [
          ['DsToolsFence','conversation.chat.markdown.fence',0,'ds_tools'],
          ['InputChips','conversation.input.right',20],
          ['CodePanel','conversation.input.overlay',41],
          ['InputDock','conversation.input.overlay',40],
          ['QuizDrawer','conversation.composer.dock',50]
        ])ctx.slots.inject(slot,()=>ctx.slots.register({name:slot,id:'dsh-study-tools/'+name,order,...(key?{key}:{})},sessionComponent(name,sendQuizReview)));
        ctx.effect(()=>()=>sessions.clear());
      }
    };
  }
});
