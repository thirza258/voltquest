// Vitest setup: locale dictionaries load on demand in the app (src/i18n/index.jsx). Tests switch to
// Indonesian with the language menu and expect the change at once, as it is in the app once a
// dictionary is cached, so Indonesian is loaded before every test file. Other locales load on demand.
import { loadLocale } from '../i18n/index.jsx'

await loadLocale('id')
