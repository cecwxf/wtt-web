export type Binding = {
  target:'device'|'cloud'|'ssh'
  device?:string|null
  profile?:string|null
  adapter:'bot'|import('./adapters').Adapter
  model:string
  effort?:string|null
  version:number
  host?:string
  platform?:string
}
export type Profile = {
  id: string
  name: string
  avatar: number
  role: string
  model: 'flash' | 'pro'
  agent: string
  workspace: string
  knowledge: boolean
  memory: string
}
export type Summary = Pick<Profile, 'id' | 'name' | 'role' | 'avatar'> & {
  binding?:Binding
  primary?: boolean
  teamRunning?: boolean
  deviceClaim?: boolean
  inbox?:string
  latest?: string
  status?: string
  preview?: string
  unread: boolean
  section?: string
  marked?: boolean
  hidden?: boolean
  pinned?: boolean
  updated: string
}
export type Schedule = {
  time: string; zone: string; repeat: string; prompt: string; collaborators?:string[]; sources?:string[]
  filter_field?: string; filter_value?: string
}
export type Routine = Schedule & { id: string; due: string | null; paused: boolean; error: string; key_active?: boolean; email_address?: string; notify?:'feishu'|'' }
export type WindowReference={app:string;title?:string;url?:string;text?:string;selected?:boolean
  element?:{role:string;label?:string;link?:string;ancestors?:string[];row_cells?:{column:string;text:string}[]}}
export type Run = {
  outcome?:string
  updates?:import('./steering').Update[]
  id: string
  request_id?:string
  location?:{host?:string;source?:string;device?:string;adapter?:string;place?:string}
  reaction?:string
  quote?:{id:string;text:string;side?:'prompt'|'answer'}
  prompt: string
  answer: string
  status: string
  filename?: string
  deliveries?:Run['attachments']
  attachments?: {name:string;upload_id?:string;size?:number;kind?:string;partial?:boolean;expires?:string;window?:WindowReference}[]
  tokens: number
  created: string
  updated: string
  model: string
  steps: { name: string; surface?:'browser'|'screen'|'controls'; count?:number; checked?:number; reused?:number; deferred?:number; review?:boolean;
    recovered?:number; unresolved?:number; cause?:string; unknown?:boolean; place?:string;
    provider?:string; native?:boolean; multiple?:boolean; app?:string;
    items?:{text:string;state:'completed'|'in_progress'|'pending'}[]; completed?:number; outcome?:string;
    card?:string; remote_ssh?:boolean; adapter?:string; device?: string; source?: string; at?: string; files?: string[]; url?: string; title?: string; shot?: string; chat?:boolean; child?:string; bot?:string; recipient?:string;resume?:string;summary?:string;automatic?:boolean;previous?:string;origin?:string }[]
  artifact: { name?: string; content?: string }
  action: {
    app?:string
    selected_cli?:boolean
    coordinated?:boolean
    durable?:boolean
    partial?:boolean
    consult?:string
    remote_state?:string
    github?:{repository:string;kind:string;title:string;url:string;branch?:string;number?:number;conclusion?:string}
    github_followup?:boolean
    agent_model?:string
    cloud?:boolean
    sandbox?:boolean
    outputs?:{path:string;size:number;version:string}[]
    placement?:'auto'|'explicit'
    round?:number
    resume?:string
    goal_calls?:{step_id:string|null;role:string;status:string}[]
    dispatch?:{place:string;agent:string}
    mission?:string
    crew?:{id:string;name:string;place?:string;agent?:string;online_desktop?:string}[]
    followup?:boolean
    tasks?:{member:number;task:string;after:number[];status:string;retried?:boolean;receipt_count?:number;receipt_only?:boolean;tokens?:number;spent?:number;child?:string;evidence?:string[];
      revised_inspection?:string;handoffs?:{from:number;child:string;reason:string;exit?:number}[]}[]
    phase?:string
    samples?:number
    completed?:number
    interactive?:boolean
    computer?:boolean
    fallback?:boolean
    sequence?:number
    source?:string
    sender?:string
    parent?:string
    origin?:string
    progress?:string
    kind?: string
    device?:string
    call?:string
    args?:{content?:string}
    topic?: string
    target?: Agent & { project: string; workspace: string }
    text?: string
    result?: string
    data?: Schedule
    team?: { name: string; planner: string }
  }
}
export type VoiceCall={id:string;ended:string;seconds:number}
export type Timeline = {
  ongoing?:Run
  calls?:VoiceCall[]
  template_id?: string
  remote?:string[]
  profile: Profile
  runs: Run[]
  more: boolean
  mail_enabled?: boolean
  routines: Routine[]
}
export type Agent = { id: string; name: string; host: string; adapter: string; projects: boolean }
export type Directory = { agents: Agent[]; projects: { id: string; name: string }[] }
export type Api = <T>(path: string, method?: string, data?: unknown) => Promise<T>
export type Tr = (zh: string, en: string) => string
export type Audience={scope:'private'|'selected'|'public';topic:string;users:string[]}
export const audienceName=(x:{scope?:string;team:string},tr:Tr)=>x.scope==='public'?tr('所有用户','Everyone'):
  x.scope==='private'?tr('仅自己','Only me'):x.team||tr('指定用户','Selected users')
