// Keep marked SSH credentials out of the prompt. Return a draft for review,
// never a replacement instruction to dispatch automatically.
export function withoutChatPassword(text: string): string | undefined {
  if (!/(?:\bssh(?:pass)?\b|登录|登陆|远程|(?:\d{1,3}\.){3}\d{1,3})/i.test(text)) return
  const cleaned = text
    .replace(/ssh:\/\/([^/\s:]+):[^\s]*@/gi, 'ssh://$1@')
    .replace(/\bsshpass\s+-p\s*(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\r\n]*)/gi, '')
    .replace(/(?:密码|口令|\bpassword\b|\bpasswd\b)(?:\s*(?:是|为|[:：=])\s*|\s+|(?=[\w'"“!#$%&*@]))(?:"(?:\\.|[^"\\])*"|'[^']*'|“[^”]*”|['"“][^\r\n]*|(?:\\[^\r\n]|[^\s，。；\\])+\\?)/gi, '')
  if (cleaned !== text) return cleaned.trim()
}
