import hljs from 'highlight.js/lib/core'
import ts from 'highlight.js/lib/languages/typescript'
import 'highlight.js/styles/github.css'

hljs.registerLanguage('typescript', ts)

/** 仅高亮随项目构建的本地 TypeScript 文件。 */
export function typescript(source: string) {
  return hljs.highlight(source, { language: 'typescript' }).value
}
