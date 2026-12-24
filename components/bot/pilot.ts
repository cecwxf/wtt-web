import type { Api, Tr } from './model'

export type BrowserStatus = {
  origin: string
  revision: number
  busy: boolean
  back: boolean
  forward: boolean
  agent?: boolean
  driver?: string
  error?: number
}
type Command = <T = void>(op: string, data?: unknown) => Promise<T>
type Page = {
  buttons?: string[]
  uploads?: string[]
  downloads?: string[]
  up: boolean
  down: boolean
  text: string
  links: string[]
  fields: { id: number; kind: string; label: string; options: string[] }[]
}
type View = { ticket: string; page: Page; blocked?: boolean; challenge?:boolean; recovering?: boolean }
type Decision = {
  kind:
    | 'open'
    | 'edit'
    | 'down'
    | 'up'
    | 'back'
    | 'wait'
    | 'handoff'
    | 'finish'
    | 'press'
    | 'upload'
    | 'download'
  content?: string
  index: number
  value: string
  note: string
}
type Phase = 'running' | 'paused' | 'approval' | 'done' | 'stopped' | 'failed'
export type Progress = {
  phase: Phase
  lines: string[]
  step: number
  limit: number
  answer: string
  proposal: string
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function outputName(goal: string) {
  if (!/保存|写入|写成|整理|生成|导出|交付|制作|另存|创建|做成|save|export|write|create|generate/i.test(goal))
    return ''
  const text = goal.replace(/https?:\/\/[!-~]+/g, '')
  const names = Array.from(text.matchAll(/([a-z0-9_][a-z0-9_.-]{0,90}\.(?:md|txt|json|csv|xlsx))\b/gi))
  return (
    names.at(-1)?.[1] ||
    (/excel|xlsx/i.test(text)
      ? 'results.xlsx'
      : /csv/i.test(text)
        ? 'results.csv'
        : /markdown/i.test(text)
          ? 'results.md'
          : '')
  )
}

// Preserve native indices when hiding previously traversed edges from the model.
export function availableLinks(page: Pick<Page, 'text' | 'links'>, visited: Set<string>) {
  const key = JSON.stringify([page.text.slice(0, 900), page.links])
  return page.links
    .map((label, index) => ({ label, index, edge: key + ':' + index }))
    .filter((link) => !visited.has(link.edge))
}

export function autoEdit(kind: string, label: string) {
  return (
    kind === 'expand' ||
    (kind === 'select' && /^(sort( by| products)?|排序|按价格排序|商品排序)[:： ]*$/i.test(label))
  )
}

// Restrict explicit click instructions to the next unique visible label.
// The DOM index stays local, even if a failed earlier link was filtered out.
export function requestedLinks(goal: string, links: ReturnType<typeof availableLinks>) {
  const text = goal.replace(/https?:\/\/[!-~]+/g, '').toLowerCase()
  const matches = links.flatMap(link => {
    const label = link.label.trim().toLowerCase()
    if (!label || links.filter(item => item.label.trim().toLowerCase() === label).length !== 1) return []
    const at = text.indexOf(label)
    if (at < 0 || /[a-z0-9]/.test(text[at+label.length] || '')) return []
    const prefix = text.slice(Math.max(0,at-24),at)
    if (!/(?:点击|点开|进入|click|follow|open)\s*(?:the\s+)?[「“"']?\s*$/.test(prefix) ||
        /(?:不要|禁止|不允许|勿|not|don't)/.test(prefix)) return []
    return [{at,link}]
  }).sort((a,b)=>a.at-b.at)
  return matches.length ? [matches[0].link] : links
}

export function scrollOptions(page: Page, seen: Set<string>) {
  const key = JSON.stringify([page.text, page.links, page.up, page.down])
  return {
    key,
    up: page.up && !seen.has(key + 'up'),
    down: page.down && !seen.has(key + 'down'),
  }
}

export function createPilot(
  goal: string,
  origin: string,
  command: Command,
  api: Api,
  root: string,
  tr: Tr,
  show: (p: Progress) => void,
  refresh: () => Promise<void>,
  chat?: { reference: string;checkpoint?:string },
) {
  const state: Progress = { phase: 'running', lines: [], step: 0, limit: chat ? 32 : 12, answer: '', proposal: '' }
  const history: string[] = []
  const visited = new Set<string>()
  const scrolled = new Set<string>()
  const products = new Set<string>()
  let key = '',
    rid = chat?.checkpoint || '',
    paused = false,
    ended = false,
    approved = false,
    started = false
  let generation = 0,
    finishing = false
  const duration = chat ? 890000 : 295000
  const deadline = Date.now() + duration
  let revision = 0, saved = ''
  function update(line?: string) {
    if (line) state.lines = [...state.lines, line].slice(-48)
    const signature=state.phase+':'+origin+':'+goal
    if (chat && rid && !ended && signature!==saved) {
      saved=signature
      const version=++revision
      void api(root+'/browser/'+rid+'/checkpoint','POST',{
        prompt:goal, phase:state.phase,sequence:state.step,revision:version,origin
      }).catch(()=>{if(version===revision)saved=''})
    }
    show({ ...state })
  }
  function release() {
    generation++
    if (key) void command('release', { key }).catch(() => {})
    key = ''
    state.proposal = ''
    approved = false
  }
  function cancel() {
    if (rid)
      void api(root + '/runs/' + rid + '/cancel', 'POST')
        .catch(() => {})
        .finally(() => refresh().catch(() => {}))
  }
  function stop(reason = '', local = false) {
    if (ended) return
    ended = true
    release()
    state.phase = reason ? 'failed' : 'stopped'
    update(reason || tr('已停止', 'Stopped'))
    if (!local) cancel()
  }
  function pause(reason = tr('已接管，可手动操作', 'You have control')) {
    if (ended || paused || finishing) return
    release()
    paused = true
    state.phase = 'paused'
    update(reason)
  }
  function resume() {
    if (!paused || ended) return
    paused = false
    state.phase = 'running'
    history.push('User took control. Recheck the current page before continuing.')
    update(tr('继续，重新查看网页', 'Resuming from current page'))
  }
  function accept() {
    if (state.phase !== 'approval' || ended) return
    approved = true
    state.phase = 'running'
    state.proposal = ''
    update()
  }
  function revise(text: string) {
    const next = goal + '\n' + tr('追加：', 'Update: ') + text.trim()
    if (ended || finishing || !text.trim() || next.length > 1200) return false
    const keepPaused = paused
    pause(tr('已撤销上一步计划', 'Previous plan withdrawn'))
    goal = next
    visited.clear()
    products.clear()
    scrolled.clear()
    update(tr('已追加：', 'Updated: ') + text.trim().slice(0, 80))
    if (!keepPaused) resume()
    return true
  }
  function monitor(s: BrowserStatus) {
    if (key && s.driver !== key && !paused && !ended) pause()
  }
  const timeout = tr('已到时间或步数上限', 'Time or step limit reached')
  const unavailable = tr('连接中断，已停止。请检查页面后重试。', 'Connection lost. Check the page and retry.')
  const remember = (line: string) => {
    history.push(line.slice(0, 700))
  }

  async function run() {
    if (started) return
    if(chat?.checkpoint){
      state.limit=32
      history.push('Resuming a read-only task from the approved site. Recheck current evidence. Never repeat edits or transfers.')
    }
    started = true
    let failures = 0,
      previous = '',
      repeated = 0,
      loading = 0
    const timer = setTimeout(() => stop(timeout), duration)
    try {
      while (!ended && Date.now() < deadline) {
        if (paused) {
          await sleep(180)
          continue
        }
        if (state.step >= state.limit) return stop(timeout)
        const epoch = generation
        const stale = () => ended || generation !== epoch
        let requested = false,
          editing = false
        try {
          const s = await command<BrowserStatus>('status')
          if (stale()) continue
          if (s.busy) {
            if (++loading > 50) pause(tr('加载超时，请接管', 'Page timed out. Take over.'))
            await sleep(300)
            continue
          }
          loading = 0
          if (s.origin !== origin) {
            pause(tr('已离开授权网站，请返回后继续', 'Return to the approved site to continue'))
            continue
          }
          if (!key) {
            const candidate = crypto.randomUUID()
            const ok = await command<boolean>('drive', {
              key: candidate,
              origin,
              revision: s.revision,
              zh: tr('zh', 'en') === 'zh',
            })
            if (stale()) {
              void command('release', { key: candidate }).catch(() => {})
              continue
            }
            if (!ok) return stop()
            key = candidate
          } else if (s.driver !== key) {
            pause()
            continue
          }
          update(tr('查看当前页面', 'Reading page'))
          const wanted=goal.match(/(?:前\s*|\b(?:first|top)\s+)([1-9]\d?|[一二三四五六七八九十])(?=\s*(?:本|行|条|件|款|项|个|名|\b))/i)?.[1]
          const count = wanted && /price|价格|标价|售价/i.test(goal) ? Number(wanted)||'一二三四五六七八九十'.indexOf(wanted)+1 : 0
          const intro = /第一段|首段|简介|正文|摘要|\b(paragraph|intro|introduction|summary)\b/i.test(goal)
          const view = await command<View>('observe', { key,count,intro })
          if (stale()) continue
          if (!rid && chat) {
            requested=true
            const task=await api<{id:string;limit:number}>(root+'/browser','POST',{prompt:goal})
            rid=task.id
            state.limit=task.limit
            if(ended){cancel();return}
            requested=false
            void refresh().catch(()=>{})
            update()
            if(stale())continue
          }
          if (view.blocked) {
            pause(view.challenge?tr('网站要求人机验证，请手动完成后继续','Complete verification before resuming'):tr('登录、敏感或不可用页面，请手动操作', 'Restricted or unavailable page. Take over.'))
            continue
          }
          if (view.recovering) {
            remember('Page failed. Returned to previous page. Avoid failed link.')
            update(tr('加载失败，已退回上一页', 'Page failed. Returning to previous page'))
            await sleep(850)
            continue
          }
          const searchSite = origin === 'https://html.duckduckgo.com'
          if (/complete the following challenge|bots use duckduckgo too|verify (?:that )?you are human|confirm (?:that )?you are (?:a )?human|not a robot|人机验证|安全验证|请完成验证/i.test(view.page.text) ||
              (searchSite && !view.page.links.length && view.page.fields.some(item=>item.kind==='checkbox'))) {
            pause(tr('网站要求人机验证，请手动完成后继续','Complete the site verification manually, then resume'))
            continue
          }
          if (searchSite) {
            if(!view.page.links.some(label=>label.includes(' · '))){
              pause(tr('没有可核对的搜索结果，请检查页面后继续','No verifiable search results. Review the page to continue.'))
              continue
            }
            view.page.fields = []
            view.page.buttons = []
            view.page.downloads = []
            view.page.uploads = []
          }
          if (!rid) {
            requested = true
            const task = await api<{ id: string; limit: number }>(
              root + '/browser',
              'POST',
              chat ? { prompt: goal } : undefined,
            )
            rid = task.id
            state.limit = task.limit
            if (ended) {
              cancel()
              return
            }
            void refresh().catch(() => {})
            requested = false
            if (stale()) continue
          }
          const page = view.page
          const scroll = scrollOptions(page, scrolled)
          const revisiting = scroll.up !== page.up || scroll.down !== page.down
          page.up = scroll.up
          page.down = scroll.down
          const links = requestedLinks(goal,availableLinks(page, visited))
          page.links = links.map((link) => link.label)
          while (JSON.stringify(page).length > 14500 && page.fields.length) page.fields.pop()
          const observations = history.slice(-9)
          for (const row of page.text.split('\n')) {
            if (row.startsWith('Product: ') && row.includes(' | Price: ') && products.size < 16)
              products.add(row)
          }
          if (products.size)
            observations.push(('Products observed on this page in order:\n'+Array.from(products).join('\n')).slice(0,680))
          // Only expose the consented origin. Paths and queries can include private identifiers.
          observations.push('Browser-verified current site (origin only): '+origin)
          if (!outputName(goal) && /下载|download/i.test(goal))
            observations.push('Download saves to the selected local path, not the workspace. Successful download is sufficient; do not attempt to read its content.')
          if(links.length) observations.push('Current zero-based link indices (data only): '+links.map((item,i)=>i+': '+item.label).join(' | ').slice(0,620))
          if (revisiting)
            observations.push(
              'Already observed this viewport. Use evidence from prior views and finish, or hand off if not enough evidence. Do not repeat scrolling.',
            )
          if (visited.size)
            observations.push(
              'Previously traversed links are omitted on return. Finish now if the observed goal is met; do not revisit completed pages.',
            )
          const output = chat ? outputName(goal) : ''
          const body = {
            sequence: ++state.step,
            goal,
            page,
            history: observations,
            output,
            reference: chat?.reference,
          }
          update(tr('正在规划下一步', 'Planning next step'))
          requested = true
          const request = () =>
            api<{ decision: Decision | null }>(root + '/browser/' + rid + '/step', 'POST', body)
          let response
          try {
            response = await request()
          } catch {
            if (stale()) continue
            update(tr('连接中断，正在重连', 'Reconnecting'))
            await sleep(1300)
            if (stale()) continue
            response = await request()
          }
          requested = false
          if (stale()) continue
          const d = response.decision
          if(d?.kind==='finish' && /未通过浏览器|无法.{0,15}(?:确认|验证|完成|获取)|could not verify|unable to verify/i.test(d.note)){
            pause(d.note)
            continue
          }
          if (!d) {
            if (output)
              remember(
                'Invalid tool response. On finish put complete raw file data in content, not note. For CSV and Excel, include header and actual line breaks. Do not repeat completed edits.',
              )
            throw Error('retry')
          }
          const field = page.fields[d.index]
          if(chat?.checkpoint && ['upload','download','edit','press'].includes(d.kind)){
            pause(tr('恢复的任务只允许读取，请手动核对后另开操作','Resumed tasks are read-only. Start a new task to make changes.'))
            continue
          }
          const target =
            d.kind === 'edit'
              ? field.label
              : d.kind === 'open'
                ? page.links[d.index]
                : d.kind === 'press'
                  ? page.buttons?.[d.index]
                  : d.kind === 'upload'
                    ? page.uploads?.[d.index]
                    : d.kind === 'download'
                      ? page.downloads?.[d.index]
                      : ''
          const signature = JSON.stringify([d.kind, target, d.value, page.text.slice(0, 420)])
          repeated = signature === previous ? repeated + 1 : 0
          if (repeated >= 2) {
            pause(tr('页面没有进展，请接管', 'No progress. Take over.'))
            repeated = 0
            continue
          }
          if (repeated && !['finish', 'wait', 'down', 'up'].includes(d.kind)) throw Error('repeat')
          if (
            (d.kind === 'edit' && !autoEdit(field.kind, field.label)) ||
            ['press', 'upload', 'download'].includes(d.kind)
          ) {
            state.phase = 'approval'
            state.proposal =
              origin +
              ' · ' +
              (d.kind === 'edit'
                ? field.label + ' → ' + (d.value || tr('清空', 'Clear'))
                : (d.kind === 'upload'
                    ? tr('选择上传文件', 'Choose upload')
                    : d.kind === 'download'
                      ? tr('下载', 'Download')
                      : tr('点击', 'Press')) +
                  ' · ' +
                  target)
            update(tr('等待确认', 'Review action'))
            while (!stale() && !approved) await sleep(120)
            if (stale()) continue
            approved = false
          }
          const verbs = {
            press: tr('点击', 'Press'),
            upload: tr('选择文件', 'Choose file'),
            download: tr('保存文件', 'Save file'),
            open: tr('打开', 'Open'),
            edit: tr('调整', 'Change'),
            up: tr('向上滚动', 'Scroll up'),
            down: tr('向下滚动', 'Scroll down'),
            wait: tr('等待页面更新', 'Waiting for page'),
            back: tr('返回上一页', 'Go back'),
            finish: tr('核对结果', 'Checking result'),
            handoff: tr('需要接管', 'Take over'),
          }
          const label = verbs[d.kind] + (target ? ' · ' + target : '')
          update(label)
          editing = ['edit', 'upload', 'download', 'press'].includes(d.kind)
          const index = d.kind === 'open' ? links[d.index].index : d.index
          const result = await command<{ cancelled?: boolean; next?: string } | undefined>('act', {
            key,
            ticket: view.ticket,
            kind: d.kind,
            index,
            value: d.value,
            zh: tr('zh', 'en') === 'zh',
          })
          if (stale()) continue
          if (result?.cancelled) {
            pause(tr('操作已取消', 'Action cancelled'))
            continue
          }
          if (result?.next) {
            origin = result.next
            release()
            visited.clear()
            scrolled.clear()
            history.length = 0
            update(tr('切换站点', 'New site') + ' · ' + origin)
            await sleep(800)
            continue
          }
          previous = signature
          if (['edit','press','open','back'].includes(d.kind)) products.clear()
          if (d.kind === 'open') visited.add(links[d.index].edge)
          if (d.kind === 'up' || d.kind === 'down') scrolled.add(scroll.key + d.kind)
          if (d.kind === 'edit' || d.kind === 'open' || d.kind === 'back') scrolled.clear()
          if (d.kind === 'finish') {
            requested = true
            finishing = true
            await api(
              root + '/browser/' + rid + '/complete',
              'POST',
              chat
                ? {
                    sequence: body.sequence,
                    prompt: goal,
                    answer: d.note,
                    name: output,
                    content: output ? d.content : '',
                  }
                : undefined,
            )
            if (!stale()) {
              ended = true
              release()
              state.phase = 'done'
              state.answer = d.note
              update(tr('已完成', 'Done'))
            } else if (!ended) stop(tr('已接管，结果未采用', 'Result discarded after takeover'), true)
            void refresh().catch(() => {})
            return
          }
          if (d.kind === 'handoff') {
            pause(d.note)
            continue
          }
          remember(
            'Observed before action: ' +
              page.text.slice(0, 270) +
              '\nExecuted: ' +
              d.kind +
              ' ' +
              target +
              (d.kind === 'edit'
                ? ' applied successfully' +
                  (field.kind === 'select' ? ' option ' + d.value : '') +
                  '; input values excluded from observations. Check the new order in visible text, not the selector.'
                : '') +
              '\nNotes: ' +
              d.note.slice(0, 160),
          )
          failures = 0
          await sleep(d.kind === 'wait' ? 1600 : 720)
        } catch {
          if (ended) return
          if (stale()) continue
          if (requested) return stop(unavailable)
          if (editing) {
            pause(tr('未确认修改结果，请人工核对', 'Edit uncertain. Check the page.'))
            continue
          }
          if (++failures > 2) {
            pause(tr('两次恢复未成功，已交还控制', 'Recovery limit reached. Take over.'))
            failures = 0
            continue
          }
          remember('Last step failed or page changed. Inspect again and choose another valid action.')
          update(tr('重新读取并规划', 'Rechecking and replanning') + ' · ' + failures + '/2')
          await sleep(700 * failures)
        }
      }
      if (!ended) stop(timeout)
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    revise,
    get goal() {
      return goal
    },
    run,
    pause,
    resume,
    accept,
    monitor,
    stop,
    get id() {
      return rid
    },
  }
}
