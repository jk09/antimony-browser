import type { PageProblem } from '../ipc'

export interface ProblemText {
  title: string
  advice: string
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** Chromium's certificate errors (net_error_list.h). */
const isCertificate = (code: number) => code <= -200 && code > -220

/** What went wrong with a page and what to do about it, in plain words. */
export function problemText({ kind, url, code = 0 }: PageProblem): ProblemText {
  const host = hostOf(url)
  if (kind === 'crashed') {
    return { title: 'This page crashed', advice: 'Reload it to go on. Your other pages are fine.' }
  }
  if (kind === 'unresponsive') {
    return { title: 'This page isn’t responding', advice: 'Wait for it, or reload it.' }
  }
  if (code === -201) {
    return {
      title: `The connection to ${host} isn’t safe`,
      advice:
        'The site’s certificate has expired or isn’t valid yet, so the page was not opened. Check that your computer’s date and time are right.',
    }
  }
  if (isCertificate(code)) {
    return {
      title: `The connection to ${host} isn’t safe`,
      advice:
        'The site couldn’t prove that it is the real one, so the page was not opened. Someone may be imitating it, or the site is set up wrongly.',
    }
  }
  switch (code) {
    case -106:
      return {
        title: 'You’re offline',
        advice: 'Check your network cable or Wi-Fi, then try again.',
      }
    case -21:
      return { title: 'The network changed', advice: 'The connection was interrupted. Try again.' }
    case -105:
    case -137:
      return {
        title: `Can’t find ${host}`,
        advice: 'Check the address for typing mistakes. If it is right, check your connection.',
      }
    case -102:
      return {
        title: `${host} refused the connection`,
        advice: 'The site may be down. Try again in a moment.',
      }
    case -7:
    case -118:
      return {
        title: `${host} took too long to answer`,
        advice: 'The site may be busy, or your connection slow. Try again in a moment.',
      }
    case -109:
      return {
        title: `Can’t reach ${host}`,
        advice: 'Check the address and your connection, then try again.',
      }
    case -100:
    case -101:
    case -324:
      return {
        title: `${host} closed the connection`,
        advice: 'It sent no page. Try again in a moment.',
      }
    case -310:
      return {
        title: `${host} keeps redirecting`,
        advice: 'The site sends the browser in circles. That is usually a mistake on the site.',
      }
    case -107:
    case -113:
      return {
        title: `Can’t connect securely to ${host}`,
        advice: 'The site and the browser found no safe way to talk to each other.',
      }
    case -111:
    case -130:
    case -336:
      return {
        title: 'The proxy server doesn’t answer',
        advice: 'Check the proxy in your computer’s network settings.',
      }
    case -312:
      return {
        title: 'This address isn’t allowed',
        advice: 'Its port is reserved for something other than web pages.',
      }
    default:
      return { title: `Can’t open ${host}`, advice: 'Try again in a moment.' }
  }
}
