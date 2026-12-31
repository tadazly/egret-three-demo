import { language, t, type Phrase } from './language'
import { msg } from './messages'
import { sections as sectionNames, type Section } from './sections'
import type { Part } from './demo'
import type { Route } from './nav'

const files = import.meta.glob<string>(
  [
    '../demos/*/*.ts',
    '../main.ts',
    '../shell.ts',
    './demo.ts',
    './session.ts',
    './ui.ts',
    './nav.ts',
    './language.ts',
    './messages.ts',
    './status.ts',
  ],
  {
    query: '?raw',
    import: 'default',
  },
)

const examples = {
  robot: [msg.blending, 'https://threejs.org/examples/webgl_animation_skinning_morph.html'],
  tokyo: [msg.keyframes, 'https://threejs.org/examples/webgl_animation_keyframes.html'],
  fox: [msg.foxGlb, 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox'],
  shoe: [msg.variants, 'https://threejs.org/examples/webgl_loader_gltf_variants.html'],
  assembly: [
    msg.assemblySource,
    'https://github.com/tadazly/egret-three-demo/tree/main/src/demos/assembly',
  ],
} as const

/** 分页读取构建时的 .ts 原文，示例和展示的代码保持同步。 */
export function sourceView(host: HTMLElement) {
  const select = host.querySelector('select')!
  const sections = host.querySelector<HTMLSelectElement>('.sections')!
  const code = host.querySelector('code')!
  const copy = host.querySelector('button')!
  const reference = host.querySelector('a')!
  let request = 0
  let feedback = 0
  let current: Route | undefined
  let pending: Phrase | undefined
  let buttonText: Phrase = msg.copy

  function setCopy(value: Phrase) {
    buttonText = value
    copy.textContent = t(value)
  }

  function sectionTitle(key: string) {
    return language === 'en' ? (sectionNames[key as Section] ?? key) : key
  }

  function translate() {
    setCopy(buttonText)
    if (pending) code.textContent = t(pending)
    if (!current) return
    const [name, url] = examples[current]
    reference.textContent = t(msg.reference) + ' · ' + t(name) + ' ↗'
    reference.href = url
    for (const option of select.options) {
      const path = option.value
      option.text = path.startsWith('../demos/')
        ? path.slice('../demos/'.length)
        : t(msg.shared) + ' / ' + path.split('/').pop()
    }
    for (const option of sections.options) {
      option.text = option.dataset.section ? sectionTitle(option.dataset.section) : t(msg.fullFile)
    }
  }

  async function show(section?: string) {
    const token = ++request
    sections.hidden = true
    copy.disabled = true
    setCopy(msg.copy)
    pending = msg.readCode
    code.textContent = t(pending)
    try {
      const [source, { typescript }] = await Promise.all([files[select.value](), import('./typescript')])
      if (token !== request) return
      // 从同一份源码提取片段。只去掉共同缩进，复制时保留换行。
      const slices = [source]
      sections.replaceChildren(new Option(t(msg.fullFile), '0'))
      for (const match of source.matchAll(
        /^([ \t]*)\/\/ #region (.+)\r?\n([\s\S]*?)^[ \t]*\/\/ #endregion/gm,
      )) {
        const lines = match[3]
          .trimEnd()
          .split(/\r?\n/)
          .map((line) => (line.startsWith(match[1]) ? line.slice(match[1].length) : line))
        const option = new Option(sectionTitle(match[2]), String(slices.length))
        option.dataset.section = match[2]
        sections.add(option)
        if (section === match[2]) sections.selectedIndex = slices.length
        slices.push(lines.join('\n'))
      }
      sections.hidden = slices.length === 1
      function display() {
        code.innerHTML = typescript(slices[sections.selectedIndex])
        code.parentElement!.scrollTo(0, 0)
        setCopy(msg.copy)
      }
      sections.onchange = display
      display()
      pending = undefined
      copy.disabled = false
    } catch {
      if (token !== request) return
      pending = msg.readFailed
      code.textContent = t(pending)
    }
  }
  select.onchange = () => void show()
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent ?? '')
      setCopy(msg.copied)
    } catch {
      const range = document.createRange()
      range.selectNodeContents(code)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      setCopy(msg.manualCopy)
    }
    window.clearTimeout(feedback)
    feedback = window.setTimeout(() => {
      setCopy(msg.copy)
    }, 1600)
  }
  function load(route: Route, target?: Part['source']) {
    current = route
    const prefix = '../demos/' + route + '/'
    const paths = Object.keys(files).filter((key) => key.startsWith(prefix))
    paths.sort((a, b) => Number(b.endsWith('/index.ts')) - Number(a.endsWith('/index.ts')))
    select.replaceChildren()
    for (const path of [
      ...paths,
      '../main.ts',
      '../shell.ts',
      './demo.ts',
      './session.ts',
      './ui.ts',
      './nav.ts',
      './language.ts',
      './messages.ts',
      './status.ts',
    ]) {
      select.add(new Option('', path))
    }
    translate()
    if (target && paths.includes(prefix + target.file)) select.value = prefix + target.file
    void show(target?.section)
  }
  return { load, translate }
}
