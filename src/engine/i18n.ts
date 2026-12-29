import ko from '../i18n/ko.json'
import type { Locale } from './save'

export type Dictionary = Record<string, string>
const DICTIONARIES: Record<Locale, Dictionary> = { 'ko-KR': ko }

/** Single-language Korean game: always resolves to ko-KR. */
export function detectLocale(_languages?: readonly string[]): Locale {
  return 'ko-KR'
}

export function resolveLocale(_saved?: Locale | '', _languages?: readonly string[]): Locale {
  return 'ko-KR'
}

export class I18n {
  locale: Locale = 'ko-KR'
  private listeners = new Set<(locale: Locale) => void>()

  constructor(locale: Locale = 'ko-KR') {
    this.locale = locale
    if (typeof document !== 'undefined') document.documentElement.lang = locale
  }

  /** Look up `key`, replacing `{name}` placeholders. */
  t(key: string, vars: Record<string, string | number> = {}): string {
    const text = DICTIONARIES[this.locale][key] ?? key
    return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`))
  }

  set(locale: Locale): void {
    if (locale === this.locale) return
    this.locale = locale
    if (typeof document !== 'undefined') document.documentElement.lang = locale
    for (const fn of this.listeners) fn(locale)
  }

  onChange(fn: (locale: Locale) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
}

export const DICTIONARY_KEYS = { ko: Object.keys(ko) }
