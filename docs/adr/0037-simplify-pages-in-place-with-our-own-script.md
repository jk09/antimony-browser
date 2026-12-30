# 0037. Simplify pages in place with our own script

- Status: Superseded by 0042 (the content is found by Readability; it is still drawn in place)
- Date: 2026-12-30
- Features: viewer, agent
- Spec: quiet-column-v9k4tr

## Context
The viewer shows any page as plain text and pictures in one column. Something has to find the main content, and something has to draw it. Page content is untrusted, pictures may need the page's cookies, and links, find in page, zoom and history should go on working.

## Options considered
1. **Draw it in the chrome UI** – easy to style, but untrusted content gets into the privileged renderer, and its pictures would need a looser content security policy.
2. **Load a generated document in a page view** – isolated, but a second address for the page: history, back and the page's cookies need special cases.
3. **Draw it over the page, from an isolated world, in a closed shadow root** – links, pictures, find in page and zoom work as in the page, which stays as it was underneath. A page can notice the added element.

For finding the content: **Mozilla's Readability** is proven on articles, but it is a shipped package and gives nothing for pages that aren't articles; **our own script** can use what is really visible and falls back to the whole page.

## Decision
Option 3 with our own script (`src/features/viewer/shared/page-scripts.ts`): the smallest element that holds most of the page's running text, without menus, sidebars, comments and hidden parts; for a page with little text, all of its main part. Only listed elements and attributes are copied. The page's body is `inert` meanwhile, so the keyboard and find in page reach only the copy.

## Consequences
- No new package, and nothing of the page reaches the chrome UI.
- Some sites will be cut wrongly; each needs a better rule in the script. If that becomes frequent, use Readability for articles.
- What acts on the page itself has to call `leaveSimplified` first.
