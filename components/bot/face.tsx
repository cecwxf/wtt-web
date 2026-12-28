import type { CSSProperties, PointerEvent } from 'react'
import type { Tr } from './model'
import s from './bot.module.css'

const colors = ['#bca8f2', '#eea078', '#84cdb8', '#eaa0b6', '#e7c36e', '#afaff0', '#80becd', '#b4ca83']
const palette = [
  ['墨色','Ink','var(--ink)'],['棕色','Brown','#aa713e'],['红色','Red','#ff354c'],
  ['橙色','Orange','#ff7014'],['琥珀色','Amber','#ffa51b'],['黄色','Yellow','#ffd416'],
  ['绿色','Green','#09bc70'],['青色','Teal','#11bcac'],['蓝色','Blue','#2386ff'],
  ['紫罗兰色','Violet','#9461ff'],['品红色','Magenta','#fb3599'],['灰色','Gray','#858589'],
]
const shapes = [
  ['团块','Pebble','M50 5C76 5 95 25 95 53C95 77 75 95 49 95C21 95 5 75 5 51C5 26 24 5 50 5Z'],
  ['云朵','Cloud','M10 43C6 16 30 7 45 13C64 -1 88 15 88 35C105 47 96 75 78 78C65 96 48 94 37 88C9 94 -2 62 10 43Z'],
  ['方形','Square','M20 10H80Q90 10 90 20V80Q90 90 80 90H20Q10 90 10 80V20Q10 10 20 10Z'],
  ['星芒','Spark','M39 13Q50 -9 61 13L71 31L90 40Q108 50 90 60L71 69L61 87Q50 109 39 87L29 69L10 60Q-8 50 10 40L29 31Z'],
  ['四叶草','Clover','M50 14C77 -8 107 24 86 50C107 76 76 107 50 86C24 107 -7 76 14 50C-7 24 23 -8 50 14Z'],
  ['爱心','Heart','M50 23C12 -14 -16 35 17 64L41 87Q50 95 59 87L83 64C116 35 88 -14 50 23Z'],
  ['花朵','Flower','M31 21C36 -2 64 -2 69 21C92 13 104 40 86 52C103 70 84 93 67 82C61 103 32 101 31 81C10 91 -3 64 14 50C-3 34 10 13 31 21Z'],
  ['水滴','Drop','M36 13Q50 -3 64 13C84 36 91 49 91 59C91 108 9 108 9 59C9 49 16 36 36 13Z'],
  ['胶囊','Capsule','M38 15H62A35 35 0 0 1 62 85H38A35 35 0 0 1 38 15Z'],
  ['楔形','Wedge','M18 26Q20 4 40 13L85 39Q107 52 84 65L36 87Q11 96 13 74Z'],
  ['房子','House','M11 44Q11 38 18 33L43 11Q50 5 57 11L82 33Q89 38 89 44V80Q89 90 79 90H21Q11 90 11 80Z'],
  ['星形','Star','M39 15Q50 -7 61 15L69 29L86 32Q105 36 89 52L78 63L80 81Q82 99 65 90L50 82L35 90Q18 99 20 81L22 63L11 52Q-5 36 14 32L31 29Z'],
  ['六边形','Hexagon','M41 8Q50 3 59 8L84 23Q91 27 91 36V64Q91 73 84 77L59 92Q50 97 41 92L16 77Q9 73 9 64V36Q9 27 16 23Z'],
]

export const avatarId = (shape:number, color:number) => colors.length + shape * palette.length + color
export const avatarColor = (value:number) => colors[value] ?? palette[(value-colors.length)%palette.length]?.[2] ?? '#2386ff'
export function FacePicker({value, onChange, tr}: {value:number; onChange:(index:number)=>void; tr:Tr}) {
  const custom = value >= colors.length
  const shape = custom ? Math.floor((value - colors.length)/palette.length) : 0
  const color = custom ? (value - colors.length)%palette.length : 8
  return <div className={s.picker}>
    <div className={s.shapes} role="group" aria-label={tr('角色形状','Shape')}>
      {shapes.map(([zh,en],i)=><button type="button" key={en} title={tr(zh,en)} aria-label={tr(zh,en)}
        aria-pressed={custom && i===shape} onClick={()=>onChange(avatarId(i,color))}>
        <Face index={avatarId(i,color)} size={34} motion={false}/>
      </button>)}
    </div>
    <div className={s.swatches} role="group" aria-label={tr('角色颜色','Color')}>
      {palette.map(([zh,en,paint],i)=><button type="button" key={en} title={tr(zh,en)} aria-label={tr(zh,en)}
        aria-pressed={custom && i===color} onClick={()=>onChange(avatarId(shape,i))}>
        <span style={{background:paint}}/>
      </button>)}
    </div>
    <details open={!custom}><summary>{tr('经典头像','Classic avatars')}</summary>
      <div className={s.faces}>{colors.map((_,i)=><button type="button" key={i}
        aria-label={tr('头像 ','Avatar ')+(i+1)} aria-pressed={value===i} onClick={()=>onChange(i)}>
        <Face index={i} size={25}/>
      </button>)}</div>
    </details>
  </div>
}

function gaze(e:PointerEvent<HTMLSpanElement>){
  if(e.pointerType!=='mouse'||matchMedia('(prefers-reduced-motion:reduce)').matches)return
  const face=e.currentTarget
  const box=face.getBoundingClientRect()
  face.style.setProperty('--look-x',String(Math.round(((e.clientX-box.left)/box.width-.5)*13)))
  face.style.setProperty('--look-y',String(Math.round(((e.clientY-box.top)/box.height-.5)*10)))
}

export default function Face({
  index,
  status,
  size = 40,
  title,
  motion = true,
  ambient = size >= 40,
}: {
  index: number
  status?: string
  size?: number
  title?: string
  motion?: boolean
  ambient?: boolean
}) {
  const variant = index - colors.length
  const path = shapes[Math.floor(variant/palette.length)]?.[2]
  const shade = variant % palette.length
  return (
    <span
      title={title}
      className={s.face}
      data-status={status}
      data-index={index}
      data-motion={motion}
      data-ambient={ambient}
      onPointerMove={motion&&path?gaze:undefined}
      onPointerLeave={e=>{
        e.currentTarget.style.removeProperty('--look-x')
        e.currentTarget.style.removeProperty('--look-y')
      }}
      style={{ '--face': colors[index] ?? colors[0], fontSize: size } as CSSProperties}
      aria-hidden
    >
      {path ? <i className={s.character}>
        <svg viewBox="0 0 100 100" width="100%" height="100%">
          <path d={path} fill={palette[shade][2]}/>
          <g fill={shade===0?'var(--bg)':'#16141a'} className={s.gaze}>
            <g>
            <rect x="47" y="32" width="8" height="19" rx="4"/>
            <rect x="65" y="32" width="8" height="19" rx="4"/>
            </g>
            {status==='speaking'&&<ellipse className={s.vocal} cx="57" cy="59" rx="6" ry="4"/>}
            {(status==='done'||status==='failed')&&<path d={status==='done'?'M50 57 Q56 65 62 57':'M50 61 Q56 54 62 61'}
              stroke={shade===0?'var(--bg)':'#16141a'} strokeLinecap="round" fill="none"/>}
          </g>
        </svg>
      </i> : <i>
        <b />
        <b />
        <em />
      </i>}
    </span>
  )
}
