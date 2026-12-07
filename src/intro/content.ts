/**
 * Copy for the opening intro. Every claim matches what the app does (README, 7 Dec 2026).
 * The wall snippets are invented example requests in the style of the app's own samples.
 */

/** Drop a clip at public/intro/opening.mp4 and set this to './intro/opening.mp4' to replace the card wall. */
export const OPENING_VIDEO: string | null = null;

export type MarkKind = 'c' | 'u';
export type Seg = string | { t: string; k: MarkKind };

export interface WallSnippet {
  segs: Seg[];
  tag: string;
  tagKind: 'confirmed' | 'unclear' | 'missing';
}

export const WALL_SNIPPETS: WallSnippet[] = [
  { segs: ['Build a ', { t: 'modern', k: 'u' }, ' ', { t: 'website', k: 'c' }, ' ', { t: 'quickly', k: 'u' }], tag: '1 of 12 settled', tagKind: 'unclear' },
  { segs: ['we run a small bakery and want a ', { t: 'website', k: 'c' }], tag: 'Confirmed', tagKind: 'confirmed' },
  { segs: ['probably ', { t: '4-5 pages', k: 'u' }, ', maybe a blog later'], tag: 'Unclear', tagKind: 'unclear' },
  { segs: [{ t: 'online ordering with payments', k: 'c' }, ' but ', { t: 'no login', k: 'c' }], tag: 'Confirmed · 2', tagKind: 'confirmed' },
  { segs: ['something ', { t: 'clean and modern', k: 'u' }, ' pls'], tag: 'Unclear', tagKind: 'unclear' },
  { segs: ['budget ', { t: 'around ₹25,000', k: 'u' }, '. need it ', { t: 'ASAP', k: 'u' }], tag: 'Unclear · 2', tagKind: 'unclear' },
  { segs: ['5 pages: ', { t: 'Home, Projects, About, Team and Contact', k: 'c' }], tag: 'Confirmed', tagKind: 'confirmed' },
  { segs: [{ t: 'WordPress or Webflow', k: 'u' }, ' is fine, whichever you recommend'], tag: 'Unclear', tagKind: 'unclear' },
  { segs: ['launch by ', { t: '10 Dec', k: 'c' }, '. Actually ', { t: 'end of January', k: 'u' }], tag: 'Conflict', tagKind: 'unclear' },
  { segs: ['our marketing person will provide all the text'], tag: 'Missing: photos', tagKind: 'missing' },
  { segs: ['a booking app for our ', { t: 'salon', k: 'c' }], tag: 'Missing: platform', tagKind: 'missing' },
  { segs: ['need a ', { t: 'logo', k: 'c' }, ' that feels ', { t: 'premium', k: 'u' }], tag: 'Unclear', tagKind: 'unclear' },
];

export interface Room {
  id: string;
  name: string;
  title: string;
  body: string;
  action: string;
}

export const ROOMS: Room[] = [
  {
    id: 'request',
    name: 'The request',
    title: 'It starts with the client’s own words.',
    body: 'Paste a chat, an email or a single line. The rules read it right here in your browser.',
    action: 'Read it word by word',
  },
  {
    id: 'rules',
    name: 'The rules',
    title: 'Every word gets a verdict.',
    body: 'Each Confirmed line points back to the client’s exact words. Vague words are Unclear; decisions nobody mentioned are Missing.',
    action: 'Take a second look',
  },
  {
    id: 'second-look',
    name: 'The second look',
    title: 'A second look, on your device.',
    body: 'Small models load while you type and add anything the rules missed under Also spotted. Gemini suggests answers. Nothing is saved until you choose it.',
    action: 'Write the brief',
  },
  {
    id: 'brief',
    name: 'Your brief',
    title: 'One page you can send.',
    body: 'Copy the brief, copy it as an AI prompt, and send the client up to seven questions, most important first.',
    action: 'Open BriefReady',
  },
];
