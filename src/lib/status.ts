import { onLanguageChange, t, type Phrase } from './language'
import { msg } from './messages'
import { titles, type Route } from './nav'

const status = document.querySelector<HTMLElement>('#status')!
const line = status.querySelector('span')!
const button = status.querySelector('button')!
let current: Phrase | null = msg.starting

function translate() {
  line.textContent = current ? t(current) : ''
  button.textContent = t(msg.retry)
}

onLanguageChange(translate)

export function showStatus(message: Phrase | null, retry?: () => void) {
  current = message
  translate()
  button.onclick = retry ?? null
  button.hidden = !retry
  status.hidden = !message
}

export function sceneStatus(route: Route, retry?: () => void) {
  const { en, zh } = titles[route]
  if (!retry) showStatus({ en: `Loading ${en}…`, zh: `正在加载${zh}…` })
  else
    showStatus(
      {
        en: `Could not load ${en}. Try again.`,
        zh: `${zh}加载失败，请重试。`,
      },
      retry,
    )
}
