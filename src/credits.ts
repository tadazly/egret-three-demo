import { mountLanguagePicker, onLanguageChange, t } from './lib/language'
import { msg } from './lib/messages'

mountLanguagePicker(document.querySelector('.language-picker')!)
onLanguageChange(() => {
  document.title = t(msg.credits) + ' · E3A'
})
