import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Eraser,
  Globe2,
  LoaderCircle,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react'
import { getDesktopBridge } from '@/lib/desktop'
import type { Api, Tr } from './model'
import s from './bot.module.css'

type Status = { origin: string; revision: number; busy: boolean; back: boolean; forward: boolean }
type Field = { id: number; label: string; kind: string; options: string[] }
type Snapshot = { ticket: string; revision: number; fields: Field[] }
type Plan = Snapshot & { actions: { id: number; value: string }[] }

export default function LiveBrowser({
  id,
  tr,
  api,
  refresh,
  busy,
  address,
}: {
  address: string
  id: string
  tr: Tr
  api: Api
  refresh: () => Promise<void>
  busy: boolean
}) {
  const bridge = getDesktopBridge()!.liveBrowser!
  const viewport = useRef<HTMLDivElement>(null)
  const active = useRef('')
  const [tab, setTab] = useState('')
  const [status, setStatus] = useState<Status>()
  const [editing, edit] = useState<string | null>(address || null)
  const [instruction, write] = useState('')
  const [message, say] = useState('')
  const [plan, preview] = useState<Plan>()
  const [pending, wait] = useState(false)
  const [clearing, clear] = useState(false)
  const error = tr(
    '无法打开，请检查 HTTPS 网址和本机连接。',
    'Check the HTTPS address and computer connection.',
  )
  const changed = tr('页面已变化，请核对网页后重新分析。', 'Page changed. Review the page and try again.')

  useEffect(() => {
    active.current = ''
    return () => {
      const previous = active.current
      active.current = 'disposed'
      if (previous) void bridge.command(previous, 'close').catch(() => {})
    }
  }, [bridge])
  useLayoutEffect(() => {
    if (!tab || !viewport.current) return
    const node = viewport.current
    let stopped = false
    function layout() {
      const { x, y, width, height } = node.getBoundingClientRect()
      void bridge.command(tab, 'bounds', { x, y, width, height }).catch(() => {})
    }
    const observer = new ResizeObserver(layout)
    observer.observe(node)
    window.addEventListener('resize', layout)
    layout()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await bridge.command<Status>(tab, 'status')
        if (stopped) return
        setStatus((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
        timer = setTimeout(poll, next.busy ? 300 : 750)
      } catch {
        if (!stopped && active.current === tab) {
          setTab('')
          setStatus(undefined)
          say(error)
        }
      }
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener('resize', layout)
    }
  }, [bridge, tab, error])
  useEffect(() => {
    preview(undefined)
    write('')
    clear(false)
    if (status?.revision) {
      edit(null)
      say('')
    }
  }, [status?.revision, tab])

  async function visit(raw: string) {
    if (!raw.trim()) return
    try {
      const url = new URL(raw.includes('://') ? raw.trim() : 'https://' + raw.trim())
      if (url.protocol !== 'https:' || url.username || url.password || url.port) throw Error()
      edit(null)
      say('')
      preview(undefined)
      if (tab) await bridge.command(tab, 'navigate', url.href)
      else {
        const next = await bridge.open(id, url.href)
        if (active.current === 'disposed') return void bridge.command(next, 'close')
        active.current = next
        setTab(next)
      }
    } catch {
      say(error)
    }
  }
  async function forget() {
    active.current = ''
    setTab('')
    setStatus(undefined)
    edit(null)
    try {
      await bridge.command(tab, 'clear')
      say(tr('已清除此 Bot 的网站数据。', 'Site data cleared for this Bot.'))
    } catch {
      say(tr('未能清除网站数据。', 'Could not clear site data.'))
    }
  }
  async function review() {
    wait(true)
    say('')
    try {
      const snap = await bridge.command<Snapshot>(tab, 'inspect')
      if (!snap.fields.length)
        return say(
          tr(
            '没有可填写的普通字段。请手动操作登录或敏感表单。',
            'No supported fields. Handle sign-in and sensitive forms manually.',
          ),
        )
      const result = await api<Pick<Plan, 'actions'>>('/' + id + '/form-plan', 'POST', {
        instruction,
        fields: snap.fields,
      })
      void refresh().catch(() => {})
      const now = await bridge.command<Status>(tab, 'status')
      if (active.current !== tab) return
      if (now.revision !== snap.revision || now.busy) return say(changed)
      if (!result.actions.length)
        return say(tr('未匹配到字段，请明确字段名和内容。', 'No match. Specify the field names and values.'))
      preview({ ...snap, ...result })
    } catch {
      say(
        tr(
          '分析失败，请确认网页已加载且 Bot 空闲。',
          'Check that the page is loaded and the Bot is available.',
        ),
      )
    } finally {
      wait(false)
    }
  }
  async function fill() {
    if (!plan) return
    wait(true)
    preview(undefined)
    try {
      const n = await bridge.command<number>(tab, 'apply', { ticket: plan.ticket, actions: plan.actions })
      say(tr('已应用 ' + n + ' 项，请核对网页。', 'Applied ' + n + ' changes. Check the page.'))
      write('')
    } catch {
      say(changed)
    } finally {
      wait(false)
    }
  }
  const cancel = tr('取消', 'Cancel')
  const reset = tr('清除此 Bot 所有网站的登录和数据', 'Clear all site data and logins for this Bot')
  const generate = tr('预览填写方案', 'Preview changes')
  function display(field: Field, value: string) {
    if (field.kind === 'expand') return value === 'true' ? tr('展开','Expand') : tr('收起','Collapse')
    if (['checkbox','radio'].includes(field.kind))
      return value === 'true' ? tr('选中','Select') : tr('取消选中','Deselect')
    return value || tr('清空','Clear')
  }
  return (
    <>
      <form
        className={s.browserBar}
        onSubmit={(e) => {
          e.preventDefault()
          void visit(editing ?? status?.origin ?? '')
        }}
      >
        {(['back', 'forward', 'reload'] as const).map((op, i) => {
          const title = [tr('后退', 'Back'), tr('前进', 'Forward'), tr('刷新', 'Reload')][i]
          const Icon = [ArrowLeft, ArrowRight, RotateCw][i]
          return (
            <button
              type="button"
              key={op}
              title={title}
              aria-label={title}
              disabled={!tab || (op !== 'reload' && !status?.[op])}
              onClick={() => {
                edit(null)
                say('')
                void bridge.command(tab, op).catch(() => say(error))
              }}
            >
              <Icon />
            </button>
          )
        })}
        <input
          autoFocus
          aria-label={tr('网址', 'Website')}
          placeholder="https://"
          spellCheck={false}
          autoComplete="off"
          value={editing ?? status?.origin ?? ''}
          onFocus={(e) => e.target.select()}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              edit(null)
              e.currentTarget.blur()
            }
          }}
        />
        <button title={tr('访问', 'Go')} aria-label={tr('访问', 'Go')}>
          <ArrowRight />
        </button>
        {tab && (
          <button type="button" title={reset} aria-label={reset} onClick={() => clear(!clearing)}>
            <Eraser />
          </button>
        )}
      </form>
      {editing !== null && status?.origin && (
        <div className={s.browserBar}>
          <span>{tr('当前网页：','Current site: ')}{status.origin}</span>
          <button onClick={()=>edit(null)}>{cancel}</button>
        </div>
      )}
      {clearing ? (
        <div className={s.browserBar}>
          <span>{reset}?</span>
          <button onClick={() => clear(false)}>{cancel}</button>
          <button className={s.confirm} onClick={forget}>
            {tr('清除', 'Clear')}
          </button>
        </div>
      ) : tab && plan ? (
        <div className={s.proposal}>
          <dl>
            {plan.actions.map((a) => (
              <div key={a.id}>
                <dt>{plan.fields[a.id].label}</dt>
                <dd>{display(plan.fields[a.id], a.value)}</dd>
              </div>
            ))}
          </dl>
          <div className={s.browserBar}>
            <span>{tr('网页可能自动保存', 'Sites may auto-save')}</span>
            <button onClick={() => preview(undefined)}>{cancel}</button>
            <button className={s.confirm} disabled={editing !== null || status?.busy} onClick={fill}>
              <Check />
              {tr('确认填写', 'Apply edits')}
            </button>
          </div>
        </div>
      ) : (
        tab && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!pending && !busy && status?.origin && !status.busy && editing === null && instruction.trim()) void review()
            }}
          >
            <div className={s.browserBar}>
              <Sparkles size={16} />
              <input
                aria-label={generate}
                placeholder={tr('告诉 Bot 要填什么…', 'What should I fill in?')}
                disabled={pending}
                value={instruction}
                maxLength={1200}
                onChange={(e) => {
                  write(e.target.value)
                  say('')
                }}
              />
              <button
                title={generate}
                aria-label={generate}
                disabled={!instruction.trim() || busy || pending || !status?.origin || status.busy || editing !== null}
                className={s.confirm}
              >
                {pending ? <LoaderCircle className={s.turn} /> : <ArrowUp />}
              </button>
            </div>
            {(instruction || pending) && (
              <small className={s.disclosure}>
                {pending
                  ? tr('正在分析…', 'Analyzing…')
                  : tr(
                      '指令、字段名和选项会发送至 DeepSeek。请勿输入隐私信息。',
                      'DeepSeek receives instructions, labels and options. Omit private data.',
                    )}
              </small>
            )}
          </form>
        )
      )}
      {message && (
        <div role="status" className={s.browserBar}>
          <span>{message}</span>
          <button title={tr('关闭', 'Close')} onClick={() => say('')}>
            <X />
          </button>
        </div>
      )}
      <div className={s.pageView} data-loading={!!status?.busy} ref={viewport}>
        {!tab && (
          <div className={s.start}>
            <Globe2 size={38} />
            <strong>{tr('在本机浏览', 'Browse on this computer')}</strong>
            <small>
              {tr(
                '请在网页内登录。网站允许保留的登录状态按账号和 Bot 分开存放在本机，未额外加密。',
                'Sign in on the site. Supported logins stay on this computer per account and Bot, without added encryption.',
              )}
            </small>
          </div>
        )}
      </div>
    </>
  )
}
