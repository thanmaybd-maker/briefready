# Theme prompt (round 5)

Ask Google Stitch first: it draws the screens, so you can see each direction before anything is built. Paste the prompt below, attach two screenshots of the workspace (the empty paste step and a finished review with Confirmed / Unclear / Missing chips), and ask for all three directions. Then paste the same prompt into ChatGPT if you want a second opinion on the tokens. Bring back the direction you like (a screenshot plus its token table) and I will build it.

---

I am redesigning the colour theme of BriefReady, a web app for freelancers and small studios. You paste a client's message; it shows which requirements the client actually confirmed, which words are vague (Unclear), and which decisions are missing, then you copy a clean brief. Live site: https://thanmaybd-maker.github.io/briefready/

Current theme "Signal": page #f5f5f2, white cards with a soft lift, ink #121212, muted #5e5e58, control borders #8a8a84, one signal colour #cc3b1a for the primary action and focus, Unclear as highlighter yellow (ink #5c3d00 on #fff1c2), Confirmed ink on #eceef2, Missing as a dashed grey outline. Fonts: Zilla Slab (display), Libre Franklin (UI and body), Spectral italic (the client's own quoted words), system monospace for small uppercase labels.

What I want:
- Bright and calm, with the restraint of a good terminal or a design tool: lots of white, near-black ink, one colour that means "act here".
- It must look professional to hackathon judges in the first five seconds.
- The three verdict states (Confirmed, Unclear, Missing) must be distinguishable without colour alone (shape, outline or icon as well).

Hard no: any green or teal, orange or coral, pink or magenta, bright cobalt or royal blue, burgundy, dark indigo backgrounds, purple-on-white "AI" gradients, glassmorphism.

Give me three distinct directions. For each one:
1. A name and a one-line idea.
2. A token table: page, card, card border, ink, ink-2, muted, control border, primary action (and its text), focus ring, Unclear (ink, fill, rule), Confirmed (ink, fill), Missing (ink, outline), error (ink, fill).
3. The WCAG contrast ratio for every text pair (4.5:1 minimum for text, 3:1 for borders and focus).
4. The workspace screen drawn in it: the paste step, and a finished review with chips.
5. One sentence on why it suits a tool that turns a messy client message into a brief.
