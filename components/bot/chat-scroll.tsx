import {useLayoutEffect, useRef, useState} from 'react'
import {ArrowDown} from 'lucide-react'
import type {Tr} from './model'
import s from './bot.module.css'

// The first child wraps the timeline. Watch both reflow and the available viewport.
export function useChatScroll(key: string | undefined, tr: Tr, enabled = true) {
  const scroll = useRef<HTMLDivElement>(null)
  const pin = useRef(true)
  const extent = useRef(0)
  const [away, setAway] = useState(false)
  useLayoutEffect(() => {
    pin.current = true
    setAway(false)
  }, [key])
  function latest() {
    pin.current = true
    setAway(false)
    const el = scroll.current
    if (el) el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(() => {
    const el = scroll.current
    if (!enabled || !el) return
    const follow = () => {
      if (!el.clientHeight) return
      extent.current = el.scrollHeight - el.clientHeight
      if (pin.current) el.scrollTop = el.scrollHeight
      else if (extent.current <= 0) latest()
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [key, enabled])
  function onScroll() {
    const el = scroll.current
    if (!el || !el.clientHeight) return
    const next = el.scrollHeight - el.clientHeight
    // Native zoom can emit scroll before ResizeObserver sees the new layout.
    if (pin.current && next !== extent.current) {
      extent.current = next
      el.scrollTop = el.scrollHeight
      return
    }
    pin.current = next - el.scrollTop < 96
    setAway(!pin.current)
  }
  return {scroll, pin, onScroll, latest, jumpButton: away &&
    <button type="button" className={s.bottom} aria-label={tr('回到最新消息','Jump to latest')}
      onClick={latest}><ArrowDown size={16}/></button>}
}