export const active = (status?: string) =>
  ['queued', 'thinking', 'waiting', 'approval'].includes(status || '')
export function devicePhase(status?:string, claim?:boolean, asking=false) {
  if (claim && status==='approval' && !asking) return 'device_wait'
  if (claim && status==='waiting') return 'desktop_running'
  return status
}
export const stages = (tr: Tr): Record<string, string> => ({
  mission_research:tr('收集资料','Research'),mission_ready:tr('资料已核对','Research complete'),
  mission_audit:tr('目标核对','Mission check'),file_audit:tr('文件回读','File check'),
  result_audit:tr('结果复核','Result review'),verification_read:tr('重新读取核对','Recheck by reading'),
  pi_inference:tr('Pi · WTT 模型','Pi · WTT model'),
  read_batch:tr('批量读取','Batch read'),batch_deferred:tr('待重新规划','Pending replanning'),
  mission_reused:tr('复用已有结果','Reused prior results'),source_error:tr('读取未成功','Read failed'),
  audit_retry:tr('按原始结果修正','Revising from records'),child_revision:tr('子任务已更新','Subtask updated'),
  cloud_revision:tr('云端已更新','Cloud updated'),cli_received:tr('执行器已收到','Delivered to executor'),
  cli_steered:tr('执行器已应用','Applied by executor'),
  result_readback:tr('文件回读一致','File contents matched'),result_calculated:tr('计算结果已核对','Calculations checked'),
  calculate:tr('计算','Calculate'),documents:tr('成果文件','Bot reports'),
  team_plan:tr('拆分任务','Planning'),team_work:tr('执行分工','Working'),team_assigned:tr('已分派','Assigned'),
  participants:tr('请检查主 Bot、主动建议和协作者','Check primary Bot, suggestions and collaborators'),
  team_retry:tr('重试中','Retrying'),team_summary:tr('汇总成果','Combining'),team_check:tr('复核成果','Reviewing'),
  team_background:tr('后台协作','Background team'),device_wait:tr('等待设备执行','Waiting for device'),
  team_replan:tr('重新规划','Replanning'),replanning:tr('正在寻找替补','Finding a replacement'),
  team_handoff:tr('已转交','Reassigned'),no_evidence:tr('缺少执行回执','Missing execution receipt'),
  device_offline:tr('原设备未领取','Not collected by original device'),
  team_decision:tr('已复核可用设备','Reviewed available devices'),
  team_checkpoint:tr('已保存执行回执','Execution receipt saved'),
  team_proof:tr('已核对执行回执','Execution receipts collected'),
  team_followup:tr('正在根据原始回执重新复核','Rechecking saved receipts'),
  team_resume:tr('接手复核，不重复执行','Reviewing the saved result without rerunning'),
  command_format:tr('尚未执行，正在调整命令格式','Reformatting before execution'),
  blocked:tr('前置任务未完成','Dependency failed'),
  team_failed:tr('协作未完成','Team incomplete'),
  desktop_browser:tr('读取网页','Reading page'),
  web_fetch:tr('读取网页','Reading page'),
  web_search:tr('搜索网页','Searching the web'),
  desktop_app:tr('操作应用控件','Using app controls'),
  duplicate_blocked:tr('已跳过重复操作','Skipped duplicate action'),
  computer_use:tr('操作本机应用','Using desktop app'),
  stage_repair:tr('校正下一步','Correcting next action'),
  browser_incomplete:tr('未能读取目标网页，请检查网址或链接名称','Could not verify the page or link'),
  computer_incomplete:tr('未能验证应用操作，请检查控制权限及窗口状态','Check app control permission and window state'),
  incomplete:tr('未能验证全部步骤','Not all steps were verified'),
  budget:tr('这次任务触发了当时的执行上限，不影响新对话。','This task reached its previous execution limit. New chats are unaffected.'),
  browser_steps:tr('本次浏览器任务已达到操作步数上限。','This browser task reached its step limit.'),
  cloud_sleep:tr('等待下次检查','Scheduled'),cloud_checkpoint:tr('等待续跑','Resuming soon'),
  sleeping:tr('休眠中','Sleeping'),cloud_resume:tr('恢复检查','Resumed'),
  references:tr('参考资料','References'),excerpt:tr('按需补读','Read excerpt'),
  connected_app:tr('已选择应用','Selected apps'),app_search:tr('搜索应用内容','Search connected app'),
  find_shared_bots:tr('查找共享 Bot','Find shared Bots'),consult_shared_bot:tr('调用共享 Bot','Consult shared Bot'),
  shared_result:tr('收到共享 Bot 回复','Shared Bot replied'),shared_unavailable:tr('共享 Bot 暂不可用','Shared Bot unavailable'),
  app_option:tr('选择应用连接','Choose a connection'),cloudflare_read:tr('查询 Cloudflare','Query Cloudflare'),
  connector_denied:tr('读取权限不足','Missing read permission'),connector_repeat:tr('复用已获取的结果','Reuse earlier result'),
  connector_schema:tr('读取工具参数','Read tool schema'),connector:tr('调用应用','App call'),
  connector_read:tr('正在查询应用','Reading app data'),
  connector_scope:tr('应用授权范围不足，请重新授权所需的读取权限。','Missing app permission. Reconnect with the required read access.'),
  connector_billing:tr('Cloudflare 未授权读取该账号的账单。请重新授权 Billing Read，并确认账号范围。','Cloudflare billing access denied. Reconnect with Billing Read for this account.'),
  connector_auth:tr('应用登录已失效或访问被拒绝，请重新授权。','App sign-in expired or access denied. Reconnect the app.'),
  connector_changed:tr('连接已更改，请重新选择应用。','Connection changed. Select the app again.'),
  connector_rejected:tr('应用拒绝了本次调用，请检查参数和授权。','App rejected the call. Check its arguments and permissions.'),
  connector_unknown:tr('未能确认操作结果，请先到应用中核实。','Outcome unknown. Check the app before retrying.'),
  connector_approved:tr('执行应用操作','Running app tool'),connector_result:tr('已获取工具结果','Tool result received'),
  search_attachment:tr('搜索附件原文','Search original'),
  team_revision:tr('复核后返工','Revision requested'),
  sampled:tr('已检查','Checked'),unchanged:tr('页面无变化','No change'),notify:tr('已开启通知','Notifications enabled'),
  cloud_browser: tr('云浏览器','Cloud browser'),
  sandbox: tr('云端 DSH','Cloud DSH'),
  preview_failed:tr('网站未发布，请检查生成结果后重试','Site not published. Check the build and try again.'),
  sandbox_create: tr('正在创建云电脑','Creating cloud computer'),
  sandbox_create_retry: tr('正在重试创建云电脑','Retrying cloud setup'),
  sandbox_created: tr('云电脑已创建','Cloud computer created'),
  sandbox_create_failed: tr('云电脑暂时无法创建，请稍后重试。','Cloud setup failed. Try again later.'),
  sandbox_prepare: tr('正在准备 DSH','Preparing DSH'),
  sandbox_prepare_retry: tr('正在重试准备 DSH','Retrying DSH setup'),
  sandbox_prepare_failed: tr('DSH 暂未就绪，请稍后重试。','DSH is not ready. Try again later.'),
  sandbox_ready: tr('DSH 已就绪','DSH ready'),
  sandbox_wake_failed: tr('云电脑暂时无法唤醒，请稍后重试。','Could not wake the cloud computer. Try again later.'),
  sandbox_wake: tr('唤醒云端环境','Waking sandbox'),
  sandbox_dsh: tr('启动 DSH','Starting DSH'),
  sandbox_shell: tr('执行云端命令','Running cloud command'),
  sandbox_download: tr('下载到云端目录','Downloading to cloud workspace'),
  sandbox_result: tr('云端命令返回','Cloud command returned'),
  sandbox_reconnect:tr('正在查询原云端任务','Checking the original cloud job'),
  sandbox_restore:tr('从上次保存的文件恢复','Restoring the last committed files'),
  sandbox_discarded:tr('本次修改未保存，已保留原文件','Changes discarded; original files retained'),
  sandbox_conflict:tr('云端文件已更改，已停止写入','Cloud files changed; write stopped'),
  sandbox_unknown:tr('云端结果未确认，未重新执行','Cloud result unknown; not repeated'),
  cloud_live: tr('云端接管','Cloud control'),
  cloud_form: tr('拟定表单','Review form'),
  cloud_applied: tr('表单已填','Form filled'),
  cloud_fallback: tr('隔离渲染 · 未唤醒主机','Isolated renderer · No host wake'),
  cloud_start: tr('连接云浏览器','Connecting to cloud browser'),
  cloud_blocked: tr('需要人工操作，请在本机浏览器继续','Needs manual action in the desktop browser'),
  cloud_unavailable: tr('云浏览器暂不可用，请检查云电脑或稍后重试','Cloud browser unavailable. Check your cloud computer or retry later.'),
  browsing: tr('浏览网页', 'Browsing'),
  visited: tr('已读取网页', 'Read page'),
  unavailable: tr('网页不可用', 'Page unavailable'),
  direct: tr('Bot 独立执行', 'Bot only'),
  artifact: tr('已保存文档', 'Saved document'),
  list_files: tr('查看工作区', 'Listed workspace'),
  read_file: tr('读取文档', 'Read document'),
  csv_stats: tr('计算 CSV 统计值', 'Calculated CSV statistics'),
  goal: tr('发布团队目标', 'Publish team goal'),
  dispatched:tr('已派发','Dispatched'),succeeded:tr('已完成','Completed'),
  planning: tr('规划中', 'Planning'),
  queued: tr('排队中', 'Queued'),
  deferred: tr('已排队','In queue'),
  shared: tr('已交接','Shared'),
  handoff: tr('收到文件','File received'),
  resumed: tr('从检查点恢复','Resumed'),
  resumed_in: tr('已另行恢复','Resumed in new task'),
  paused: tr('已暂停','Paused'),
  dsh: 'WTT Bot · DSH',
  desktop_dsh: tr('本机 DSH Core','On-device DSH Core'),
  device_ticket:tr('等待电脑接收','Waiting for computer'),
  device_running:tr('正在执行','Running'),
  device_result:tr('已收到执行结果','Result received'),
  device_connected:tr('电脑已连接','Computer connected'),
  device_tool:tr('电脑操作','Computer action'),
  passage: tr('查阅长文','Read passage'),
  thinking: tr('思考中', 'Thinking'),
  approval: tr('等你确认', 'Needs your OK'),
  desktop:tr('已连接本机','Desktop connected'),
  desktop_tool:tr('本机操作','Desktop tool'),
  desktop_running:tr('正在本机执行','Running on desktop'),
  desktop_result:tr('已收到本机结果','Desktop result received'),
  remote_shell:tr('远端执行','Remote execution'),
  remote_running:tr('正在远端执行','Running remotely'),
  remote_starting:tr('正在连接远端执行器','Connecting to remote runtime'),
  remote_started:tr('远端已接收','Accepted by remote runtime'),
  remote_reconnect:tr('正在重连原 SSH 任务','Reconnecting to the original SSH task'),
  remote_thinking:tr('远端思考中','Thinking remotely'),
  remote_working:tr('远端正在使用工具','Using remote tools'),
  remote_streaming:tr('远端正在回复','Receiving remote reply'),
  remote_uploading:tr('正在回传文件','Returning files'),
  remote_complete:tr('远端已回传','Remote result received'),
  remote_transfer:tr('文件回传未完成，请检查文件大小和格式','File transfer failed. Check size and format.'),
  remote_result:tr('已收到远端结果','Remote result received'),
  remote_agent:tr('远端电脑执行','Running on remote computer'),
  cloud_agent:tr('云电脑执行','Running on cloud computer'),
  cloud_login:tr('云端工具未登录或授权已失效，请在云电脑终端中登录。','Sign in to the tool in My cloud computer → Terminal.'),
  cloud_timeout:tr('云端工具超时，请检查终端中的执行状态。','Cloud tool timed out. Check its status in the terminal.'),
  interrupted:tr('任务已中断。7 天内发送“继续上次任务”。涉及本机文件时请使用原设备。','Interrupted. Send “resume last task” within 7 days. Use the original computer for local files.'),
  dsh_child:tr('子任务正在使用工具','Subtask using tool'),
  dsh_join:tr('子任务已返回结果','Subtask returned results'),
  dsh_child_compact:tr('压缩子任务会话','Compacting subtask session'),
  dsh_writing:tr('子任务正在写入','Subtask writing'),
  dsh_written:tr('文件回读结果','File verification'),
  parallel_write:tr('分工写入文件','Delegate file changes'),
  parallel_project:tr('并行处理工程','Parallel project'),
  dsh_stage:tr('在工程副本中执行','Running in project copy'),
  dsh_merge:tr('检查并合并文件','Checking and merging files'),
  dsh_project_result:tr('工程回读结果','Project verification'),
  edit:tr('编辑本机文件','Edit local file'),
  dsh_parallel:tr('子任务并行执行','Subtasks running in parallel'),
  dsh_compact:tr('压缩会话','Compacting session'),
  dsh_checkpoint:tr('已保存任务进度','Progress saved'),
  proposal_retry:tr('正在重新规划未执行的步骤','Replanning an unissued step'),
  dsh_plan:tr('更新计划','Plan updated'),
  peer_pool:tr('查找协作者','Finding collaborators'),
  peer_started:tr('分派协作','Assigned to Bot'),
  peer_joined:tr('收回协作结果','Bot reported back'),
  recall_evidence:tr('回看执行结果','Reviewing earlier evidence'),
  result_verified:tr('已通过复核','Review passed'),
  dsh_resume:tr('从上次进度继续','Resuming from checkpoint'),
  background_shell:tr('启动后台任务','Starting background job'),
  job_list:tr('查询后台任务','Listing jobs'),
  job_output:tr('读取后台结果','Reading job output'),
  job_kill:tr('停止后台任务','Stopping job'),
  local_agent:tr('本机执行','Running locally'),
  local_list:tr('列出本机目录','List local folder'),local_read:tr('读本机文件','Read local file'),
  local_write:tr('写入本机文件','Write local file'),local_mkdir:tr('新建本机目录','Create local folder'),
  ssh:'SSH',shell:'Shell',
  waiting: tr('等待 Bot 回复', 'Waiting for Bot'),
  done: tr('已完成', 'Done'),
  result_partial:tr('部分完成','Partially complete'),
  result_incomplete:tr('执行未成功','Execution unsuccessful'),
  result_review:tr('结果待核实','Check result'),
  result_delivered:tr('已收到文件','Files received'),
  result_artifact:tr('已生成文件','File generated'),
  result_observed:tr('已回读画面','Screen observed'),
  result_executed:tr('执行结束','Execution ended'),
  needs_review:tr('结果需要核实','Result needs review'),
  sandbox_reconnected:tr('云电脑已重新连接','Cloud computer reconnected'),
  failed: tr('未完成', 'Failed'),
  cancelled: tr('已停止', 'Stopped'),
  routine: tr('例行任务', 'Routine'),
  webhook: 'Webhook',
  github: 'GitHub',
  email: tr('邮件', 'Email'),
  issue_opened: tr('新建 Issue', 'Issue opened'),
  issue_assigned: tr('分派 Issue', 'Issue assigned'),
  pr_opened: tr('新建 PR', 'PR opened'),
  pr_ci: tr('PR 与 CI','PR and CI'),
  pr_updated: tr('更新 PR','PR updated'),
  pr_reopened: tr('重新打开 PR','PR reopened'),
  pr_ready: tr('PR 待审阅','PR ready for review'),
  pr_merged: tr('合并 PR', 'PR merged'),
  pr_closed: tr('关闭未合并的 PR', 'PR closed without merge'),
  ci_failed: tr('CI 失败', 'CI failed'),
  ci_succeeded: tr('CI 成功','CI succeeded'),
  github_evidence: tr('核对 GitHub 证据','Checked GitHub evidence'),
  notify_queued: tr('飞书通知已排队','Feishu notification queued'),
  steer:tr('已收到补充','Update received'),review_result:tr('根据补充整理结果','Reviewing result with updates'),
  notify_sent: tr('飞书已接收','Accepted by Feishu'),
  notify_unknown: tr('飞书投递结果待核实','Feishu delivery unconfirmed'),
  connector_retryable: tr('应用未返回结果','No app result yet'),
  notify_failed: tr('飞书投递失败','Feishu delivery failed'),
  notify_unavailable: tr('原通知会话不可用','Original notification chat unavailable'),
  form_plan: tr('分析表单', 'Review form'),
  computer_plan:tr('规划本机操作','Planning on Mac'),
  computer_review:tr('等待确认','Awaiting review'),
  computer_observed:tr('检查窗口','Checking window'),
  computer_verified:tr('已回读验证','Verified'),
  computer_retry:tr('正在恢复','Recovering'),
  computer_paused:tr('已接管','Paused'),
  computer_resumed:tr('继续执行','Resuming'),
  browser_agent: tr('自主浏览','Autonomous browsing'),
  browser_open: tr('打开链接','Open link'),
  browser_press: tr('操作控件','Press'),
  browser_upload: tr('选择文件','Choose file'),
  browser_download: tr('保存下载','Download'),
  browser_back: tr('返回上一页','Go back'),
  browser_edit: tr('规划修改','Plan edit'),
  browser_up: tr('向上滚动','Scroll up'),
  browser_down: tr('向下滚动','Scroll down'),
  browser_wait: tr('等待页面','Wait for page'),
  browser_handoff: tr('等待接管','Take over'),
  browser_finish: tr('核对结果','Check result'),
  knowledge: tr('搜索个人知识库', 'Searched knowledge'),
  scheduled: tr('已创建例行任务', 'Routine created'),
  remembered: tr('已更新记忆', 'Memory saved'),
  recall: tr('已参考长期记忆', 'Recalled long-term memory'),
  semantic: tr('已检索相关经历', 'Checked past conversations'),
  voice: tr('语音对话', 'Voice conversation'),
  learned: tr('已记录长期记忆', 'Learned a new memory'),
  memory: tr('更新记忆', 'Update memory'),
  delegate: tr('交给电脑执行', 'Delegate'),
  approved: tr('已授权', 'Approved'),
  accepted: tr('已接收', 'Accepted'),
  running: tr('执行中', 'Working'),
  waiting_approval: tr('工作区等待授权', 'Workspace approval needed'),
  result_pending: tr('正在返回结果', 'Returning result'),
  received: tr('收到结果', 'Result received'),
  retry: tr('重试中', 'Retrying'),
  plan: tr('需有效 Pro 权益', 'Active Pro plan required'),
  provider: tr('模型服务未能完成回复', 'Model unavailable'),
  model_refusal: tr('模型未继续回答', 'Model declined the request'),
  timeout: tr('等待超时', 'Timed out'),
  invalid_tool_arguments:tr('工具参数校验未通过，最后一次操作未执行','Tool arguments invalid. Last action not executed.'),
  dispatch: tr('派发未确认', 'Dispatch not confirmed'),
  execution_failed:tr('执行失败','Execution failed'),
  incomplete_inspection:tr('检查结果不完整','Incomplete inspection'),
  agent: tr('执行工具不可用或执行失败', 'Executor unavailable or failed'),
  cli_login: tr('请在执行任务的电脑上检查 Agent 登录状态。','Check agent sign-in on the executing computer.'),
  cli_model: tr('当前 Agent 不支持所选模型。请在执行方式中重新检测并选择模型。','This agent cannot use the selected model. Check again and choose a model under Run with.'),
  cli_plugin: tr('OpenCode 启动失败，请检查本机插件是否与当前版本兼容。','OpenCode startup failed. Check plugin compatibility on this computer.'),
  length: tr('回复超出长度限制', 'Response too long'),
  once: tr('仅一次', 'Once'),
  weekdays: tr('工作日', 'Weekdays'),
  daily: tr('每天', 'Daily'),
})
export function clock(value: string, tr: Tr) {
  const date = new Date(value)
  const locale = tr('zh-CN','en-US')
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}
