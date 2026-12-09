/** A CLDR plural category, in the order plural forms are written in a message. */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

export interface Locale {
  /** BCP 47 tag, also the name of the JSON file. */
  code: string
  english: string
  /** The language's own name for itself. */
  native: string
  /**
   * The categories the language uses for whole numbers, one plural form each. Fixed here rather
   * than read from Intl, so a browser with older CLDR data cannot shift the forms.
   */
  plurals: readonly PluralCategory[]
  rtl?: true
}

const oneOther = ['one', 'other'] as const
const oneFewOther = ['one', 'few', 'other'] as const
const oneFewMany = ['one', 'few', 'many'] as const
const otherOnly = ['other'] as const

// Adding a language: add a JSON file next to en.json and one entry here.
export const locales: readonly Locale[] = [
  {
    code: 'ar',
    english: 'Arabic',
    native: 'العربية',
    plurals: ['zero', 'one', 'two', 'few', 'many', 'other'],
    rtl: true,
  },
  { code: 'bg', english: 'Bulgarian', native: 'български', plurals: oneOther },
  { code: 'ca', english: 'Catalan', native: 'català', plurals: oneOther },
  { code: 'zh-Hans', english: 'Chinese (Simplified)', native: '简体中文', plurals: otherOnly },
  { code: 'zh-Hant', english: 'Chinese (Traditional)', native: '繁體中文', plurals: otherOnly },
  { code: 'hr', english: 'Croatian', native: 'hrvatski', plurals: oneFewOther },
  { code: 'cs', english: 'Czech', native: 'čeština', plurals: oneFewOther },
  { code: 'da', english: 'Danish', native: 'dansk', plurals: oneOther },
  { code: 'nl', english: 'Dutch', native: 'Nederlands', plurals: oneOther },
  { code: 'en', english: 'English', native: 'English', plurals: oneOther },
  { code: 'et', english: 'Estonian', native: 'eesti', plurals: oneOther },
  { code: 'fi', english: 'Finnish', native: 'suomi', plurals: oneOther },
  { code: 'fr', english: 'French', native: 'français', plurals: oneOther },
  { code: 'de', english: 'German', native: 'Deutsch', plurals: oneOther },
  { code: 'el', english: 'Greek', native: 'Ελληνικά', plurals: oneOther },
  { code: 'he', english: 'Hebrew', native: 'עברית', plurals: ['one', 'two', 'other'], rtl: true },
  { code: 'hi', english: 'Hindi', native: 'हिन्दी', plurals: oneOther },
  { code: 'hu', english: 'Hungarian', native: 'magyar', plurals: oneOther },
  { code: 'id', english: 'Indonesian', native: 'Bahasa Indonesia', plurals: otherOnly },
  { code: 'it', english: 'Italian', native: 'italiano', plurals: oneOther },
  { code: 'ja', english: 'Japanese', native: '日本語', plurals: otherOnly },
  { code: 'ko', english: 'Korean', native: '한국어', plurals: otherOnly },
  { code: 'lv', english: 'Latvian', native: 'latviešu', plurals: ['zero', 'one', 'other'] },
  { code: 'lt', english: 'Lithuanian', native: 'lietuvių', plurals: oneFewOther },
  { code: 'nb', english: 'Norwegian Bokmål', native: 'norsk bokmål', plurals: oneOther },
  { code: 'fa', english: 'Persian', native: 'فارسی', plurals: oneOther, rtl: true },
  { code: 'pl', english: 'Polish', native: 'polski', plurals: oneFewMany },
  {
    code: 'pt-BR',
    english: 'Portuguese (Brazil)',
    native: 'português (Brasil)',
    plurals: oneOther,
  },
  {
    code: 'pt-PT',
    english: 'Portuguese (Portugal)',
    native: 'português (Portugal)',
    plurals: oneOther,
  },
  { code: 'ro', english: 'Romanian', native: 'română', plurals: oneFewOther },
  { code: 'ru', english: 'Russian', native: 'русский', plurals: oneFewMany },
  { code: 'sr', english: 'Serbian', native: 'српски', plurals: oneFewOther },
  { code: 'sk', english: 'Slovak', native: 'slovenčina', plurals: oneFewOther },
  {
    code: 'sl',
    english: 'Slovenian',
    native: 'slovenščina',
    plurals: ['one', 'two', 'few', 'other'],
  },
  { code: 'es', english: 'Spanish', native: 'español', plurals: oneOther },
  { code: 'sv', english: 'Swedish', native: 'svenska', plurals: oneOther },
  { code: 'th', english: 'Thai', native: 'ไทย', plurals: otherOnly },
  { code: 'tr', english: 'Turkish', native: 'Türkçe', plurals: oneOther },
  { code: 'uk', english: 'Ukrainian', native: 'українська', plurals: oneFewMany },
  { code: 'vi', english: 'Vietnamese', native: 'Tiếng Việt', plurals: otherOnly },
]

/** The label in the language picker: the English name, then the native one when it differs. */
export function localeLabel(locale: Locale): string {
  return locale.native === locale.english ? locale.english : `${locale.english} - ${locale.native}`
}
