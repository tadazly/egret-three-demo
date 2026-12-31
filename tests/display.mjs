// Actions 使用 CPU 渲染 WebGL。缩小浏览器窗口，保留 16:9 比例和完整交互流程。
const software = process.env.GITHUB_ACTIONS === 'true'
export const viewport = software ? { width: 768, height: 432 } : { width: 1280, height: 720 }
export const recoveryViewport = software ? viewport : { width: 1366, height: 768 }
export const timeout = software ? 60_000 : 15_000
