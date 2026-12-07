/**
 * Copy for the opening intro. Every claim matches what the app does (README, 7 Dec 2026).
 */

/** Drop a clip at public/intro/opening.mp4 and set this to './intro/opening.mp4' to play it before the poster wall's title. */
export const OPENING_VIDEO: string | null = null;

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
