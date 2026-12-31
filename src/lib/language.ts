import './language.css'

type Language = 'en' | 'zh'
type Preference = Language | 'auto'
export type Phrase = Readonly<Record<Language, string>>

const storageKey = 'egret-three-demo.language'
const listeners = new Set<() => void>()

function readPreference(): Preference {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'en' || saved === 'zh') return saved
  } catch {
    // 禁用站点存储时，仍可在当前页面切换。
  }
  return 'auto'
}

function resolveLanguage(preference: Preference): Language {
  if (preference !== 'auto') return preference
  const tag =
    navigator.languages?.[0] || navigator.language || Intl.DateTimeFormat().resolvedOptions().locale
  return /^zh(?:[-_]|$)/i.test(tag) ? 'zh' : 'en'
}

let preference = readPreference()
export let language = resolveLanguage(preference)

export function t(phrase: Phrase) {
  return phrase[language]
}

/** 页面级订阅。示例的文本统一由场景切换器刷新，避免保留已卸载的模型。 */
export function onLanguageChange(update: () => void) {
  listeners.add(update)
  update()
  return () => listeners.delete(update)
}

function renderLanguage() {
  language = resolveLanguage(preference)
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  listeners.forEach((update) => update())
}

renderLanguage()
window.addEventListener('languagechange', () => {
  if (preference === 'auto') renderLanguage()
})
window.addEventListener('storage', (e) => {
  if (e.key !== storageKey && e.key !== null) return
  preference = readPreference()
  renderLanguage()
})

export function mountLanguagePicker(host: HTMLElement) {
  host.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.2" ry="9.5"/>
      <path d="M2.5 12h19"/>
    </svg>
    <span aria-hidden="true"></span>
    <svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>
    <select>
      <option value="auto"></option>
      <option value="en" lang="en">English</option>
      <option value="zh" lang="zh-CN">简体中文</option>
    </select>`
  const select = host.querySelector('select')!
  const label = host.querySelector('span')!
  select.onchange = () => {
    preference = select.value as Preference
    try {
      if (preference === 'auto') localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, preference)
    } catch {
      // 保留内存中的选择。
    }
    renderLanguage()
    select.blur()
  }
  onLanguageChange(() => {
    const title = t({ en: 'Language', zh: '语言' })
    select.setAttribute('aria-label', title)
    select.title = title
    select.options[0].textContent = t({ en: 'Browser default', zh: '跟随浏览器' })
    select.value = preference
    label.textContent = t({ en: 'EN', zh: '中文' })
  })
}
