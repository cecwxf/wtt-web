import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Copy, ExternalLink, KeyRound, Trash2 } from 'lucide-react'
import useSWR from 'swr'
import { Api, Directory, Profile, Routine, Schedule, Summary, Tr, stages } from './model'
import Face, { FacePicker } from './face'
import { executionOptions } from './adapters'
import s from './bot.module.css'

type Props = { tr: Tr; api: Api; finish: (id?: string) => void; fail: (error: unknown) => void }
export function NewBotDialog({tr, close, children,title}: {tr:Tr; close:()=>void; children:React.ReactNode;title?:string}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return ()=>el.close()
  },[])
  return <dialog ref={dialog} className={s.newDialog} aria-label={title||tr('创建新 Bot','Create new Bot')}
    onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <strong>{title||tr('创建新 Bot','Create new Bot')}</strong>
    {children}
  </dialog>
}
export function ProfileForm({
  tr,
  api,
  finish,
  fail,
  initial,
  fixed,
  directory,
  localAdapters,
  cancel,
}: Props & { initial: Profile; fixed?:boolean; directory?: Directory; localAdapters?:string[]; cancel?:()=>void }) {
  const [error, setError] = useState('')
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
      if(cancel) setError(e instanceof Error ? e.message : tr('创建失败','Creation failed'))
      else fail(e)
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
      <div className={s.faceDemo}><Face key={draft.avatar} index={draft.avatar} size={78}/></div>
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
      <FacePicker tr={tr} value={draft.avatar} onChange={avatar=>update({avatar})}/>
      <details className={s.moreSettings} open={!!draft.id}>
      <summary>{tr('高级设置','Advanced settings')}</summary>
      <label>
        {tr('Bot 指令', 'Bot instructions')}
        <textarea
          rows={3}
          maxLength={2000}
          value={draft.role}
          onChange={(e) => update({ role: e.target.value })}
        />
      </label>
      <label>
        {tr('固定记忆', 'Pinned notes')}
        <textarea
          rows={4}
          maxLength={4000}
          value={draft.memory}
          onChange={(e) => update({ memory: e.target.value })}
        />
      </label>
      {!fixed&&<label>
        {tr('模型', 'Model')}
        <select value={draft.model} onChange={(e) => update({ model: e.target.value as Profile['model'] })}>
          <option value="flash">DeepSeek Flash</option>
          <option value="pro">DeepSeek V4 Pro</option>
        </select>
      </label>}
      {!fixed&&!localAdapters&&<label>
        {tr('执行电脑', 'Computer')}
        <select value={draft.agent} onChange={(e) => update({ agent: e.target.value, workspace: '' })}>
          <option value="">{tr('Bot 独立执行', 'Bot only')}</option>
          {draft.agent && !agent && <option value={draft.agent}>{tr('不可用', 'Unavailable')}</option>}
          {executionOptions(directory?.agents || [],tr).map(([id,label]) => (
            <option value={id} key={id}>{label}</option>
          ))}
        </select>
      </label>}
      {!fixed&&!localAdapters && agent?.projects && (
        <label>
          {tr('工作区', 'Workspace')}
          <select value={draft.workspace} onChange={(e) => update({ workspace: e.target.value })}>
            <option value="">{tr('默认目录', 'Default folder')}</option>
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
      </details>
      {error && <small role="alert">{error}</small>}
      <div className={s.row}>
        {cancel && <button type="button" disabled={busy} onClick={cancel}>{tr('取消','Cancel')}</button>}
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

export function RoutineForm({ tr, api, finish, fail, id, prompt, mail, collaborators, knowledge }: Props & {
  id:string; prompt:string; mail?:boolean; collaborators?:Summary[]; knowledge?:boolean
}) {
  const [selected,pick]=useState<string[]>([])
  const [target, setTarget] = useState(prompt.match(/^\/(cloud|sandbox) /)?.[1] || '')
  const cloud = target === 'cloud'
  const [draft, set] = useState<Schedule>({
    time: '08:00',
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    prompt: prompt.replace(/^\/(cloud|sandbox) /, ''),
    repeat: 'daily',
  })
  const [busy, pending] = useState(false)
  const labels = stages(tr)
  const [trigger, setTrigger] = useState('time')
  const webhook = trigger !== 'time'
  const [sources,grant]=useState<string[]>(['calculate'])
  const mission = !webhook && target==='mission'
  const apps=useSWR<{id:string;available:boolean;connected:boolean}[]>(mission?['mission-apps',id]:null,()=>api('/apps'))
  const names:Record<string,string>={github:'GitHub',gmail:'Gmail','google-calendar':'Google Calendar','google-drive':'Google Drive'}
  const [field, setField] = useState('')
  const [value, setValue] = useState('')
  const [repo, setRepo] = useState('')
  const [event, setEvent] = useState('pr_ci')
  const [feishu, setFeishu] = useState(false)
  const [privateRepo, setPrivateRepo] = useState(false)
  const [connectURL,setConnectURL] = useState('')
  const githubApp=useSWR<{available:boolean;connected:boolean;install_url:string}>(
    trigger==='github'?['routine-github-app',api]:null,()=>api('/apps/github-private/status'),
    {refreshInterval:connectURL?4000:0,revalidateOnFocus:true})
  const [sender, setSender] = useState('')
  const [subject, setSubject] = useState('')
  return (
    <form
      className={s.form}
      onSubmit={async (e) => {
        e.preventDefault()
        pending(true)
        try {
          await api('/' + id + (mission?'/missions':'/routines'), 'POST', mission
            ? {...draft,prompt:draft.prompt.trim(),members:selected,sources}
            : webhook
            ? { repeat: trigger, prompt: draft.prompt.trim(), notify: trigger === 'github' && feishu ? 'feishu' : '',
                github_private: trigger==='github' && privateRepo && !event.startsWith('issue_'),
                filter_field: trigger === 'github' ? repo.trim() : trigger === 'email' ? sender.trim() : field.trim(),
                filter_value: trigger === 'github' ? event : trigger === 'email' ? subject : field.trim() ? value : '' }
            : { ...draft, prompt: (target ? '/'+target+' ' : '') + draft.prompt.trim() })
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
        <select value={trigger} onChange={e => setTrigger(e.target.value)}>
          <option value="time">{tr('定时', 'Schedule')}</option>
          <option value="webhook">Webhook</option>
          <option value="github">GitHub</option>
          {mail && <option value="email">{labels.email}</option>}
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
      {trigger === 'github' ? <>
        <label>{tr('仓库', 'Repository')}
          <input required maxLength={160} placeholder="owner/repository" value={repo} onChange={e => setRepo(e.target.value)}/>
        </label>
        <label>{tr('事件', 'Event')}
          <select value={event} onChange={e => setEvent(e.target.value)}>
            {['pr_ci', 'issue_opened', 'issue_assigned', 'pr_opened', 'pr_updated', 'pr_reopened', 'pr_ready', 'pr_merged', 'pr_closed', 'ci_failed', 'ci_succeeded'].map(kind =>
              <option key={kind} value={kind}>{labels[kind]}</option>
            )}
          </select>
        </label>
        <label className={s.check}><input type="checkbox" checked={feishu} onChange={e=>setFeishu(e.target.checked)}/>
          {tr('发送到已绑定的飞书私聊','Notify my connected Feishu chat')}
        </label>
        {!event.startsWith('issue_')&&<>
          <label className={s.check}><input type="checkbox" disabled={!githubApp.data?.available}
            checked={privateRepo} onChange={e=>setPrivateRepo(e.target.checked)}/>
            {tr('读取授权仓库的 PR diff 和 CI 日志片段','Read PR patches and CI log excerpts from authorized repos')}
          </label>
          {!githubApp.data?.available?<small>{tr('GitHub App 尚未配置','GitHub App not configured')}</small>:privateRepo&&<>
            {!githubApp.data.connected&&<a className={s.sourceLink} href={githubApp.data.install_url} target="_blank" rel="noreferrer">
              <ExternalLink size={14}/>{tr('在 GitHub 安装并选择仓库','Install on GitHub and choose repositories')}</a>}
            <button type="button" className={s.line} disabled={busy} onClick={async()=>{
              pending(true)
              try{
                const data=await api<{url:string}>('/apps/github-private','POST',{})
                const url=new URL(data.url)
                if(url.origin!=='https://www.ultraspace.ai'||url.pathname!=='/api/bot-oauth/github-private/start')throw Error('Invalid authorization URL')
                setConnectURL(url.href)
                window.open(url.href,'_blank','noopener,noreferrer')
              }catch(e){fail(e)}finally{pending(false)}
            }}><KeyRound size={14}/>{githubApp.data.connected?tr('重新授权 GitHub App','Reconnect GitHub App'):tr('授权 GitHub App','Authorize GitHub App')}</button>
            {connectURL&&!githubApp.data.connected&&<a href={connectURL} target="_blank" rel="noreferrer">{tr('继续在浏览器授权','Continue in browser')}</a>}
            <small>{tr('必要片段会发给 WTT 配置的模型分析；飞书只收状态和链接。',
              'Selected excerpts go to the configured AI model. Feishu receives status and links only.')}</small>
          </>}
        </>}
      </> : trigger === 'email' ? <>
        <label>{tr('发件人（可选）', 'Sender (optional)')}
          <input type="email" value={sender} maxLength={160} onChange={e => setSender(e.target.value)}/>
        </label>
        <label>{tr('主题包含（可选）', 'Subject contains (optional)')}
          <input value={subject} maxLength={300} onChange={e => setSubject(e.target.value)}/>
        </label>
      </> : webhook ? <>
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
        {tr('执行方式','Run with')}
        <select value={target} onChange={e=>setTarget(e.target.value)}>
          <option value="">DeepSeek</option>
          {collaborators!==undefined&&<option value="mission">{tr('持续目标 · 主 Bot','Mission · Primary Bot')}</option>}
          <option value="sandbox">{labels.sandbox} · Sandbox</option>
          <option value="cloud">{tr('云浏览器 · 只读公开网页','Cloud browser · Public pages only')}</option>
        </select>
      </label>
      {mission&&<section>
        <small>{tr('主 Bot 工具 · 只读','Primary tools · Read only')}</small>
        {Object.entries({calculate:tr('计算','Calculator'),documents:tr('本 Bot 的成果文件','Bot reports'),
          ...(knowledge?{knowledge:tr('个人知识库','Personal knowledge')}:{})}).map(([key,title])=>
          <label key={key}><input type="checkbox" checked={sources.includes(key)} onChange={e=>
            grant(e.target.checked?[...sources,key]:sources.filter(x=>x!==key))}/>{title}</label>)}
        {apps.data?.filter(a=>a.connected&&a.available&&names[a.id]).map(({id:key})=>
          <label key={key}><input type="checkbox" checked={sources.includes(key)} onChange={e=>
            grant(e.target.checked?[...sources,key]:sources.filter(x=>x!==key))}/>{names[key]}</label>)}
        {sources.some(key=>names[key])&&<small>{tr('每次运行读取所选应用，摘要用于本次协作。','Read selected apps each run and share summaries with collaborators.')}</small>}
        <small>{selected.length?tr('协作 Bot','Collaborators'):tr('主 Bot 独立执行 · 可选协作者','Primary Bot only · Optional collaborators')}</small>
        {collaborators?.map(item=><button type="button" key={item.id} className={s.line}
          aria-pressed={selected.includes(item.id)} disabled={!selected.includes(item.id)&&selected.length>=3}
          onClick={()=>pick(ids=>ids.includes(item.id)?ids.filter(id=>id!==item.id):[...ids,item.id])}>
          <Face index={item.avatar} size={20}/>{item.name}{selected.includes(item.id)&&<Check size={15}/>}
        </button>)}
      </section>}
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
      <fieldset className={s.clock}>
        <legend>{tr('时间', 'Time')} · {draft.zone}</legend>
        <div>
          {[tr('小时','Hour'),tr('分钟','Minute')].map((name,index)=>
            <span className={s.voiceSelect} key={name}>
              <select aria-label={name} value={draft.time.split(':')[index]} onChange={e=>{
                const parts=draft.time.split(':')
                parts[index]=e.target.value
                set({...draft,time:parts.join(':')})
              }}>
                {Array.from({length:index?60:24},(_,n)=><option key={n}>{String(n).padStart(2,'0')}</option>)}
              </select><ChevronDown size={15}/>
            </span>)}
        </div>
      </fieldset>
      </>}
      <button disabled={busy || !draft.prompt.trim() || (mission&&!selected.length&&!sources.length)} className={s.primary}>
        {mission?tr('创建持续目标','Create mission'):tr('创建例行任务', 'Create routine')}
      </button>
    </form>
  )
}

export function WebhookDetails({ tr, api, path, url, routine, refresh, fail }: Omit<Props, 'finish'> & {
  path: string; url: string; routine: Routine; refresh: () => Promise<unknown>
}) {
  const [key, setKey] = useState('')
  const [copied, setCopied] = useState('')
  const [busy, setBusy] = useState(false)
  const github = routine.repeat === 'github'
  const labels = stages(tr)
  function copy(value: string, field: string) {
    void navigator.clipboard.writeText(value).then(() => setCopied(field)).catch(fail)
  }
  return <details onToggle={e => { if (!e.currentTarget.open) { setKey(''); setCopied('') } }}>
    <summary>{labels[routine.repeat]}</summary>
    <div className={s.form}>
      <small>URL</small>
      <div className={s.fieldAction}>
        <label><input aria-label="URL" readOnly value={url} onFocus={e => e.currentTarget.select()}/></label>
        <button type="button" className={s.icon} title={tr('复制地址', 'Copy URL')}
          aria-label={tr('复制地址', 'Copy URL')} onClick={() => copy(url,'url')}>
          {copied === 'url' ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
      {github && routine.filter_field && <a target="_blank" rel="noreferrer"
        className={s.sourceLink}
        href={'https://github.com/' + routine.filter_field + '/settings/hooks/new'}>
        <ExternalLink size={14} />
        {tr('在 GitHub 添加 Webhook', 'Add webhook on GitHub')}
      </a>}
      {github ? <small>{routine.filter_field} · {labels[routine.filter_value || '']}{routine.notify==='feishu'?' · '+tr('飞书','Feishu'):''}</small>
        : routine.filter_field && <small>{routine.filter_field} = {JSON.stringify(routine.filter_value ?? '')}</small>}
      {key && <>
        <small>{github ? 'Secret' : 'Authorization'}</small>
        <div className={s.fieldAction}>
          <label><input aria-label={github ? 'Secret' : 'Authorization'} readOnly value={github ? key : 'Bearer ' + key}
            onFocus={e => e.currentTarget.select()}/></label>
          <button type="button" className={s.icon} title={tr('复制密钥', 'Copy key')}
            aria-label={tr('复制密钥', 'Copy key')} onClick={() => copy(key,'key')}>
            {copied === 'key' ? <Check size={16} /> : <Copy size={16} />}
          </button>
          {!github&&<button type="button" className={s.icon}
            title={tr('复制 Authorization 请求头','Copy Authorization header')}
            aria-label={tr('复制 Authorization 请求头','Copy Authorization header')}
            onClick={()=>copy('Authorization: Bearer '+key,'authorization')}>
            {copied==='authorization'?<Check size={16}/>:<Copy size={16}/>}
          </button>}
        </div>
        <small>{tr('密钥仅显示一次', 'Key shown once')}</small>
      </>}
      {github&&<small>{routine.filter_value==='pr_ci'?
        tr('GitHub：选择 Pull requests 和 Workflow runs，格式为 application/json。',
          'GitHub: select Pull requests and Workflow runs; use application/json.') :
        tr('GitHub：选择对应事件，格式为 application/json。','GitHub: select the matching event and application/json.')}</small>}
      <button type="button" className={s.line} disabled={busy} onClick={async () => {
        if ((routine.key_active || key) &&
            !confirm(tr('更换后旧密钥将立即失效。继续？', 'The old key will stop working immediately. Continue?'))) return
        setBusy(true)
        try {
          const data = await api<{ key: string }>(path + '/rotate', 'POST')
          setKey(data.key)
          setCopied('')
          await refresh()
        } catch (e) { fail(e) }
        finally { setBusy(false) }
      }}><KeyRound size={16} />{routine.key_active ? tr('更换密钥', 'Rotate key') : tr('生成密钥', 'Generate key')}</button>
    </div>
  </details>
}
