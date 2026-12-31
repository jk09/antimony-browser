import { session, WebContentsView, type Session } from 'electron'
import { denyAllPermissions, secureWebPreferences } from '../../../app/main/security'
import { endsOnPurpose } from '../../navigation/main'
import { contentPolicy } from '../shared/document'

/** The only address there is in a sealed page's session. */
export const SCRIPT_SCHEME = 'antimony-script'
const ADDRESS = `${SCRIPT_SCHEME}://run/`

let count = 0

/**
 * A session no other page shares: empty, in memory, and with no way out. Each lock would do for
 * most requests; together they leave none we know of (e2e/scripts.spec.ts tries them all).
 */
function sealedSession(html: string): Session {
  const sealed = session.fromPartition(`script-${++count}`)
  denyAllPermissions(sealed)
  sealed.setDevicePermissionHandler(() => false)
  // Would load dictionaries.
  sealed.setSpellCheckerEnabled(false)
  sealed.protocol.handle(
    SCRIPT_SCHEME,
    ({ url }) =>
      new Response(url === ADDRESS ? html : null, {
        status: url === ADDRESS ? 200 : 404,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': contentPolicy,
          'referrer-policy': 'no-referrer',
          'x-dns-prefetch-control': 'off',
        },
      }),
  )
  sealed.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: url !== ADDRESS && !/^(data|blob):/i.test(url) }),
  )
  sealed.on('will-download', (event) => event.preventDefault())
  return sealed
}

/**
 * The page a script the model wrote runs in: a process and session of its own, no preload, no IPC,
 * no Node, no network (ADR 0051). `onLink` gets the addresses of links and pop-ups, none of which
 * the page itself opens. Resolves once the document has started.
 */
export async function sealedPage(
  html: string,
  onLink: (url: string) => void,
): Promise<{ view: WebContentsView; load: () => Promise<void> }> {
  const sealed = sealedSession(html)
  // Whatever gets past the locks above is sent to a proxy that isn't there, local addresses too.
  await sealed.setProxy({
    proxyRules: 'http://127.0.0.1:9',
    proxyBypassRules: '<-loopback>',
  })
  const view = new WebContentsView({
    webPreferences: {
      ...secureWebPreferences,
      session: sealed,
      disableDialogs: true,
      spellcheck: false,
      // <link rel="dns-prefetch"> looks a name up however the page is locked; only this stops it.
      additionalArguments: ['--blink-settings=dnsPrefetchingEnabled=false'],
    },
  })
  const contents = view.webContents
  endsOnPurpose(contents)
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  contents.setWindowOpenHandler(({ url }) => {
    onLink(url)
    return { action: 'deny' }
  })
  contents.on('will-frame-navigate', (event) => {
    event.preventDefault()
    if (event.isMainFrame) onLink(event.url)
  })
  contents.on('will-redirect', (event) => event.preventDefault())
  return {
    view,
    load: () => contents.loadURL(ADDRESS),
  }
}
