import {useEffect,useRef,useState} from 'react'
import {followStage} from './follow-stage'
import useSWR from 'swr'
import {Workflow,ScanText,RefreshCw,Timer,ScanLine,Layers,MousePointer2,Move,Focus,Bookmark,RotateCcw,PenTool} from 'lucide-react'
import {ArrowUp,Check,ChevronRight,Clock,FileText,Hand,LoaderCircle,Monitor,Play,Plus,Square,Trash2,X} from 'lucide-react'
import {getDesktopBridge,type NativeControl} from '@/lib/desktop'
import type {Tr} from './model'
import s from './resident.module.css'

type Control=NativeControl&{rect?:number[];visual?:string;replaceWith?:string}
type Frame={image:string;lines:{text:string;rect:number[];confidence:number}[];canvas?:{tool:string;shapes:number}}
type Task={teaching?:boolean;goal:string;phase:string;rid:string;verified:Control[];pending:Control[];controls:Control[];
  mode?:'economy'|'background';objectives?:string[];localSteps?:number;budget?:number;turnLimit?:number;
  route?:{app:string;kind:string;label:string}[];stage?:number;turns?:number;switches?:number;recovered?:string;
  visualSite?:string;rechecks?:number;recoveries?:number;feedback?:string;
  diagram?:{nodes:number;edges:number;start:number;due:number};
  window?:string;condition?:string;triggered?:boolean;
  autonomous?:boolean;until?:number;due?:number;visionCount?:number;windowPid?:number;
  scene?:string;frames?:number;readOnly?:boolean;cloud?:boolean;tokens?:number;updates?:{at:number;answer:string}[];
  log:string[];result?:string;title?:string;error?:string;uncertain:boolean;working:boolean;hotkey?:boolean}
type App={name:string;pid:number}
type Item={app:string;kind:string;label:string;checked?:boolean;value:string}
type State={lessonTools?:boolean;lessons?:boolean;task?:Task;apps?:App[];error?:string;busy:boolean;vision?:Frame;recentDiagram?:boolean;diagramCheckpoint?:boolean;skills:{name:string;id:string;steps:Item[];at?:number}[];
  queue:{id:string;goal:string}[];checkpoint?:{count:number;phase:string;remaining:Item[];completed?:Item[];recoverable?:boolean;goal?:string;uncertain?:boolean;at?:number}}

