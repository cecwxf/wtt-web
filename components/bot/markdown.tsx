import { memo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import s from './bot.module.css'

export default memo(function Markdown({ text }: { text: string }) {
  return (
    <div className={s.markdown}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          img: () => null,
          a: ({ href, children }) => {
            if (!href || !/^https?:\/\//.test(href)) return <span>{children}</span>
            // GFM can include the next Chinese sentence in a bare URL.
            const raw = typeof children === 'string' ? children : ''
            const end = raw.search(/[。，；！？、（）]/)
            const split = end > 0 && /^https?:\/\//.test(raw) && encodeURI(raw) === href
            return <>
              <a target="_blank" rel="noopener noreferrer" href={split ? raw.slice(0, end) : href}>
                {split ? raw.slice(0, end) : children}
              </a>
              {split && raw.slice(end)}
            </>
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})
