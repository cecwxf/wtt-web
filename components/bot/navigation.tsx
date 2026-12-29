'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import s from './bot.module.css'

export function ActionMenu({ label, trigger, children, picker=false }: {
  label: string; trigger: ReactNode; children: (close: () => void) => ReactNode; picker?:boolean
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  const close = () => setOpen(false)
  return <div ref={root} className={s.actionMenu} data-open={open} data-picker={picker||undefined}
    onBlur={e=>{if(picker&&e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))close()}} onKeyDown={e => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      close()
      button.current?.focus()
    }
  }}>
    <button ref={button} type="button" className={picker?s.mode:s.icon} aria-label={label} aria-expanded={open}
      title={label} onClick={() => setOpen(current => !current)}>{trigger}</button>
    {open && <div className={s.menuContent} role="group" aria-label={label}>{children(close)}</div>}
  </div>
}

export function ResizeRail({ label, width, side, max, onWidth }: {
  label: string; width: number; side: 'left' | 'right'; max: number; onWidth: (width: number) => void
}) {
  const drag = useRef<{ x: number; width: number } | null>(null)
  const direction = side === 'left' ? 1 : -1
  const change = (value: number) => onWidth(Math.min(max, Math.max(220, value)))
  return <div className={s.resizeRail} data-edge={side} role="separator" aria-orientation="vertical"
    tabIndex={0} aria-label={label} aria-valuenow={width} aria-valuemin={220} aria-valuemax={max}
    onPointerDown={e => {
      if (e.button !== 0) return
      drag.current = { x: e.clientX, width }
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e => { if (drag.current) change(drag.current.width + direction * (e.clientX - drag.current.x)) }}
    onLostPointerCapture={() => { drag.current = null }}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      change(width + direction * (e.key === 'ArrowLeft' ? -16 : 16))
    }}/>
}
