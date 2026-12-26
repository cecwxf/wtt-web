import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Api, Directory, Profile, Routine, Schedule, Tr, stages } from './model'
import Face from './face'
import s from './bot.module.css'

type Props = { tr: Tr; api: Api; finish: (id?: string) => void; fail: (error: unknown) => void }
export function ProfileForm({
  tr,
  api,
  finish,
  fail,
  initial,
  directory,
}: Props & { initial: Profile; directory?: Directory }) {
  const [draft, set] = useState(initial)
  const [busy, pending] = useState(false)
  const update = (data: Partial<Profile>) => set({ ...draft, ...data })
  const agent = directory?.agents.find((a) => a.id === draft.agent)
  async function save(remove = false) {
    if (
      remove &&
      !confirm(tr('删除这个 Bot、聊天记录和例行任务？', 'Delete this Bot, its history and routines?'))
    )
      return
    const { id, ...body } = draft
    pending(true)
    try {
      const result = await api<{ id: string }>(
        id ? '/' + id : '',
        remove ? 'DELETE' : id ? 'PUT' : 'POST',
        remove ? undefined : body,
      )
      finish(result.id)
    } catch (e) {
      fail(e)
    } finally {
      pending(false)
    }
  }
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className={s.faces}>
        {Array.from({ length: 8 }, (_, index) => (
          <button
            type="button"
            key={index}
            aria-label={tr('头像 ', 'Avatar ') + (index + 1)}
            aria-pressed={draft.avatar === index}
            onClick={() => update({ avatar: index })}
          >
            <Face index={index} size={29} />
          </button>
        ))}
      </div>
      <label>
        {tr('名字', 'Name')}
        <input
          required
          autoFocus
          maxLength={60}
          value={draft.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <label>
        {tr('职责', 'Role')}
        <textarea
          rows={3}
          maxLength={2000}
          value={draft.role}
          onChange={(e) => update({ role: e.target.value })}
        />
      </label>
      <label>
        {tr('记忆', 'Memory')}
        <textarea
          rows={4}
          maxLength={4000}
          value={draft.memory}
          onChange={(e) => update({ memory: e.target.value })}
        />
      </label>
      <label>
        {tr('模型', 'Model')}
        <select value={draft.model} onChange={(e) => update({ model: e.target.value as Profile['model'] })}>
          <option value="flash">DeepSeek Flash</option>
          <option value="pro">DeepSeek V4 Pro</option>
        </select>
      </label>
      <label>
        {tr('执行 Agent', 'Agent')}
        <select value={draft.agent} onChange={(e) => update({ agent: e.target.value, workspace: '' })}>
          <option value="">{tr('Bot 独立执行', 'Bot only')}</option>
          {draft.agent && !agent && <option value={draft.agent}>{tr('不可用', 'Unavailable')}</option>}
          {directory?.agents.map((a) => (
            <option value={a.id} key={a.id}>
              {[a.name, a.adapter, a.host].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
      </label>
      {agent?.projects && (
        <label>
          {tr('工作区', 'Workspace')}
          <select value={draft.workspace} onChange={(e) => update({ workspace: e.target.value })}>
            <option value="">{tr('Agent 默认目录', 'Agent default')}</option>
            {directory?.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={s.check}>
        <input
          type="checkbox"
          checked={draft.knowledge}
          onChange={(e) => update({ knowledge: e.target.checked })}
        />
        {tr('允许搜索个人知识库', 'Search personal knowledge')}
      </label>
      <div className={s.row}>
        {draft.id && (
          <button
            type="button"
            disabled={busy}
            title={tr('删除 Bot', 'Delete Bot')}
            onClick={() => void save(true)}
          >
            <Trash2 size={16} />
          </button>
        )}
        <button className={s.primary} disabled={busy || !draft.name.trim()}>
          {draft.id ? tr('保存', 'Save') : tr('创建 Bot', 'Create Bot')}
        </button>
      </div>
    </form>
  )
}

export function RoutineForm({ tr, api, finish, fail, id, prompt }: Props & { id: string; prompt: string }) {
  const [cloud, setCloud] = useState(prompt.startsWith('/cloud '))
  const [draft, set] = useState<Schedule>({
    time: '08:00',
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    prompt: prompt.replace(/^\/cloud /, ''),
    repeat: 'daily',
  })
  const [busy, pending] = useState(false)
  const labels = stages(tr)
  const [webhook, setWebhook] = useState(false)
  const [field, setField] = useState('')
  const [value, setValue] = useState('')
  return (
    <form
      className={s.form}
      onSubmit={async (e) => {
        e.preventDefault()
        pending(true)
        try {
          await api('/' + id + '/routines', 'POST', webhook
            ? { repeat: 'webhook', prompt: draft.prompt.trim(), filter_field: field.trim(), filter_value: field.trim() ? value : '' }
            : { ...draft, prompt: (cloud ? '/cloud ' : '') + draft.prompt.trim() })
          finish()
        } catch (err) {
          fail(err)
        } finally {
          pending(false)
        }
      }}
    >
      <label>
        {tr('触发方式', 'Trigger')}
        <select value={webhook ? 'webhook' : 'time'} onChange={e => setWebhook(e.target.value === 'webhook')}>
          <option value="time">{tr('定时', 'Schedule')}</option>
          <option value="webhook">Webhook</option>
        </select>
      </label>
      <label>
        {tr('任务', 'Task')}
        <textarea
          rows={5}
          required
          maxLength={!webhook && cloud ? 1200 : 3000}
          autoFocus
          value={draft.prompt}
          onChange={(e) => set({ ...draft, prompt: e.target.value })}
        />
      </label>
      {webhook ? <>
        <label>
          {tr('过滤字段（可选）', 'Filter field (optional)')}
          <input value={field} maxLength={160} placeholder="build.status" onChange={e => setField(e.target.value)}/>
        </label>
        {field.trim() && <label>
          {tr('匹配值', 'Expected value')}
          <input value={value} maxLength={300} onChange={e => setValue(e.target.value)}/>
        </label>}
      </> : <>
      <label>
        <input type="checkbox" checked={cloud} onChange={e=>setCloud(e.target.checked)}/>
        {tr('云浏览器 · 只读公开网页','Cloud browser · Public pages only')}
      </label>
      <label>
        {tr('重复', 'Repeat')}
        <select value={draft.repeat} onChange={(e) => set({ ...draft, repeat: e.target.value })}>
          {['once', 'daily', 'weekdays'].map((key) => (
            <option key={key} value={key}>
              {labels[key]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr('时间', 'Time')} · {draft.zone}
        <input
          type="time"
          value={draft.time}
          required
          onChange={(e) => set({ ...draft, time: e.target.value })}
        />
      </label>
      </>}
      <button disabled={busy || !draft.prompt.trim()} className={s.primary}>
        {tr('创建例行任务', 'Create routine')}
      </button>
    </form>
  )
}

export function WebhookDetails({ tr, api, path, url, routine, refresh, fail }: Omit<Props, 'finish'> & {
  path: string; url: string; routine: Routine; refresh: () => Promise<unknown>
}) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  return <details onToggle={e => { if (!e.currentTarget.open) setKey('') }}>
    <summary>Webhook</summary>
    <div className={s.form}>
      <label>URL<input readOnly value={url} onFocus={e => e.currentTarget.select()}/></label>
      <button type="button" className={s.line} onClick={() => void navigator.clipboard.writeText(url).catch(fail)}>
        {tr('复制地址', 'Copy URL')}
      </button>
      {routine.filter_field && <small>{routine.filter_field} = {JSON.stringify(routine.filter_value ?? '')}</small>}
      {key && <>
        <label>Authorization<input readOnly value={'Bearer ' + key} onFocus={e => e.currentTarget.select()}/></label>
        <small>{tr('密钥仅显示一次', 'Key shown once')}</small>
        <button type="button" className={s.line}
          onClick={() => void navigator.clipboard.writeText(key).catch(fail)}>
          {tr('复制密钥', 'Copy key')}
        </button>
      </>}
      <button type="button" className={s.line} disabled={busy} onClick={async () => {
        if ((routine.key_active || key) &&
            !confirm(tr('更换后旧密钥将立即失效。继续？', 'The old key will stop working immediately. Continue?'))) return
        setBusy(true)
        try {
          const data = await api<{ key: string }>(path + '/rotate', 'POST')
          setKey(data.key)
          await refresh()
        } catch (e) { fail(e) }
        finally { setBusy(false) }
      }}>{routine.key_active ? tr('更换密钥', 'Rotate key') : tr('生成密钥', 'Generate key')}</button>
    </div>
  </details>
}
