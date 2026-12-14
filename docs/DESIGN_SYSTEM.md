# BriefReady design system (Round 4 "Signal" theme)

The system lives in `src/styles/tokens.css` (values), `src/styles/base.css` (reset, focus and reduced motion), `src/styles/app.css` (components), and `src/intro/intro.css` (opening intro and 3D tour overlay). Token definitions below reflect the live stylesheet (`98` CSS custom properties in `src/styles/tokens.css`).

## Principles

- **High figure-ground separation:** Warm-stone paper ground (`#f5f5f2`), crisp white cards (`#ffffff`) with a subtle two-stage shadow (`--shadow-card`), near-black ink (`#121212`), and a single high-signal coral action/focus colour (`#cc3b1a`).
- **The client's words are the evidence:** Source text is set in `Spectral` (`--font-outlier`) and never rewritten. Evidence is shown by underlines and quiet tints, not by modifying source text.
- **Status never relies on colour alone:** Confirmed uses a solid ink underline (`#121212` on `#eceef2`), Unclear a dashed amber underline (`#b37a00`, text `#5c3d00` on `#fff1c2`), Missing a dashed grey rule (`#767670`, text `#4a4a45` on `#f5f5f2`), and Conflict a double underline, each paired with text labels and icons.
- **One moving focal point per action:** Every transition uses a named duration token (`--dur-micro` through `--dur-long`, plus motion beats `--dur-panel`, `--dur-swap`, `--dur-settle`, `--dur-sweep`). Reduced-motion settings flatten animations and keep navigation clear.
- **Targets are at least 44 × 44 px**, except inline quotes in running text (WCAG 2.5.8 inline exception).

## Audit Summary

- **Custom properties:** `98` tokens defined in `src/styles/tokens.css`.
- **Static safety gate (`npm run check:static`):** `117` source files checked, `0` violations across stylesheets and runtime scripts.
- **Contrast hardening:** Control borders use `--color-rule-2` (`#8a8a84`, meeting `>= 3:1` non-text contrast on white), Missing borders use `--color-missing-rule` (`#767670`), Signal coral (`#cc3b1a`) provides `4.99:1` with white label ink and `4.57:1` / `5:1` as text, and `src/intro/intro.css` uses `--t-accent: #755b0d` (`>= 4.5:1` on stone/white surfaces).

## Components

| Component | Where | Variants and states | Accessibility |
| --- | --- | --- | --- |
| Button `.btn` | everywhere | primary (`--color-accent` coral fill), secondary, quiet, link; hover, active, focus-visible, disabled | `44 × 44` minimum target; visible `--color-focus` outline |
| Copy button `.btn-swap` | ExportBar | idle → "✓ Copied" for `--dur-swap` only after clipboard write succeeds | Live region announces copy result cleanly |
| Inline source quote `.quote-btn` | ProofLedger | Confirmed, Unclear, Missing, Conflict underlines; `--active` spotlight and `--dur-sweep` ink sweep | `<button>`, `Enter`/Space, `aria-pressed`, accessible label naming the finding |
| Quote pill `.quote-pill-btn` | Findings / BriefPage | default, focus; opens exact trace in ProofLedger | Real `<button>`; focus returns via "Back to finding" |
| Finding filter `.filter-btn` | Findings | selected fill, `data-empty` dashed muted | `aria-pressed`; empty-filter route back to All |
| Result tabs `.results-tab` | Draft sheet | selected underline; readable mobile tab labels | ARIA tablist with arrow-key navigation |
| Status chip | Findings, Brief | Confirmed, Unclear, Missing | Text label plus icon, never colour alone |
| Editable field | BriefPanel / BriefPage | resting, focus, edited badge plus Undo/Reset | Explicit label per field |
| AI status bar `.ai-status-bar` | App header | auto-loads while typing: warming models, ready, Device check trigger, error retry countdown | Live-region stage summary plus focus restoration on `details` toggle |

## Tokens (`src/styles/tokens.css`)

### Palette

| Token | Value | Role |
| --- | --- | --- |
| `--color-paper` | `#f5f5f2` | Page ground |
| `--color-sheet` | `#ffffff` | Card surface |
| `--color-paper-2` / `--color-paper-3` | `#ebebe6` / `#e2e2dc` | Recessed wells |
| `--color-ink` / `--color-ink-2` | `#121212` / `#33332f` | Primary and secondary text |
| `--color-muted` | `#5e5e58` | Captions and metadata |
| `--color-rule` / `--color-rule-2` | `#e3e3dd` / `#8a8a84` | Hairline dividers and `>= 3:1` control borders |
| `--color-accent` / `--color-accent-strong` | `#cc3b1a` / `#a92f13` | Signal coral action and hover state |
| `--color-accent-ink` | `#ffffff` | Ink on coral primary button |
| `--color-focus` | `#cc3b1a` | Visible keyboard focus ring |
| `--color-error` / `--color-error-tint` | `#b3261e` / `#ffedea` | Validation and error alert surface |
| `--color-success` | `#121212` | Confirmed completion ink |
| `--color-confirmed-ink` / `--color-confirmed-bg` / `--color-confirmed-rule` | `#121212` / `#eceef2` / `#121212` | Confirmed state |
| `--color-unclear-ink` / `--color-unclear-bg` / `--color-unclear-rule` | `#5c3d00` / `#fff1c2` / `#b37a00` | Unclear state |
| `--color-missing-ink` / `--color-missing-bg` / `--color-missing-rule` | `#4a4a45` / `#f5f5f2` / `#767670` | Missing state |
| `--color-pencil-tint` / `--color-spotlight-bg` / `--color-ink-sweep` | `#f0f0ec` / `#fff1c2` / `oklch(97% 0.05 95 / 0.9)` | Trace highlights and sweep |

### Typography & Motion

| Token | Value | Role |
| --- | --- | --- |
| `--font-display` | `"Zilla Slab", ui-serif, Georgia, serif` | Headings (`--display-weight: 700`, `--tracking-display: -0.02em`) |
| `--font-body` | `"Libre Franklin", ui-sans-serif, system-ui, sans-serif` | Controls and body copy |
| `--font-outlier` | `"Spectral", ui-serif, Georgia, serif` | Client quotes and proof text |
| `--font-mono` | `ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace` | Small uppercase labels and badges |
| `--dur-micro` / `--dur-short` / `--dur-long` | `120ms` / `220ms` / `420ms` | Base durations |
| `--dur-panel` / `--dur-swap` / `--dur-settle` / `--dur-sweep` | `140ms` / `150ms` / `180ms` / `320ms` | Interaction beats |
| `--ease-out` / `--ease-in` / `--ease-in-out` | `cubic-bezier(0.16, 1, 0.3, 1)` / `(0.7, 0, 0.84, 0)` / `(0.65, 0, 0.35, 1)` | Motion curves |
| Spacing scale | `--space-3xs` (`2px`) through `--space-4xl` (`120px`), `--container: 1272px` | Responsive breakpoints at `60rem` and `47.5rem` |
