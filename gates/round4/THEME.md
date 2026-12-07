# Round 4 workspace theme: "Signal"

## Critique of the round 3 theme
- Page `#f5f5f0` and cards `#fcfcf9` were the same greige: no figure and ground.
- The accent was pure black, so buttons, links, focus and headings all spoke at one volume; the only colour on screen was the amber chip.
- Body copy `#555` on greige read dull; there was no type role for metadata.
- Round 3's hard offset shadows (4–6 px solid ink) were loud next to the rest.

## Direction
Bright, with the restraint of the Terminal reference: white cards on a light neutral page, near-black ink, one signal colour for action, a monospace for small labels. Not dark painted indigo, not burgundy, no green.

## Tokens (src/styles/tokens.css)
| Role | Value | Contrast |
| --- | --- | --- |
| Page | `#f5f5f2` | — |
| Cards | `#ffffff` with a soft lift (`0 1px 2px` + `0 8px 24px -12px`, 5–12 % ink) | — |
| Ink | `#121212` | 18.7:1 on cards, 17.2:1 on page |
| Ink 2 | `#33332f` | 12.7:1 on cards |
| Muted | `#5e5e58` | 6.5:1 on cards, 6.0:1 on page, 5.5:1 on `#ebebe6` |
| Control borders | `#8a8a84` | 3.5:1 on cards (non-text needs 3:1) |
| Signal (primary action, focus, current tab, progress) | `#cc3b1a` | white on it 4.99:1; as text 4.6:1 on page, 5.0:1 on cards |
| Unclear | ink `#5c3d00` on `#fff1c2`, rule `#b37a00` | 8.8:1; rule 3.3:1 (non-text, needs 3:1) |
| Confirmed | ink `#121212` on `#eceef2` | 16.1:1 |
| Missing | ink `#4a4a45` on `#f5f5f2`, dashed `#8a8a84` | 8.2:1 |
| Error | `#b3261e` on `#ffedea` | 5.8:1 |

## Rules
- Coral appears on the one primary action of a screen (and as focus, current tab and progress). Secondary buttons are ink-outlined on white; text links are ink with an underline that turns coral on hover.
- Small labels and metadata (masthead subtitle, section labels, tags, step numbers, keys) use the system monospace, uppercase where they label a section. Nothing new to download.
- Headings that take focus when a step opens show a calm grey ring (3.5:1), not the coral of an action.
