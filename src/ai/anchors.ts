/**
 * Domain-general semantic anchors for Stage 1 (MiniLM) routing,
 * calibrated NLI hypotheses for Stage 2 (DeBERTa-v3-xsmall), and
 * targeted Stage 3 (RoBERTa SQuAD 2.0) questions for Missing decisions.
 *
 * Covers web, mobile, print, video, spreadsheet, training deck, podcast,
 * data-cleaning and game briefs rather than websites alone.
 */
import type { DecisionKey } from '../engine/types';

export interface DecisionAnchor {
  decision: DecisionKey;
  label: string;
  phrases: string[];
}

export const DECISION_ANCHORS: DecisionAnchor[] = [
  {
    decision: 'deliverable',
    label: 'main deliverable or output',
    phrases: [
      'We need a website, mobile app, printed brochure, explainer video, spreadsheet, presentation deck, or game level',
      'Please build or design a finished deliverable, report, menu card, podcast edit, or data file',
      'Create a new digital product, document, or media file for our business',
    ],
  },
  {
    decision: 'budget',
    label: 'budget or price cap',
    phrases: [
      'Our budget is 50,000 rupees or pocket limit is forty grand',
      'Maximum spend, cost limit, price cap, or fee range we can afford',
      'Not sure if the budget allows paying for extra features',
    ],
  },
  {
    decision: 'deadline',
    label: 'launch date or delivery deadline',
    phrases: [
      'Launch by 15 April or deliver before the event date',
      'Needs to go live asap, next week, or by the final deadline',
      'Target go-live date and completion schedule',
    ],
  },
  {
    decision: 'features',
    label: 'core capability or user action',
    phrases: [
      'Users can book appointments, place orders, search items, send reminders, or add to cart',
      'Include sections, tabs, calculations, tracking, filtering, contact form, or enquiry button',
      'Must cut duration, remove noise, clean data rows, format phone numbers, or enforce size limits',
    ],
  },
  {
    decision: 'pages',
    label: 'pages, screens, slides, or tabs',
    phrases: [
      'Home, About, Services, Contact pages or 8 pages double-sided layout',
      'A4 or A5 page count, slide count, or maximum 5 sections on the page',
    ],
  },
  {
    decision: 'integrations',
    label: 'third-party connection or payment service',
    phrases: [
      'Connect with Stripe, Razorpay, WhatsApp button, Google Maps, email notifications, or CRM API',
      'Third-party payment gateway, login portal, or external tool integration',
    ],
  },
  {
    decision: 'exclusions',
    label: 'explicitly out of scope',
    phrases: [
      'Do not include, leave out, skip, omit, or exclude this from scope',
      'No online payment, no blog, no video version, no stock photos, not needed',
      'Excluded from this version and not to be touched',
    ],
  },
  {
    decision: 'content',
    label: 'text, script, data, or copy supply',
    phrases: [
      'Someone will send the text, script, dish descriptions, bios, financial tables, or data export by a date',
      'Written copy, subtitles, language translation, or spreadsheet data provided by the team',
    ],
  },
  {
    decision: 'assets',
    label: 'photos, logo, branding, or media files',
    phrases: [
      'Someone will send the product photos, logo files, trainer photos, artwork, or intro jingle by a date',
      'Brand colours, photography, visual style, or media source files',
    ],
  },
  {
    decision: 'platform',
    label: 'platform, software tool, or OS target',
    phrases: [
      'Built on Android only, iOS, WordPress, Webflow, Unity, Excel, PowerPoint, or InDesign',
      'Target operating system, software format, MP3 audio, or print-ready PDF file format',
    ],
  },
  {
    decision: 'hosting',
    label: 'domain, hosting, or deployment setup',
    phrases: [
      'Domain name, web hosting, server account, SSL, or app store deployment',
      'Already own the domain and hosting server',
    ],
  },
  {
    decision: 'acceptance',
    label: 'approval, sign-off, or quality check',
    phrases: [
      'Director, manager, founder, or producer must approve and sign off the final version before launch or payment',
      'Final approval only after testing on real devices or checking accuracy',
    ],
  },
];

export interface QaSlotPrompt {
  decision: DecisionKey;
  question: string;
}

export const QA_SLOT_PROMPTS: QaSlotPrompt[] = [
  { decision: 'budget', question: 'What is the budget, cost limit, or maximum price?' },
  { decision: 'deadline', question: 'What is the final launch date or project delivery deadline?' },
  { decision: 'deliverable', question: 'What main product, file, or project needs to be created?' },
  { decision: 'acceptance', question: 'Who approves or signs off the finished work?' },
  { decision: 'platform', question: 'What platform, operating system, or software must be used?' },
  { decision: 'hosting', question: 'Where will this be hosted or what domain will be used?' },
];

/**
 * Calibrated declarative NLI hypotheses (H3_calibrated_direct — 78.0% uncalibrated
 * zero-shot accuracy on ml/gold/clauses.jsonl: 86.5% request, 76.9% exclusion,
 * 89.5% tentative).
 */
export const NLI_HYPOTHESES = {
  tentative: 'They are not sure yet or might do this later.',
  context: 'This only describes something they already have for reference.',
  exclusion: 'They do not want this included.',
  requirement: 'This specifies work to build, deliver, supply, or approve.',
} as const;
