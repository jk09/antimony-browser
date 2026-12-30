# appearance

Lets you describe the theme you need in your own words ("a light theme suitable for astigmatism") and pick one from real screenshots of the browser: the selected model proposes 3–4 themes using built-in usability guidance (WCAG 2.2, astigmatism, light sensitivity, low vision, dyslexia, colour-vision deficiency), Antimony repairs any colour below WCAG 2.2 AA contrast, applies each candidate in turn to capture the window, and applies the one you pick to the browser's own UI. Reached from the welcome page's Theme step, `/settings theme` and File → Appearance….

## Entry points
- UI: `ui/ThemeApplier.tsx` (in `App.tsx` and `StackWindow.tsx`; applies the stored theme as inline custom properties and `color-scheme` on the root element), `ui/ThemePicker.tsx` (description, need chips, generation with a moving progress bar, the seconds so far and Cancel, capture loop over a sample scene with a screenshot-count bar, gallery; the welcome page's Theme step slot in `App.tsx`), `ui/AppearanceView.tsx` (the picker as the Theme page of the System stack; × or Escape closes), `ui/apply.ts`
- IPC: `appearance:get|set|generate|cancel|capture|request-open` (UI → main), `appearance:changed|open` (main → UI) – `ipc.ts`; `get` and `changed` serve every window (a stack's own too); `themeNeeds` (the suggested needs) for the welcome step and `/settings theme`
- Main: `register` in `main.ts` – theme store, File → Appearance…; `main/generate.ts` (system prompt with the usability guidance, request text, answer parsing, one retry)
- Shared: `src/shared/contrast.ts` (WCAG relative luminance and contrast ratio, hue-keeping lightness repair), `shared/theme.ts` (tokens, parsing, the contrast rules, `checkTheme`, `themeProperties`), `shared/sample-theme.ts` (test fixture)

## Invariants
- Contrast follows WCAG 2.2: text tokens and the focus colour (also link text) ≥ 4.5:1 on every background, button text ≥ 4.5:1 on the accent, field borders and cloud colours ≥ 3:1; failing colours are repaired (lightness only) or the theme dropped – `src/shared/contrast.test.ts`, `shared/theme.test.ts`
- The built-in light and dark palettes (`src/app/renderer/styles.css`) pass the same rules unrepaired, with field borders ≥ 3:1 on every ground including code – `src/app/renderer/styles.test.ts`
- The stacks' colours (`--stack-*`, `stackPalette`) keep their hue in every theme and have ≥ 4.5:1 on its backgrounds; a theme never names them – `shared/theme.test.ts › keeps stack colours readable…`, `src/app/renderer/styles.test.ts`
- Model output is data: only `#rrggbb` values for known tokens are accepted, never CSS text; `set` and the stored file are checked again in main – `shared/theme.test.ts › parseTheme`, `main.test.ts › rejects malformed…`, `› ignores a stored theme…`
- Only the description and the token names go to the model – `main/generate.test.ts`, `main.test.ts › generates themes…`
- While the model works the picker shows a progress bar, the elapsed seconds and Cancel; Cancel aborts the model request in main and drops a late answer – `ui/ThemePicker.test.tsx › shows progress while the model works…`, `main.test.ts › Cancel stops…`
- After capturing, the window is back in the stored theme, also when capturing fails – `ui/ThemePicker.test.tsx`, `e2e/prompt.spec.ts › the welcome page picks a theme…`
- The chosen theme persists across restarts; the system default removes every themed property – `ui/ThemePicker.test.tsx › applyTheme…`, `e2e/prompt.spec.ts › the welcome page picks a theme…`

## Dependencies
- Features: stacks (`StackColor` type from `ipc.ts`, `openSystemPage` through its bridge), agent (`complete` from `main.ts`, the selected model through the Claude Code CLI); welcome shows the picker in its Theme step slot and prompt's `/settings theme` calls `requestOpen` and `set` (both through `window.antimony.appearance`)
- App: `createJsonStore` (`src/app/main/json-store.ts`), `ctx.fileMenu` (ADR 0003), the colour tokens in `src/app/renderer/styles.css`
- Electron: `webContents.capturePage` of the chrome UI, `nativeImage.resize` / `toJPEG`
- Stored data: `userData/appearance.json` (`{ theme }`: name, rationale, scheme, colours)

## Security surface
- IPC: every window's chrome UI can read and set the theme (validated hex colours) and open the page; the browser window's can ask for candidates for a description (≤ 300 characters, sent to the selected model) and capture its own window (page views are hidden while the picker shows; the image stays in the chrome UI's memory).
- Web content: – (pages are not restyled)

## Feature flags
| Flag | Default | Owner | Remove by |
|---|---|---|---|
| – | | | |


Spec: fitting-palette-t7q3mw, legible-hairline-v6k2rn, even-focus-n4r7wd, plain-compass-b7k2qd, tidy-annex-v5k8rd, second-lantern-p5t9wd, paired-beacon-w8n3qk · ADRs: 0016, 0029, 0031, 0033, 0036
