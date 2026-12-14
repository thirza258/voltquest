import { UNSAFE_createBrowserHistory as createBrowserHistory, parsePath } from 'react-router-dom'
import { DEFAULT_LOCALE, localizePath, splitLocale } from '../../localeRoutes.js'

/**
 * Browser history that keeps the language prefix out of the app.
 *
 * The router (and every `useLocation()`, `<Link to="/courses">` and `navigate('/x')`) works with
 * unprefixed paths. This history adds the current locale's prefix when it writes the address bar and
 * strips it when it reads it, so `/ja/courses` is `/courses` inside the app and every link stays in
 * Japanese. Changing language rewrites the current address in place (`setLocale`): no navigation, no
 * remount, nothing typed is lost. Moving back or forward to an entry in another language reports
 * that language through `onUrlLocale`.
 */
export function createLocaleHistory({ window: win = window, locale: initialLocale = DEFAULT_LOCALE, onUrlLocale } = {}) {
  const inner = createBrowserHistory({ window: win, v5Compat: true })
  let locale = initialLocale

  const strip = location => {
    const { path } = splitLocale(location.pathname)
    return path === location.pathname ? location : { ...location, pathname: path }
  }
  const localize = to => {
    const target = typeof to === 'string' ? parsePath(to) : to
    if (target.pathname == null) return target
    return { ...target, pathname: localizePath(target.pathname, locale) }
  }

  return {
    get action() { return inner.action },
    get location() { return strip(inner.location) },
    createHref: to => inner.createHref(localize(to)),
    createURL: to => inner.createURL(localize(to)),
    encodeLocation: to => inner.encodeLocation(to),
    push: (to, state) => inner.push(localize(to), state),
    replace: (to, state) => inner.replace(localize(to), state),
    go: delta => inner.go(delta),
    listen: listener => inner.listen(update => {
      const urlLocale = splitLocale(update.location.pathname).locale
      if (urlLocale !== locale) {
        locale = urlLocale
        onUrlLocale?.(urlLocale)
      }
      listener({ ...update, location: strip(update.location) })
    }),
    get locale() { return locale },
    /** Shows the current page under `next`'s prefix without navigating. */
    setLocale(next) {
      if (next === locale) return
      locale = next
      const current = strip(inner.location)
      win.history.replaceState(win.history.state, '', inner.createHref(localize(current)))
    },
  }
}

/**
 * Start-up locale: a language prefix in the address wins; on an unprefixed address a stored
 * non-English choice moves the address to that language (client side only — crawlers have no stored
 * choice, so they always get the English page at the English URL).
 */
export function startLocale(pathname, saved) {
  const { locale } = splitLocale(pathname)
  if (locale !== DEFAULT_LOCALE) return { locale, redirect: false }
  return { locale: saved, redirect: saved !== DEFAULT_LOCALE }
}
