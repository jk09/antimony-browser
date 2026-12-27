/**
 * The languages Antimony's own text exists in, by the start of a locale (`en` for `en-GB`).
 * Translating the UI adds its entry here; the assistant then answers in it too.
 */
export const uiLanguages = new Map([['en', 'English']])

/**
 * The one language the prompt, the help and the assistant use: that of the browser's locale if
 * Antimony is translated into it, else English. So answers never differ from the text around them.
 */
export function languageFor(locale: string): string {
  return uiLanguages.get(locale.toLowerCase().split(/[-_]/)[0]!) ?? 'English'
}
