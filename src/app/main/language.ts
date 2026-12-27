import { app } from 'electron'
import { languageFor } from '../../shared/language'

/** The name of the browser's language (its locale setting), for texts the model writes. */
export const browserLanguage = () => languageFor(app.getLocale())
