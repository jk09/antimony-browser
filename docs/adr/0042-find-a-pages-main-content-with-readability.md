# 0042. Find a page's main content with Mozilla's Readability

- Status: Accepted
- Date: 2026-12-30
- Features: viewer
- Spec: borrowed-lens-k6r2wd

## Context
The viewer found a page's main content with rules of our own (ADR 0037), tried on a few sites only. Jozef asked to use Mozilla's Readability, the library behind Firefox's Reader View, instead. Readability handles articles; the viewer is for any page. It also changes the document it reads, and its authors advise cleaning what it returns.

## Options considered
1. **Our own rules** – no package, but each site they cut wrongly needs a new rule.
2. **Readability on a clone of the page, its result cleaned afterwards** – the usual way; it doesn't see what style sheets hide, or shadow roots, and needs a cleaner such as DOMPurify, a second package.
3. **Readability on our cleaned copy** – the copy has only what is visible and only listed elements and attributes, so the result needs no second cleaning.

## Decision
Option 3, with `@mozilla/readability` 0.6.0 (Apache-2.0, no dependencies). `showViewer` copies the visible page into a document nothing loads or runs in, and Readability picks the article from it. Where Readability sees no article (`isProbablyReaderable`) or finds less than 250 characters, the page's main part is shown instead. Drawing it over the page, from an isolated world in a closed shadow root, stays as ADR 0037 decided, for its reasons.

## Consequences
- The package is bundled as text (about 95 kB) and runs only in the viewer's isolated world, never in the main process or the chrome UI. Its licence notice stays in the source.
- Readability drops comments under an article.
- Its last release is from March 2025; updates come through npm like any other package.
