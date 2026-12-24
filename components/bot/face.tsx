import type { CSSProperties } from 'react'
import s from './bot.module.css'

const colors = ['#92bbff', '#ff985c', '#6cdcc2', '#ff93b4', '#ffd152', '#b398ff', '#72d9fa', '#b1dd67']
export default function Face({
  index,
  status,
  size = 40,
  title,
}: {
  index: number
  status?: string
  size?: number
  title?: string
}) {
  return (
    <span
      title={title}
      className={s.face}
      data-status={status}
      data-index={index}
      style={{ '--face': colors[index], fontSize: size } as CSSProperties}
      aria-hidden
    >
      <i>
        <b />
        <b />
        <em />
      </i>
    </span>
  )
}
