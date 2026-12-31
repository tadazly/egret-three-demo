import { install } from 'egret-three-adapter'
import { asset } from './lib/demo'
import { mountLanguagePicker, onLanguageChange, t } from './lib/language'
import { msg } from './lib/messages'
import { showStatus } from './lib/status'
import { start } from './shell'
import './style.css'

mountLanguagePicker(document.querySelector('.language-picker')!)
onLanguageChange(() => {
  document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content = t(msg.pageDescription)
})
const reload = () => location.reload()

function loadEui() {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = asset('vendor/eui.min.js')
    const failed = () => reject(new Error('EUI failed to load'))
    script.onload = () => (typeof eui !== 'undefined' && eui.Group ? resolve() : failed())
    script.onerror = failed
    document.head.append(script)
  })
}

async function boot() {
  // EUI 的经典脚本依赖 install() 注册的 window.egret。
  const adapter = install({
    samples: 4,
    onLost() {
      showStatus(msg.contextLost, reload)
    },
    onRestore() {
      // 重新载入当前示例，重建模型、着色器和应用持有的外部纹理。
      location.reload()
    },
  })
  await loadEui()

  class Showcase extends egret.DisplayObjectContainer {
    constructor() {
      super()
      this.once(
        egret.Event.ADDED_TO_STAGE,
        () => {
          start(adapter, this)
        },
        this,
      )
    }
  }
  Object.assign(window, { Showcase })
  // EUI 图形在主画布上直接绘制。低 DPI 屏幕适度超采样，限制大屏的像素开销。
  const budget = Math.sqrt(3_600_000 / (innerWidth * innerHeight))
  const canvasScaleFactor = Math.max(1, Math.min(Math.max(devicePixelRatio, 1.5), budget, 2))
  adapter.egret.runEgret({ renderMode: 'webgl', canvasScaleFactor })
}

boot().catch((error) => {
  console.error(error)
  const message = error instanceof Error ? error.message : ''
  const reason = message.startsWith('EUI')
    ? msg.euiFailed
    : /webgl|context/i.test(message)
      ? msg.webglFailed
      : msg.startupFailed
  showStatus(reason, reload)
})
