// Routing never sends the whole user request to a search engine without review.
const sites: [RegExp, string][] = [
  [/sauce\s*demo|swag labs/i, 'www.saucedemo.com/inventory.html'],
  [/github/i, 'github.com'],
  [/维基百科/, 'zh.wikipedia.org'],
  [/wikipedia/i, 'en.wikipedia.org'],
  [/python/i, 'www.python.org'],
  [/苹果官网|apple/i, 'www.apple.com'],
  [/知乎/, 'www.zhihu.com'],
  [/deepseek/i, 'www.deepseek.com'],
  [/淘宝/, 'www.taobao.com'],
  [/京东/, 'www.jd.com'],
  [/小红书/, 'www.xiaohongshu.com'],
  [/wtt/i, 'www.wtt.sh'],
  [/hacker news/i, 'news.ycombinator.com'],
  [/books to scrape/i, 'books.toscrape.com'],
]
export function browserRoute(prompt: string) {
  const text = prompt.trim()
  // Explicit machine operations must not send a host or path to a search provider.
  if (/\b(?:ssh|scp|sftp|local_agent|local_write|local_read)\b/i.test(text) ||
    (!/https?:\/\/|浏览器|官网|\bbrowser\b/i.test(text) &&
      /本机|本地文件|(?:我的|这台|当前)(?:电脑|机器|设备|计算机|主机|系统|mac|pc)|\b(?:my|this|current) (?:computer|machine|device|system|mac|pc|laptop)\b|\blocal (?:file|disk|folder|directory|shell)\b|(?:^|\s)(?:~\/|\/(?:home|Users|tmp)\/|[A-Z]:\\)/i.test(text))) return
  if (!/https?:\/\/|上网|联网|官网|浏览器|网站|\b(?:online|website|browser)\b/i.test(text) &&
      /系统版本|处理器架构|磁盘空间|剩余内存|已安装的|(?:压缩包|目录中|文件夹)|\.(?:7z|zip|rar|tar|tgz)\b/i.test(text)) return
  // A shared specialist is an internal directory entry, not a web search.
  if (/(?:共享|团队)\s*(?:bot|智能体)|\b(?:shared|team)\s+bots?\b/i.test(text)
      && !/https?:\/\/|上网|联网|浏览器|\b(?:online|browser)\b/i.test(text)) return
  // A local checkpoint, file search or job lookup is not a web query.
  if (!/https?:\/\/|上网|联网|官网|浏览器|网站|\b(?:online|website|browser)\b/i.test(text) &&
    /压缩(?:当前)?(?:会话|上下文)|compact (?:this )?(?:session|context)|\b(?:background_shell|job_output|job_list|job_kill|mcp_call|mcp_list|parallel_analysis|parallel_write|parallel_project|local_read|local_write|grep|glob)\b/i.test(text)) return
  // Explicit desktop delegation takes precedence over terms inside the CLI task.
  if (/\blocal_agent\b|(?:本机|本地|local)\s*(?:的\s*)?(?:codex|claude(?: code)?)\b/i.test(text)) return
  if (
    /^\/|(?:不要|禁止|无需|不需要|不用|不)(?:使用)?(?:联网|打开|浏览|访问|搜索)|do not (?:open|browse|visit|search)|^(如何|怎么|怎样|how (can|to|do))|^http:\/\//i.test(
      text,
    )
  )
    return
  const url = text.match(/https:\/\/[^\s，。！；、（）“”<>「」]+/i)?.[0]?.replace(/[.,;:!?)]*$/, '')
  const host = text.match(
    /(?:[a-z\d-]+\.)+(?:com|dev|org|io|sh|net|cn|ai|app|edu|gov)(?![\w.-])(?:\/[^\s，。！；、“”<>]*)?/i,
  )?.[0]
  const interact =
    /浏览器|点击|点开|排序|筛选|填表|填写|输入|翻页|下一页|登录|登陆|接管|下载|上传|交互|跨页|\.xlsx|excel|低到高|高到低|最便宜|\b(browser|sort|filter|click|fill|log in|sign in|upload|download|next page|cheapest)\b/i.test(
      text.replace(/(?:不要|不必|无需|不用)(?:下载|填写|登录|点击|上传)/g, ''),
    )
  const search =
    /(?:上网|联网|搜索|检索|查一下|查找|搜一下|搜一搜|官网|网页|最新.{0,15}(?:新闻|价格|发布)|\b(search|look up|find online)\b)/i.test(
      text,
    )
  if (!interact && (!search || url) && !/访问|打开|进入|浏览|\b(?:open|visit|browse)\b/i.test(text)) return
  if (!url && !host && !search && !/浏览器|网站|访问|打开|登录|进入|商城|商品|上架|\b(?:open|browser|visit|website|browse)\b/i.test(text)) return
  if (!url && !host && !/联网|上网|官网|浏览器|网站/i.test(text) && /工作区|知识库|附件|workspace|attachment/i.test(text)) return
  if (url && !interact) return // existing public-page reader / screenshot path
  if (/https?:\/\//i.test(text) && !url) return
  if (url || host) return { address: url || 'https://' + host, query: '' }
  const site = sites.find(([re]) => re.test(text))
  if (site && (!search || /访问|打开|进入|官网|浏览器|登录|open|visit/i.test(text)))
    return { address: 'https://' + site[1], query: '' }
  if (!search && !/浏览器|打开.{1,30}(?:网站|主页)|\b(?:browser|visit)\b/i.test(text)) return
  const query = text
    .replace(
      /^(请|帮我|在浏览器|用浏览器|打开浏览器|联网|搜索|搜一下|查一下|查找|访问|打开|search for|search|\s|[，,:：])+/i,
      '',
    )
    .split(/[，。；\n]/)[0]
    .slice(0, 120)
  return { address: '', query }
}
