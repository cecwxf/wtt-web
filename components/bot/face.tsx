import type { CSSProperties } from 'react'
import s from './bot.module.css'

const colors = ['#bca8f2', '#eea078', '#84cdb8', '#eaa0b6', '#e7c36e', '#afaff0', '#80becd', '#b4ca83']
export default function Face({
  index,
  status,
  size = 40,
  title,
  motion = true,
}: {
  index: number
  status?: string
  size?: number
  title?: string
  motion?: boolean
}) {
  return (
    <span
      title={title}
      className={s.face}
      data-status={status}
      data-index={index}
      data-motion={motion}
      style={{ '--face': colors[index] ?? colors[0], fontSize: size } as CSSProperties}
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
