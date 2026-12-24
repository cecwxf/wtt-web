import type { CSSProperties } from 'react'
import s from './bot.module.css'

const colors = ['#98baff', '#ffab72', '#78d9bf', '#ed9aca', '#f2cf5c', '#b8a3ff', '#9cdced', '#b8d87c']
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
      </i>
    </span>
  )
}
