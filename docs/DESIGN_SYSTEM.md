# BriefReady design system

The system lives in `src/styles/tokens.css` (values), `src/styles/base.css` (reset, focus and reduced motion) and `src/styles/app.css` (components). This page was generated from `tokens.css` on 6 December 2026 and audited by hand. Regenerate the tables whenever a token changes.

## Principles

- **The client's words are the evidence.** Source text is set in Spectral and never restyled. Evidence is shown by underlines and quiet tints, not by rewriting the words.
- **Status never relies on colour alone.** Confirmed is a solid underline, Unclear a dashed one and Conflict a double one, each with a matching chip icon. Forced-colours mode keeps those underline styles and swaps background tints for outlines.
- **One moving focal point per action.** Every animation uses a named duration token. With reduced motion, base.css shortens every animation to 0.01 ms.
- **Targets are at least 44 × 44 px**, except inline quotes in running text (the WCAG 2.5.8 inline exception).

## Audit (6 Dec 2026)

**Tokens:** 97 defined, and every `var(--…)` reference in base.css and app.css resolves.

| Category | Hard-coded values found | Status |
| --- | --- | --- |
| Colour | 0 hex literals in app.css | Clean |
| Motion | 10 duration literals (140, 150, 180, 220, 320 ms) | Fixed: promoted to `--dur-panel`, `--dur-swap`, `--dur-settle`, `--dur-sweep` and the existing `--dur-short`. The values are unchanged |
| Size | 79 px literals | Intentional: mostly 1 to 3 px hairlines and underline thickness, plus 44 px target minimums enforced by tests. Kept as literals because they are physical minimums, not a scale |
| Spacing | Layout spacing uses `--space-*` | Clean |

**Defined but unused:**
- spacing: `--space-xl`, `--space-2xl`, `--space-4xl`, `--section-gap*`;
- type: `--text-2xl`, `--text-3xl`, `--text-display-s`, `--text-lead`, `--text-quote`;
- motion: `--ease-in`, `--dur-short` (used since this pass), `--dur-long`;
- the `--z-*` scale except `--z-tooltip` (used in `src/styles/app.css:12`), plus `--shadow-card` and `--color-success`.

They are kept as reserved steps of the scale. Remove them if they are still unused after Round 2.

**Contrast** (computed from the tokens):
- ink on paper 13.54 : 1;
- muted on paper 5.92 : 1;
- accent and focus 6.45 : 1;
- each status ink on its tint 11.4 : 1 or more;
- error 5.98 : 1;
- the non-text rule `--color-rule-2` 3.49 : 1, which meets the 3 : 1 minimum.

## Components

| Component | Where | Variants and states | Accessibility |
| --- | --- | --- | --- |
| Button `.btn` | everywhere | primary (ink fill), quiet, link; hover, active, focus-visible, disabled | 44 × 44 minimum; visible focus ring `--color-focus` |
| Copy button with swap label `.btn-swap` | ExportBar | idle → "✓ Copied" for `--dur-swap`, only after the clipboard write succeeds; the button width stays fixed | The done label is `aria-hidden`; a live region announces the copy |
| Inline source quote `.quote-btn` + `.quote-mark--{confirmed,unclear,missing,conflict}` | ProofLedger | resting underline; `--active` spotlight with an inset ring; one `--dur-sweep` ink sweep | `role="button"`, `tabindex=0`, Enter and Space, `aria-pressed`, an accessible label naming the finding |
| Quote pill `.quote-pill-btn` | Findings | default, focus; opens the trace | Real `<button>`; focus returns to it from "Back to finding" |
| Finding filter `.filter-btn` | Findings | selected (ink fill); `data-empty` (dashed, muted) | `aria-pressed`; focus stays on the filter; an empty filter shows a route back to All |
| Result tabs `.results-tab` | Draft sheet | selected underline; phones show short labels | ARIA tablist, arrow keys; the full label stays the accessible name |
| Status chip | Findings, brief | Confirmed, Unclear, Missing | Icon plus word, never colour alone |
| Editable field | BriefPanel | resting, focus, "Edited by you" plus Reset | A label on every field; Reset sits next to the edited field |
| Opening example `.opening-example` | Opening | the underline under "quickly" draws once over `--dur-short` | A decorative pseudo-element, so screen readers hear clean text |
| AI status bar `#ai-status-bar` | after opt-in | loading (file-labelled percentage), ready, error with Retry and Turn off | Only stage text is in the live region, not each percentage |

## Do and don't

| ✅ Do | ❌ Don't |
| --- | --- |
| Add a token before you repeat a value | Write a hex or duration literal in app.css |
| Mark evidence with underlines and tints | Change the words or font of the client's text |
| Keep one moving element per action | Animate rows in sequence or loop anything |
| Use a real `<button>` for any control outside running text | Use a `<button>` inside running text; it lays out as a block and breaks the line |

## Tokens

### Spacing

| Token | Value | Note |
| --- | --- | --- |
| `--space-3xs` | `2px` |  |
| `--space-2xs` | `4px` |  |
| `--space-xs` | `8px` |  |
| `--space-sm` | `12px` |  |
| `--space-md` | `16px` |  |
| `--space-lg` | `24px` |  |
| `--space-xl` | `36px` |  |
| `--space-2xl` | `56px` |  |
| `--space-3xl` | `76px` |  |
| `--space-4xl` | `120px` |  |

### Type size

