// Only detect a possible secret. The native bridge parses the actual send gesture.
export function withoutChatPassword(text: string): string | undefined {
  if (!/(?:ssh|登录|登陆|远程|(?:\d{1,3}\.){3}\d{1,3}|(?:密码|口令|\bpassword\b|\bpasswd\b)\s*[:：=])/i.test(text)) return
  const cleaned = text
    .replace(/ssh:\/\/([^/\s:]+):[^\s]*@/gi, 'ssh://$1@')
    .replace(/\bsshpass\s+-p\s*(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\r\n]*)/gi, '')
    .replace(/(?:密码|口令|\bpassword\b|\bpasswd\b)(?:\s*(?:是|为|[:：=])\s*|\s+|(?=[\w'"“!#$%&*@]))(?:"(?:\\.|[^"\\])*"|'[^']*'|“[^”]*”|['"“][^\r\n]*|(?:\\[^\r\n]|[^\s，。；\\])+\\?)/gi, '')
  if (cleaned !== text) return cleaned.trim()
}
