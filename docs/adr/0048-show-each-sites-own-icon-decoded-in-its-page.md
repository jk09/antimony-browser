# 0048. Show each site's own icon, decoded in its page

- Status: Proposed
- Date: 2026-12-31
- Features: stacks, navigation
- Spec: rooted-emblem-c5v8qn

## Context
A tab's icon came from a fixed set, so it said nothing about what is in the tab. The owner wants it to come from the tab's root page. Sites name their icons in the page's head, in formats (ICO, SVG, WebP, PNG) that Electron's `nativeImage` can't all read. An icon is a file from a stranger, and image decoders have had holes, so where it is decoded matters: the main process has no sandbox, and the chrome UI has our IPC.

## Options considered
1. **Load the icon's address in the chrome UI** – least code, but needs `img-src https:` there, decodes strangers' files next to our IPC, and asks the site again at each start.
2. **Decode in main** – no ICO or SVG on every platform without a new package, and no sandbox.
3. **Fetch in main, decode in the page's own process** – main fetches the file without cookies, a script in an isolated world draws it at 32 × 32, and main makes a PNG from the raw pixels it returns.
4. **Have a model choose or draw an icon from the page's text** – sends pages to a model without being asked, and is slower and less familiar than the site's own.

## Decision
Option 3. Without a usable icon the tab shows the first letter of its site.

## Consequences
- The chrome UI only gets PNGs that main made; its content security policy stays.
- One more request per loaded page, to the address the page names or to `/favicon.ico`, as in other browsers.
- The icons are stored in `stacks.json` and the stack history, a few KB each, and shown without the network.
- A tab not opened since the update shows its letter until a page of its site is loaded.
- An SVG icon on a site whose policy forbids both `data:` images and the icon itself isn't shown.