export function visualRequest(value:string){
  if(getDesktopBridge()?.goalPlanner&&/^(?:请)?(?:自主任务|后台任务|本机目标|mac goal|background task)[:：\s]/i.test(value.trim()))return {scene:true,image:false}
  const enhanced=getDesktopBridge()?.sceneVision
  if(getDesktopBridge()?.visualWorkspace&&(/^(?:请)?(?:视觉操作|视觉观察|visual (?:task|inspect))\s*[:： ]/i.test(value.trim())||
    /(?:窗口|window).*(?:切换|选择|勾选|滚动|放大|缩小|设置|调整|select|toggle|scroll|zoom)/i.test(value)))return {scene:true,image:false}
  const gestures=getDesktopBridge()?.visualGestures&&/窗口|画布|window|canvas|excalidraw|mspaint|画图|libreoffice|photoshop|figma|illustrator|sketch|预览|keynote/i.test(value)&&/拖拽|拖动|拖选|拖到|点击|单击|坐标|等待|等到|绘制|画一个|画出|移到|移动|拉伸|缩放|drag|click|wait for|draw|move|resize/i.test(value)
  const scene=gestures||enhanced&&/(?:分析|描述|观察|监测|看懂|解读|查看|看一下|根据).{0,16}(?:窗口|图片|截图)|(?:describe|analy[sz]e|inspect|watch|monitor).{0,24}(?:window|image|screenshot)/i.test(value)
  const image=getDesktopBridge()?.localVision&&(/识别图片|图片文字|图片中的文字|图片识别|\bocr\b/i.test(value)||
    (scene&&!/窗口|画布|window|canvas|excalidraw|mspaint|画图|libreoffice|photoshop|figma|illustrator|sketch|预览|keynote/i.test(value)))
  return {scene,image}
}
export function macTask(value:string){
  if(value.trim().startsWith('/'))return false
  // Route affirmative requests, never promote a prohibition or a quoted example to a command.
  const plain=value.replace(/“[^”]*”|"[^"]*"|「[^」]*」|\x60[^\x60]*\x60/g,' ')
  if(/如何|怎么|请问|能否|是否可以|举例|解释|how (?:to|do|can)|\?$|？$/i.test(plain.trim()))return false
  const positive=plain.split(/[,，。;；\n]|(?:\s+but\s+)|(?:\s+and\s+)(?=do not|don't|never)/i)
    .filter(part=>!/不要|禁止|别再|请勿|无需|不许|不得|不需要|不执行|do not|don't|never|without/i.test(part)).join(' ')
  if(getDesktopBridge()?.diagramEditor&&/draw\.io\s*(?:中)?\s*(?:(?:新建|绘制|创建|生成|画出|画个|画|create|draw)\s*)?(?:一个|一张|a )?\s*(?:流程图|flowchart)\s*[:：]/i.test(positive))return true
  if(getDesktopBridge()?.sceneVision&&(visualRequest(positive).scene||/(文本编辑|textedit).*(替换|改为|replace)/i.test(positive)))return true
  return /(计算器|文本编辑|记事本|notepad|gedit|text editor|calculator|textedit|本机应用|mac app|pages|numbers|备忘录|访达|finder)/i.test(positive)
    &&/(打开|输入|写入|填入|写到|按下|点击|选中|选择|算出|计算|插入|追加|insert|select|press|click|write|type|calculate|open)/i.test(positive)
}
const ended=(task?:Task)=>!task||['done','failed','cancelled'].includes(task.phase)
function label(t:Task,tr:Tr){
  if(t.rechecks&&t.phase==='checking')return tr('重新观察','Looking again')
  if(t.diagram&&t.phase==='checking')return tr('核对图形','Verifying diagram')
  if(t.diagram&&t.phase==='running')return tr('正在绘图','Drawing')
  if(t.condition&&!t.triggered&&t.phase==='scheduled')return tr('等待条件','Waiting for match')
  if(t.cloud&&t.phase==='recognizing')return tr('分析画面','Reading frame')
  return ({recognizing:tr('本机识别中','Reading image'),scheduled:tr('后台等待','Waiting'),connecting:tr('连接应用','Connecting'),planning:tr('正在规划','Planning'),review:tr('请确认','Review'),
    running:tr('操作中','Working'),paused:tr('已接管','Paused'),checking:tr('核实目标','Verifying'),
    failed:tr('需要检查','Check task'),cancelled:tr('已停止','Stopped'),done:tr('已完成','Done')} as Record<string,string>)[t.phase]
}
function useNative(bot:string){
  const call=(op:string,args?:unknown)=>getDesktopBridge()!.resident!<State>(bot,op,args)
  // Host identity may finish restoring after the first render on a cold launch.
  const {data,mutate}=useSWR(['resident',bot],()=>call('status'),{
    refreshInterval:(state?:State)=>ended(state?.task)?4000:550,dedupingInterval:300,
    errorRetryCount:5,errorRetryInterval:1300,revalidateOnMount:true})
  const [error,warn]=useState('')
  async function run(op:string,args?:unknown){
    warn('')
    try{
      const response=await call(op,args)
      if(response.error){warn(response.error);return}
      if(!response.apps&&op!=='preview')await mutate(response,false)
      return response
    }catch{warn('Computer unavailable')}
  }
  return {data,run,error}
}
export function ResidentStatus({bot,show,tr}:{bot:string;show:()=>void;tr:Tr}){
  const {data,run}=useNative(bot)
  const t=data?.task
  useEffect(()=>{
    if(!t?.rid||ended(t))return
    function stop(e:Event){if((e as CustomEvent).detail===t?.rid)void run('stop')}
    window.addEventListener('bot-stop',stop)
    return ()=>window.removeEventListener('bot-stop',stop)
  },[t?.rid,t?.phase,bot])
  return <>
    <button className={s.status} title={tr('操作本机','Computer use')} onClick={show}>
      {t?.diagram?<Workflow size={17}/>:t?.cloud?<ScanLine size={17}/>:<Monitor size={17}/>}{t&&(!ended(t)||t.diagram||t.visualSite||t.route)?<span>{label(t,tr)}{t.diagram?'': ' · '+(t.route?String(t.stage||0)+'/'+t.route.length:t.verified.length)}</span>:
      data?.checkpoint?.recoverable?<span>{tr('可恢复','Resume')}</span>:(data?.queue.length||data?.skills.some(x=>x.at===0))?<i/>:null}
    </button>
    {t?.diagram&&!ended(t)?<button title={tr('停止','Stop')} onClick={()=>void run('stop')}><Square size={15}/></button>:
    t&&['running','planning','checking'].includes(t.phase)&&<button title={tr('接管','Take over')} onClick={()=>void run('pause')}><Hand size={16}/></button>}
  </>
}
function Target({step,tr,adjust}:{step:Control;tr:Tr;adjust:(points:number[])=>void}){
  const [start,set]=useState<number[]>()
  const p=step.value.split(',').map(Number),drag=step.kind==='drag'
  const [cursor,move]=useState<number[]>()
  const [x,y,a,b]=drag&&start&&cursor?[...start,...cursor]:p
  return <>
    <svg className={s.path} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
      {drag&&<line x1={x} y1={y} x2={a} y2={b} vectorEffect="non-scaling-stroke"/>}
    </svg>
    <i className={s.pin} style={{left:x/10+'%',top:y/10+'%'}}/>
    {drag&&<i className={s.end} style={{left:a/10+'%',top:b/10+'%'}}/>}
    <button className={s.aim} title={drag?tr('拖动调整路径','Drag to adjust path'):tr('点击调整落点','Click to adjust point')}
      onPointerDown={e=>{
        const r=e.currentTarget.getBoundingClientRect()
        e.currentTarget.setPointerCapture(e.pointerId)
        set([Math.floor(1000*(e.clientX-r.left)/r.width),Math.floor(1000*(e.clientY-r.top)/r.height)])
      }} onPointerMove={e=>{
        if(!drag||!start)return
        const r=e.currentTarget.getBoundingClientRect()
        move([Math.floor(1000*(e.clientX-r.left)/r.width),Math.floor(1000*(e.clientY-r.top)/r.height)]
          .map(n=>Math.min(999,Math.max(0,n))))
      }} onPointerCancel={()=>{set(undefined);move(undefined)}} onPointerUp={e=>{
        const r=e.currentTarget.getBoundingClientRect()
        const end=[Math.floor(1000*(e.clientX-r.left)/r.width),Math.floor(1000*(e.clientY-r.top)/r.height)]
        if(start&&end.every(n=>n>=0&&n<1000)&&(!drag||Math.hypot(end[0]-start[0],end[1]-start[1])>5))adjust(drag?[...start,...end]:end)
        set(undefined);move(undefined)
      }}/>
  </>
}
function Vision({bot,t,tr,run}:{bot:string;t:Task;tr:Tr;run:ReturnType<typeof useNative>['run']}){
  const [frame,change]=useState<Frame>(),[indices,select]=useState<number[]>([])
  const [saved,confirm]=useState(false)
  useEffect(()=>{
    let mounted=true
    void getDesktopBridge()?.resident?.<State>(bot,'preview').then(r=>{if(mounted)change(r.vision)}).catch(()=>{})
    return ()=>{mounted=false}
  },[bot,t.visionCount,t.rid,t.frames])
  if(!frame)return null
  const gesture=['review','running'].includes(t.phase)&&['click','drag'].includes(t.pending[0]?.kind)?t.pending[0]:undefined
  const box=t.pending[0]?.rect
  const toggle=(i:number)=>{confirm(false);select(indices.includes(i)?indices.filter(j=>j!==i):[...indices,i])}
  const count=frame.lines.filter((_,i)=>indices.includes(i)).map(l=>l.text).join('\n').length
  return <div className={s.vision}>
    <div className={s.row}><Focus size={16}/><strong>{t.window||tr('本机识别','On-device OCR')}</strong>
      <small>{frame.canvas?frame.canvas.shapes+tr(' 个图形',' shapes')+' · '+frame.canvas.tool:frame.lines.length+tr(' 行',' lines')}</small>
      {t.windowPid&&!t.cloud&&!t.scene&&!t.readOnly&&<button title={tr('刷新','Refresh')} disabled={t.working} onClick={()=>void run('preview',{windowPid:t.windowPid}).then(r=>{if(r?.vision){change(r.vision);select([]);confirm(false)}})}><RefreshCw size={14}/></button>}
    </div>
    <div className={s.shot}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={tr('本地画面','Local capture')} src={'data:image/jpeg;base64,'+frame.image}/>
      {box&&!gesture&&t.pending[0]?.pid===t.windowPid&&<i className={s.focusBox} style={{left:box[0]*100+'%',top:box[1]*100+'%',width:box[2]*100+'%',height:box[3]*100+'%'}}/>}
      {gesture&&!t.working&&t.phase==='review'&&<Target step={gesture} tr={tr} adjust={points=>void run('adjust',{points})}/>}
      {!t.readOnly&&!t.cloud&&frame.lines.map((line,i)=>{
        const [x,y,w,h]=line.rect
        return <button key={i} title={line.text} aria-label={line.text} aria-pressed={indices.includes(i)} onClick={()=>toggle(i)}
          style={{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'}}/>
      })}
    </div>
    {gesture&&<div className={s.route}>{gesture.kind==='drag'?<Move size={14}/>:<MousePointer2 size={14}/>}
      {gesture.kind==='drag'?tr('拖拽','Drag'):tr('点击','Click')} · {gesture.value.split(',').map((n,i)=>(i===2?' → ':i%2?', ':'')+Number(n)/10+'%').join('')}</div>}
    {!t.readOnly&&!t.cloud&&<details open={!!t.error}><summary>{tr('识别文字','Recognized text')} · {count}/500</summary>
      <div className={s.lines}>{frame.lines.map((l,i)=><label key={i}><input type="checkbox" checked={indices.includes(i)} onChange={()=>toggle(i)}/>{l.text}</label>)}</div>
    </details>}
    {indices.length>0&&<button className={s.primary} disabled={t.working||count>500||t.phase!=='review'||saved}
      onClick={()=>void run('lines',{lines:indices}).then(r=>confirm(!!r))}>{saved?<Check size={14}/>:<Layers size={14}/>}{tr('使用选中行','Use selected lines')} · {indices.length}</button>}
  </div>
}
function MapView({t,tr,add}:{t:Task;tr:Tr;add:(c:Control)=>void}){
  const current=t.pending[0]||t.verified.at(-1)
  const [focus,select]=useState<number>()
  const pid=t.controls.some(c=>c.pid===focus)?focus:current?.pid||t.controls[0]?.pid
  const fields=t.controls.filter(c=>c.pid===pid&&c.rect)
  const activeLabel=current?.pid===pid?current?.label:''
  const compact=t.controls.filter(c=>c.pid===pid&&(!c.rect||c.rect[2]<0.1||c.rect[3]<0.085))
  return <div>
    <div className={s.tabs}>{Array.from(new Map(t.controls.map(c=>[c.pid,c.name]))).map(([id,name])=>
      <button key={id} aria-pressed={id===pid} onClick={()=>select(id===focus?undefined:id)}>{name}</button>)}</div>
    {fields.length>0&&<div className={s.map}>
      {fields.map(c=>{
        const [x,y,w,h]=c.rect!
        const draft=[...t.verified,...t.pending].find(a=>a.pid===pid&&a.label===c.label&&a.kind==='text')
        const caption=draft?draft.value.replaceAll('{{result}}',t.result||'{{result}}').replaceAll('{{title}}',t.title||'{{title}}'):c.label
        return <button key={c.id} title={c.label} aria-label={c.label} data-active={activeLabel===c.label} data-small={compact.includes(c)} data-on={c.checked}
          style={{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'}} onClick={()=>add(c)}>
          {!compact.includes(c)&&<span>{caption}</span>}
        </button>
      })}
    </div>}
    <small>{tr('控件示意 · 不读取屏幕像素','Control map · no screen capture')}</small>
    {!!compact.length&&<details><summary>{tr('工具栏控件','Toolbar controls')} · {compact.length}</summary>
      <div className={s.tabs}>{compact.map(c=><button key={c.id} onClick={()=>add(c)} aria-pressed={!!c.checked}>{c.label}</button>)}</div>
    </details>}
  </div>
}
export default function Resident({bot,initial,token,tr,refresh}:{bot:string;initial:string;token:string;tr:Tr;refresh:()=>Promise<unknown>}){
  const {data,run,error}=useNative(bot)
  const t=data?.task, idle=ended(t)
  const stages=useRef<HTMLOListElement>(null)
  useEffect(()=>{
    if(stages.current&&t?.stage!==undefined)followStage(stages.current,t.stage)
  },[t?.stage,t?.rid])
  const [goal,edit]=useState(initial),[apps,list]=useState<App[]>([]),[pids,choose]=useState<number[]>([])
  const [name,setName]=useState(''),[file,pick]=useState(false),[date,setDate]=useState('')
  const [demo,teach]=useState<Item[]>([]),[control,point]=useState<Control>(),[value,fill]=useState('')
  const [update,correct]=useState('')
  const [image,scan]=useState(false),[source,windowSource]=useState(0),[delay,schedule]=useState(0),[condition,watch]=useState('')
  const local=getDesktopBridge()?.localVision
  const enhanced=local||getDesktopBridge()?.sceneVision
  const [scene,describe]=useState(false),[minutes,monitor]=useState(0)
  useEffect(()=>{if(t?.rid)void refresh()},[t?.rid,t?.phase,refresh])
  async function start(instruction:string,id?:string){
    const detected=visualRequest(instruction)
    const analyze=!id&&(scene||detected.scene||(!local&&!!source))
    const r=await run('start',id?{token,goal:instruction,id,file}:{token,goal:instruction,id,pids,file,image:image||(!source&&!id&&detected.image),delay,windowPid:source,condition,
      scene:analyze,watch:scene&&source?minutes:0})
    if(r){describe(false);monitor(0)}
    if(r){edit('');teach([]);point(undefined);pick(false);correct('');scan(false);windowSource(0);schedule(0);watch('')}
    return r
  }
  return <div className={s.root}>
    {error&&<p role="alert">{({
      'Choose distinct open apps':tr('请重新选择不同的已打开应用。','Select distinct open apps again.'),
      'Invalid demonstration':tr('示范步骤无效，请刷新控件并检查输入。','Check the steps and refresh controls.'),
      'Cancelled':tr('已取消','Cancelled'),
      'Original task required':tr('指令与保存时不一致。','The original task does not match.'),
      'Resume or discard the checkpoint first':tr('请先恢复或丢弃此断点。','Resume or discard the checkpoint first.'),
      'Check the last action before continuing':tr('上一步包含未确认的内容，不能保存断点。','Cannot checkpoint an unconfirmed step.')
    } as Record<string,string>)[error]||error}</p>}
    {data?.checkpoint&&<details open className={s.checkpoint}><summary><Bookmark size={14}/> {tr('任务断点 · 已验证','Checkpoint · verified')} {data.checkpoint.count}</summary>
      {data.checkpoint.goal&&<div className={s.text}>{data.checkpoint.goal}</div>}
      {data.checkpoint.completed?.map((a,i)=><div key={i}><Check size={13}/> {a.app} · {a.label}</div>)}
      {data.checkpoint.uncertain?<p>{tr('上次操作结果未知，已禁止自动重放。','Outcome unknown. Replay disabled.')}</p>:
        data.checkpoint.recoverable&&!data.checkpoint.goal?<small>{tr('请输入原指令以核对断点。','Enter the original request to verify this checkpoint.')}</small>:null}
      {data.checkpoint.remaining.map((a,i)=><div key={i}>{a.app} · {a.label}</div>)}
      <div className={s.row}>
        {data.checkpoint.recoverable&&<button className={s.primary} disabled={data.busy||!(data.checkpoint.goal||goal.trim())}
          onClick={()=>void run('restore',{token,goal:data.checkpoint?.goal||goal}).then(r=>{if(r)edit('')})}>
          <RotateCcw size={14}/>{tr('从断点继续','Resume checkpoint')}</button>}
        <button onClick={()=>void run('clear',{token})}>{tr('丢弃断点','Discard')}</button>
      </div></details>}
    {t&&<section>
      <div className={s.row}>
        {!idle&&t.working?<span className={s.signal}><LoaderCircle className={s.spin} size={17}/></span>:t.phase==='done'?<Check size={17}/>:<Monitor size={17}/>}
        <strong aria-live="polite">{label(t,tr)}</strong>
        <small>Computer · {t.diagram?'draw.io':t.readOnly?tr('只读','Read only'):t.cloud?tr('已操作 ','Steps ')+t.verified.length:t.verified.length+'/'+(t.verified.length+t.pending.length)}</small>
        {t.visualSite&&<button title={tr('查看应用','Show app')} aria-label={tr('查看应用','Show app')} onClick={()=>void run('showSite')}><Monitor size={16}/></button>}
        {!idle&&!t.visualSite&&getDesktopBridge()?.canvasBoard&&(t.cloud&&t.windowPid||t.diagram&&data?.diagramCheckpoint)&&!t.uncertain&&['scheduled','paused','review'].includes(t.phase)&&
          <button title={tr('保存断点','Save checkpoint')} aria-label={tr('保存断点','Save checkpoint')} onClick={()=>void run('shelve')}><Bookmark size={16}/></button>}
        {idle?<button onClick={()=>void run('clear')}><X size={16}/></button>:
          <button title={tr('停止','Stop')} onClick={()=>void run('stop')}><Square size={15}/></button>}
      </div>
      <div className={s.text}>{t.goal}</div>
      {t.condition&&<div className={s.route}>{t.triggered?<Check size={14}/>:<Timer size={14}/>}{t.condition}</div>}
      {!idle&&t.until&&<div className={s.meta}><span>{t.readOnly?tr('只读观察','Read only'):t.autonomous?tr('本次自主执行','Task autonomy'):tr('分批确认','Review batches')}</span>
        <small>{t.due?t.readOnly||t.condition?tr('下次检查 ','Next check '):tr('开始 ','Starts '):tr('授权至 ','Until ')}{new Date(t.due||t.until).toLocaleTimeString()}</small></div>}
      {t.mode&&<div className={s.meter}>
        <span>{t.mode==='background'?tr('后台执行','Background'):tr('按需规划','Adaptive')}{!!t.localSteps&&' · '+tr('本机执行 ','On device ')+t.localSteps}</span>
        <small>{(t.tokens||0).toLocaleString()} / {(t.budget||0).toLocaleString()} tokens</small>
        <progress aria-label={tr('用量','Usage')} value={t.tokens||0} max={t.budget||1}/>
      </div>}
      {!t.route?.length&&!!t.objectives?.length&&<details className={s.journey} open={!idle}>
        <summary>{tr('当前计划','Current plan')} · {t.objectives.length}</summary>
        <ol>{t.objectives.map((step,i)=><li key={i}><span>{i+1}</span><div>{step}</div></li>)}</ol>
      </details>}
      {t.route?.length?<div className={s.journey}>
        <div aria-live="polite"><Monitor size={14}/><strong>{t.window}</strong>
          <small>{tr('已核验','Verified')} {t.stage||0}/{t.route.length}</small>
        </div>
        <ol ref={stages}>{t.route.map((step,i)=><li key={i} aria-current={!idle&&i===t.stage?'step':undefined} data-current={!idle&&i===t.stage} data-done={i<(t.stage||0)}>
          {i<(t.stage||0)?<Check size={14}/>:<span>{i+1}</span>}
          <div>{step.label}</div><small>{step.app}</small>
        </li>)}</ol>
        {t.recovered&&<small>{tr('已重新定位原窗口','Original window restored')} · {t.recovered}</small>}
      </div>:<div className={s.progress} data-moving={t.working&&!t.pending.length&&t.phase!=='scheduled'}><i style={{width:t.phase==='done'?'100%':t.diagram&&t.phase==='scheduled'?Math.max(0,Math.min(100,100*(Date.now()-t.diagram.start)/Math.max(1,t.diagram.due-t.diagram.start)))+'%':100*t.verified.length/Math.max(1,t.pending.length+t.verified.length)+'%'}}/></div>}
      {t.diagram&&<div className={s.row}>
        <Workflow size={16}/><span>{t.diagram.nodes} {tr('个节点','nodes')} · {t.diagram.edges} {tr('条连线','links')}</span>
        {t.phase==='done'&&<button className={s.primary} onClick={()=>void run('diagram')}>{tr('打开图表','Open diagram')}<ChevronRight size={14}/></button>}
      </div>}
      {t.cloud&&!t.readOnly&&t.feedback&&<div className={s.cycle} aria-live="polite">
        {[tr('观察','Observe'),tr('操作','Act'),tr('核验','Verify')].map((v,i)=>
          <span key={i} data-active={i===(t.phase==='done'||t.phase==='checking'?2:['running','review'].includes(t.phase)?1:0)}>{v}</span>)}
        {!!t.switches&&<small title={tr('切换窗口','Window switches')}><Layers size={12}/> {t.switches}</small>}
        {!!t.recoveries&&<small title={tr('自动纠错','Automatic recovery')}><RefreshCw size={12}/> {t.recoveries}</small>}
      </div>}
      {(t.scene||t.cloud)&&<div className={s.answer} key={t.updates?.length}>
        <small>{t.cloud?'DeepSeek Flash':tr('本机分析','Local vision')} · {t.frames} {tr('帧','frames')}{t.turns?' · '+t.turns+'/'+(t.turnLimit||24)+' '+tr('轮','turns'):''}{t.cloud&&!t.mode?' · '+(t.tokens||0).toLocaleString()+' tokens':''}</small>
        <div>{t.scene}</div>
        {!!t.updates&&t.updates.length>1&&<details><summary>{tr('观察记录','Observations')} · {t.updates.length}</summary>
          {t.updates.slice().reverse().map(u=><div key={u.at}><small>{new Date(u.at).toLocaleTimeString()}</small>{u.answer}</div>)}
        </details>}
      </div>}
      {t.error&&<p role="alert">{/Accessibility required$/.test(t.error)?
        t.error.replace(/Accessibility required$/,tr('请在系统设置的隐私与安全性中允许 WTT Bot 控制此应用，并打开一个标准窗口后重试。','Allow WTT Bot to control this app in Privacy & Security. Open a standard window and retry.')):({
        'Reopen original apps':tr('请重新打开示范时使用的应用。','Reopen the apps from the lesson.'),
        'No verified result':tr('尚未得到计算结果。','No verified calculator result.'),
        'Ambiguous control':tr('有多个同名控件，已暂停。','Multiple matching controls. Paused.'),
        'Window changed':tr('原窗口不再可用。请返回原窗口后重新检查。','Return to the original window and recheck.'),
        'Show exactly one application window':tr('请只保留一个可见的目标窗口。','Show exactly one target window.'),
        'Visual site unavailable':tr('未能打开指定的 HTTPS 应用。','Unable to open the HTTPS app.'),
        'Visual site changed':tr('目标网页已改变，操作已停止。','The target page changed. Stopped.'),
        'Visual site closed':tr('应用窗口已关闭。','App window closed.'),
        'Visual task format':tr('请输入「视觉操作 https://网址 任务」，或指定一个已打开的应用窗口。','Enter “Visual task https://site task” or name an open app window.'),
        'Diagram format':tr('请使用「用 draw.io 绘制流程图：开始 → 处理 → 完成」，多条路径用分号分隔。','Use draw.io flowchart: Start → Work → Done. Separate paths with semicolons.'),
        'Diagram unavailable':tr('未能从 draw.io 核实图表，请检查网络后重试。','Could not verify the diagram with draw.io. Check the connection.'),
        'Canvas geometry unchanged':tr('画布中的图形没有变化，请检查当前工具。','No change to shapes. Check the active tool.'),
        'Reopen the original window':tr('窗口与断点不符，未执行操作。','The original window has changed. No action taken.'),
        'Checkpoint no longer current':tr('任务已结束或进度不一致，未重放。','Task ended or progress differs. Nothing replayed.'),
        'No safe remaining plan':tr('无法确认目标已全部完成，请检查已验证的步骤。','Check verified steps before continuing.'),
        'Budget reached':tr('本次任务已达到用量或轮次上限，已停止。','Token or turn limit reached. Task stopped.'),
        'Page changed':tr('页面已变化或不适合继续操作，已停止。','Page changed or unavailable. Task stopped.'),
        'Choose 1–3 open apps':tr('请选择一到三个已打开的应用。','Select one to three open apps.'),
        'Effect not confirmed':tr('没有确认操作结果。','Effect not confirmed.'),
        'Outside window content':tr('落点在窗口正文以外。','Outside the window content.'),
        'Condition timed out':tr('等待超时，未执行操作。','Condition timed out. No action taken.'),
        'Local model unavailable':tr('请升级 Mac 客户端或切回文字识别。','Update the desktop app or use OCR.'),
        'DeepSeek vision unavailable':tr('DeepSeek 无法分析当前画面。','DeepSeek could not analyze this frame.'),
        'WTT 429':tr('已达到任务或画面分析上限。','Task or frame budget reached.'),
        'Choose the source window':tr('请选择要观察的窗口。','Select a source window.'),
        'Select a unique phrase':tr('未找到唯一匹配的原文，未替换。','No unique match. Nothing replaced.'),
        'Session expired':tr('本次授权已到期。','Session expired.'),
        'OCR limit: 500':tr('识别内容超过 500 字，请选择要用的行。','Select up to 500 characters.'),
        'Screen recording permission required':tr('窗口识别需要系统录屏权限，也可直接选择图片。','Window capture requires Screen Recording access. You can also choose an image.'),
        'Cancelled':tr('已取消。','Cancelled.')
      } as Record<string,string>)[t.error]||t.error}</p>}
      {t.uncertain&&<p>{tr('未确认操作结果。请检查应用，任务不会自动重做。','Check the app. Unverified actions will not be repeated.')}</p>}
      {!idle&&t.visionCount!==undefined&&<Vision key={t.rid} bot={bot} tr={tr} t={t} run={run}/>}
      {!idle&&t.teaching&&<div className={s.row}>
        <small>{tr('本机教学','Local lesson')} · {demo.length}</small>
        <button disabled={t.working||t.phase!=='review'} onClick={()=>{point(undefined);void run('refreshDemo')}}>{tr('刷新控件','Refresh controls')}</button>
      </div>}
      {!idle&&!t.teaching&&!t.diagram&&!t.readOnly&&!['scheduled','recognizing'].includes(t.phase)&&<div className={s.row}>
        {t.phase==='review'?<button className={s.primary} disabled={t.working} onClick={()=>void run('run')}><Play size={14}/>{tr('查看并执行','Review and run')}</button>:
        t.phase==='paused'?<button className={s.primary} disabled={t.working||t.uncertain} onClick={()=>void run('resume')}><Play size={14}/>{tr('重新检查','Resume')}</button>:
        <button disabled={t.phase==='connecting'} className={s.primary} onClick={()=>void run('pause')}><Hand size={15}/>{tr('接管','Take over')}</button>}
        {t.hotkey&&<small>{local?'⌘ ⇧ .':'Ctrl Shift .'}</small>}
      </div>}
      {!t.teaching&&['paused','review'].includes(t.phase)&&!t.uncertain&&<div className={s.box}>
        <input value={update} placeholder={tr('追加要求','Update task')} onChange={e=>correct(e.target.value)}/>
        <button disabled={!update.trim()||t.working} onClick={()=>void run('revise',{goal:update}).then(()=>correct(''))}><ArrowUp size={16}/></button>
      </div>}
      {t.controls.length>0&&!t.cloud&&!idle&&<MapView t={t} tr={tr} add={c=>{point(c);fill(c.kind==='scroll'?'down':'')}}/>}
      {control&&!idle&&<div className={s.box}>{control.label}
        {control.kind!=='button'&&<input value={value} onChange={e=>fill(e.target.value)}/>}
         {control.kind==='text'&&<button onClick={()=>fill(value+'{{result}}')}>{tr('计算结果','Result')}</button>}
        <button disabled={demo.length>=64||control.kind==='text'&&!value} onClick={()=>{teach([...demo,{app:control.name,kind:control.kind,label:control.label,checked:control.checked,value}]);point(undefined)}}><Plus size={15}/>{tr('加入示范','Teach')}</button>
      </div>}
      <ol>{[...t.verified,...t.pending].map((a,i)=>t.route&&i<t.verified.length?null:<li key={i} data-current={i===t.verified.length&&!idle}>
        {i<t.verified.length?<Check size={15}/>:<span>{i+1}</span>}
        <div>{a.name} · {a.kind==='drag'?tr('拖拽','Drag'):a.kind==='click'?tr('点击','Click'):a.kind==='inspect'?tr('切换窗口','Inspect window'):a.visual||a.label}{a.value&&<b>{a.value.replaceAll('{{result}}',t.result||'{{result}}').replaceAll('{{title}}',t.title||'{{title}}').replaceAll('{{vision}}',tr('本机识别文字','Local OCR text'))}</b>}</div>
      </li>)}</ol>
      {t.result&&<output>{tr('计算结果','Result')} · {t.result}</output>}
      <details><summary>{tr('操作轨迹','Activity')} · {t.log.length}</summary>{t.log.map((l,i)=><small key={i}>{l}</small>)}</details>
      {!!(demo.length||t.verified.length)&&!t.verified.some(a=>a.replaceWith||['inspect','click','drag'].includes(a.kind))&&<details open={!!demo.length}>
        <summary>{tr('保存为本机技能','Save routine')}</summary>
        {demo.map((a,i)=><div key={i} className={s.row}>
          <button disabled={!i} title={tr('上移','Move up')} onClick={()=>{const steps=demo.slice();steps.splice(i,1);steps.splice(i-1,0,a);teach(steps)}}><ArrowUp size={14}/></button>
          <button title={tr('移除','Remove')} onClick={()=>teach(demo.filter((_,j)=>i!==j))}>{a.app} · {a.label} {a.value}<X size={13}/></button></div>)}
        <div className={s.box}><input value={name} placeholder={tr('技能名','Routine name')} onChange={e=>setName(e.target.value)}/>
        <button disabled={!name.trim()||(!demo.length&&t.verified.some(a=>a.value.includes('{{title}}')))} onClick={()=>void run('save',{name,steps:demo.length?demo:undefined}).then(r=>{if(r){setName('');teach([])}})}>{tr('保存','Save')}</button></div>
      </details>}
    </section>}
    <div className={s.box}>
      <textarea rows={2} value={goal} maxLength={1200} onChange={e=>edit(e.target.value)}
        placeholder={idle?tr('让电脑完成什么？','What should your computer do?'):tr('下一项任务','Next task')}/>
      <button className={s.primary} disabled={!goal.trim()} title={idle&&!data?.busy?tr('开始','Start'):tr('排队','Queue')}
        onClick={()=>idle&&!data?.busy?void start(goal):void run('enqueue',{goal}).then(r=>{if(r)edit('')})}><ArrowUp size={16}/></button>
    </div>
    {idle&&<div className={s.row}>
      {data?.lessonTools&&apps.some(a=>a.pid<0)&&<button disabled={data.busy} onClick={()=>void run('closeLessonTools')}>{tr('关闭练习窗口','Close practice windows')}</button>}
      {data?.lessons&&<button disabled={data.busy} onClick={()=>pids.length?
        void run('teach',{pids,token}).then(r=>{if(r){teach([]);point(undefined)}}):
        void run('apps').then(r=>{list(r?.apps||[]);windowSource(0)})}>
        <Workflow size={14}/>{pids.length?tr('开始教学','Start lesson'):tr('跨应用教学','Teach across apps')}</button>}
      <button onClick={()=>void run('apps').then(r=>{list(r?.apps||[]);choose([]);windowSource(0);if(!local)describe(false)})}><Plus size={14}/>{tr('应用','Apps')}</button>
      {getDesktopBridge()?.canvasBoard&&<button onClick={()=>void run('canvas')}><PenTool size={14}/>{tr('画布','Canvas')}</button>}
      {data?.recentDiagram&&!(t?.diagram&&t.phase==='done')&&<button onClick={()=>void run('diagram')}><Workflow size={14}/>{tr('最近图表','Last diagram')}</button>}
      {local&&<button aria-pressed={image} onClick={()=>{scan(!image);windowSource(0)}}><ScanText size={15}/>{tr('识别图片','Image')}</button>}
      <button aria-pressed={file} title="{{input}}" onClick={()=>pick(!file)}><FileText size={15}/>{tr('本机文本','Local text')}</button>
      {file&&<small>{'{{input}}'}</small>}
    </div>}
    {idle&&enhanced&&<div className={s.options}>
      {!scene&&<label><Timer size={15}/><select aria-label={tr('开始时间','Start time')} value={delay} onChange={e=>schedule(Number(e.target.value))}>
        {[0,15,60,300,600,1800,3300].map(n=><option key={n} value={n}>{n===0?tr('立即开始','Start now'):n<60?tr('15 秒后','In 15 sec'):tr(n/60+' 分钟后','In '+n/60+' min')}</option>)}
      </select></label>}
      {pids.length>0&&!image&&<label><ScanLine size={15}/><select value={source} aria-label={tr('视觉来源','Visual source')} onChange={e=>{const id=Number(e.target.value);windowSource(id);if(!local){describe(!!id);pick(false);schedule(0);monitor(0);watch('')}}}>
        <option value="0">{tr('仅控件','Controls only')}</option>
        {apps.filter(a=>pids.includes(a.pid)).map(a=><option value={a.pid} key={a.pid}>{tr('识别窗口 · ','Read window · ')}{a.name}</option>)}
      </select></label>}
      {local&&getDesktopBridge()?.sceneVision&&(image||!!source)&&<button aria-pressed={scene}
        onClick={()=>{describe(!scene);pick(false);schedule(0);monitor(0);watch('')}}><ScanLine size={14}/>{getDesktopBridge()?.deepSeekVision?tr('DeepSeek 视觉','DeepSeek Vision'):tr('看懂画面','Visual analysis')}</button>}
      {!!source&&scene&&<label><Timer size={15}/><select aria-label={tr('任务时限','Time limit')} value={minutes} onChange={e=>monitor(Number(e.target.value))}>
        {[0,1,15,60,240,480].map(n=><option key={n} value={n}>{!n?tr('默认时限','Default limit'):(getDesktopBridge()?.visualGestures?tr('最长 ','Up to '):tr('只读观察 ','Read only · '))+(n<60?n+tr(' 分钟',' min'):n/60+tr(' 小时',' h'))}</option>)}
      </select></label>}
      {local&&!!source&&(!scene||getDesktopBridge()?.visualGestures)&&<input value={condition} onChange={e=>watch(e.target.value)} placeholder={tr('等待文字出现（可选）','Wait for text (optional)')} maxLength={80}/>}
    </div>}
    {idle&&apps.length>0&&<div className={s.tabs}>{apps.map(a=><button key={a.pid} aria-pressed={pids.includes(a.pid)}
      onClick={()=>{windowSource(0);if(!local)describe(false);choose(pids.includes(a.pid)?pids.filter(p=>p!==a.pid):[...pids,a.pid].slice(-3))}}>{a.name}</button>)}</div>}
    {data?.queue.map(q=><div key={q.id} className={s.row}><span>{q.goal}</span>
      <button disabled={!idle||data.busy} onClick={()=>void start(q.goal).then(r=>{if(r)void run('dequeue',{id:q.id})})}><Play size={14}/></button>
      <button onClick={()=>void run('dequeue',{id:q.id})}><X size={14}/></button>
    </div>)}
    {data?.skills.map(skill=><details key={skill.id} open={skill.at===0}>
      <summary>{skill.name} · {skill.at===0?tr('到时间了','Due'):skill.at?new Date(skill.at).toLocaleString():skill.steps.length}</summary>
      {skill.steps.map((a,i)=><small key={i}>{a.app} · {a.label} {a.value}</small>)}
      <div className={s.row}>
        <button disabled={!idle||data.busy} onClick={()=>void start(skill.name,skill.id)}><ChevronRight size={15}/>{tr('回放','Replay')}</button>
        <button onClick={()=>void run('delete',{id:skill.id})}><Trash2 size={15}/></button>
      </div>
      <div className={s.box}><input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/>
        <button onClick={()=>void run('schedule',{id:skill.id,at:new Date(date).getTime()})}><Clock size={14}/>{tr('提醒','Remind')}</button></div>
    </details>)}
  </div>
}
