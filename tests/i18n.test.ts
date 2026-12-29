import { describe, expect, it } from 'vitest'
import ko from '../src/i18n/ko.json'
import { detectLocale, I18n, resolveLocale } from '../src/engine/i18n'

describe('i18n (Korean single-language)', () => {
  it('always resolves to ko-KR regardless of browser or saved locale', () => {
    expect(detectLocale(['ko-KR', 'en'])).toBe('ko-KR')
    expect(detectLocale(['en-US'])).toBe('ko-KR')
    expect(detectLocale([])).toBe('ko-KR')
    expect(resolveLocale('ko-KR', ['en-US'])).toBe('ko-KR')
    expect(resolveLocale('', undefined)).toBe('ko-KR')
  })

  it('substitutes placeholders and provides core Ward Zero Korean strings', () => {
    const i18n = new I18n('ko-KR')
    expect(i18n.t('game.title')).toBe('제0병동: 사일런스')
    expect(i18n.t('hud.objective.explore', { cur: 2, total: 3 })).toContain('2/3')
    expect(i18n.t('event.visionPeek', { name: '서지민' })).toContain('서지민')
    expect(Object.keys(ko).length).toBeGreaterThan(60)
  })
})