| Token | Value | Note |
| --- | --- | --- |
| `--text-xs` | `0.75rem` |  |
| `--text-sm` | `0.875rem` |  |
| `--text-md` | `1rem` |  |
| `--text-lg` | `1.2rem` |  |
| `--text-xl` | `1.44rem` |  |
| `--text-2xl` | `1.728rem` |  |
| `--text-3xl` | `2.074rem` |  |
| `--text-display-s` | `1.44rem` |  |
| `--text-display` | `1.75rem` |  |
| `--text-section` | `1.25rem` |  |
| `--text-title` | `1rem` |  |
| `--text-lead` | `1rem` |  |
| `--text-display-lg` | `2.75rem` |  |
| `--text-display-lg-mobile` | `2rem` |  |
| `--text-quote` | `1rem` |  |
| `--text-label` | `0.75rem` |  |

### Line height

| Token | Value | Note |
| --- | --- | --- |
| `--leading-display-lg` | `1.136` |  |
| `--leading-display-lg-mobile` | `1.1875` |  |
| `--leading-quote` | `1.625` |  |

### Letter spacing

| Token | Value | Note |
| --- | --- | --- |
| `--tracking-label` | `0.019em` |  |
| `--tracking-display` | `-0.02em` |  |

### Easing

| Token | Value | Note |
| --- | --- | --- |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` |  |
| `--ease-in` | `cubic-bezier(0.7, 0, 0.84, 0)` |  |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` |  |

### Duration

| Token | Value | Note |
| --- | --- | --- |
| `--dur-micro` | `120ms` |  |
| `--dur-short` | `220ms` |  |
| `--dur-long` | `420ms` |  |
| `--dur-panel` | `140ms` | tab panel and chip entrance |
| `--dur-swap` | `150ms` | in-button copy confirmation |
| `--dur-settle` | `180ms` | field open, count roll, shake |
| `--dur-sweep` | `320ms` | source-trace ink sweep |

### Colour

| Token | Value | Note |
| --- | --- | --- |
| `--color-paper` | `#f5f5f0` |  |
| `--color-sheet` | `#fcfcf9` |  |
| `--color-paper-2` | `#ecece4` |  |
| `--color-paper-3` | `#e4e8e3` |  |
| `--color-ink` | `#182b2a` |  |
| `--color-ink-2` | `#2b403f` |  |
| `--color-muted` | `#4e6261` |  |
| `--color-rule` | `#d6d6ce` |  |
| `--color-rule-2` | `#7a8581` |  |
| `--color-accent` | `#126454` |  |
| `--color-accent-strong` | `#0d4e42` |  |
| `--color-accent-ink` | `#fafaf6` |  |
| `--color-focus` | `#126454` |  |
| `--color-error` | `#b3261e` |  |
| `--color-error-tint` | `#ffedea` |  |
| `--color-success` | `#126454` |  |
| `--color-confirmed-ink` | `#00382d` |  |
| `--color-confirmed-bg` | `#e6f2ee` |  |
| `--color-confirmed-rule` | `#126454` |  |
| `--color-unclear-ink` | `#4a2800` |  |
| `--color-unclear-bg` | `#ffeee0` |  |
| `--color-unclear-rule` | `#81511a` |  |
| `--color-missing-ink` | `#3d4f4d` |  |
| `--color-missing-bg` | `#f0f2ef` |  |
| `--color-missing-rule` | `#8d9c98` |  |
| `--color-pencil-tint` | `#e4f1ec` |  |
| `--color-spotlight-bg` | `#efe3be` |  |
| `--color-ink-sweep` | `oklch(97% 0.02 100 / 0.9)` |  |

### Font family

| Token | Value | Note |
| --- | --- | --- |
| `--font-display` | `"Zilla Slab", ui-serif, Georgia, serif` |  |
| `--font-body` | `"Libre Franklin", ui-sans-serif, system-ui, sans-serif` |  |
| `--font-outlier` | `"Spectral", ui-serif, Georgia, serif` |  |

### Radius

| Token | Value | Note |
| --- | --- | --- |
| `--radius-card` | `6px` |  |
| `--radius-btn` | `6px` |  |
| `--radius-input` | `4px` |  |
| `--radius-pill` | `4px` |  |

### Rule width

| Token | Value | Note |
| --- | --- | --- |
| `--rule-hair` | `1px` |  |

### Shadow

| Token | Value | Note |
| --- | --- | --- |
| `--shadow-card` | `none` |  |

### Display

| Token | Value | Note |
| --- | --- | --- |
| `--display-weight` | `700` |  |

### Container

| Token | Value | Note |
| --- | --- | --- |
| `--container` | `1272px` |  |

### Gutter

| Token | Value | Note |
| --- | --- | --- |
| `--gutter` | `32px` |  |
| `--gutter` | `24px` |  |
| `--gutter` | `16px` |  |

### Gap

| Token | Value | Note |
| --- | --- | --- |
| `--gap-columns` | `36px` |  |
| `--gap-columns` | `24px` |  |
| `--gap-columns` | `16px` |  |

### Section gap

| Token | Value | Note |
| --- | --- | --- |
| `--section-gap-s` | `120px` |  |
| `--section-gap` | `144px` |  |
| `--section-gap-l` | `176px` |  |

### Layer (z-index)

| Token | Value | Note |
| --- | --- | --- |
| `--z-base` | `1` |  |
| `--z-raised` | `10` |  |
| `--z-dropdown` | `100` |  |
| `--z-sticky` | `200` |  |
| `--z-sticky-nav` | `300` |  |
| `--z-modal` | `400` |  |
| `--z-toast` | `500` |  |
| `--z-tooltip` | `600` |  |
