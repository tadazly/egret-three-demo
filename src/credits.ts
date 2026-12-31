import license from '../LICENSE?raw'
import { mountLanguagePicker, onLanguageChange, t } from './lib/language'
import { msg } from './lib/messages'

document.querySelector('#license pre')!.textContent = license
mountLanguagePicker(document.querySelector('.language-picker')!)
onLanguageChange(() => {
  document.title = t(msg.credits) + ' · E3A'
})
