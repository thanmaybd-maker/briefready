import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { isHandoff } from '../interpret';

const live = (text: string) => analyze(text).findings.filter((f) => !f.dismissed);
const confirmedBudgets = (text: string) =>
  live(text).filter((f) => f.decision === 'budget' && f.label === 'confirmed' && f.kind !== 'conflict').map((f) => f.value);
const flags = (text: string) => live(text).filter((f) => f.kind === 'conflict' || f.kind === 'tension');
const deliverables = (text: string) => live(text).filter((f) => f.decision === 'deliverable' && f.label === 'confirmed').map((f) => f.value);

// Gemini's 30 adversarial requests (cross-test of 2603166, first run recorded before these fixes).
describe('Gemini cross-test faults', () => {
  it.each([
    ['Budget ₹40,000, delivery 30 Jan 2027.', '₹40,000'],
    ['Website for my bakery. Budget ₹40,000, delivery by 30 Jan.', '₹40,000'],
    ['Fix 5 checkout bugs in our Expo app. Fixed fee ₹1,25,000, delivery 30 Jan 2027.', '₹1,25,000'],
  ])('a delivery date beside the budget keeps the budget (#29): %s', (text, value) => {
    expect(confirmedBudgets(text)).toContain(value);
  });

  it('a delivery charge is still not the project budget', () => {
    const text = 'Online store for our sweets. Delivery charges are ₹50 per order. Our budget is ₹30,000.';
    expect(confirmedBudgets(text)).toEqual(['₹30,000']);
    expect(flags(text).filter((f) => f.decision === 'budget')).toEqual([]);
  });

  it.each([
    'A static 5-page site. No backend, CMS, or login. Copy, headshots, and Netlify login ready.',
    'No user accounts or login needed. The cPanel login will be shared on Monday.',
  ])('a tool login handed over is not a login feature (#26): %s', (text) => {
    expect(flags(text)).toEqual([]);
  });

  it.each([
    'Looking for a React dev to build our dashboard modules. We can pay $40 hourly and want v1 live next month.',
    "Shopify product pages to redesign. Budget is ₹3,500 a pop, let's start Monday.",
  ])('a rate is not the project budget (#1, #2): %s', (text) => {
    expect(confirmedBudgets(text)).toEqual([]);
  });

  it('a word count with "total" is not an amount (#28)', () => {
    const text = 'Need a copywriter for 4 onboarding email sequences (2,000 words total). Fee ₹16,000 fixed, first draft due 19 Jan 2027.';
    expect(flags(text)).toEqual([]);
    expect(confirmedBudgets(text)).toEqual(['₹16,000']);
  });

  it.each([
    'Need a 12-slide investor pitch deck redesigned in Figma. Fixed budget $600.',
    'Please redesign our restaurant menu card for print.',
  ])('redesigning print or slide work is not a website redesign (#30): %s', (text) => {
    expect(deliverables(text)).not.toContain('Website redesign');
  });

  it('a SaaS event is not a web app to build (#17)', () => {
    expect(deliverables('Need an on-site photographer for our 2-day Bengaluru SaaS summit. 150 edited photos within 5 days.')).not.toContain('Web app');
  });

  it('a building site and its photos are not a website (#16)', () => {
    expect(deliverables('Need a 90-sec 3D walkthrough video of our Mysuru villa site. CAD drawings and site photos are in the Drive link. Fixed fee ₹35,000.')).not.toContain('Website');
  });

  it('"from us on Instagram" is not a handoff date (#15), "from us on Monday" is', () => {
    expect(isHandoff('Customers mostly buy 250g packs directly from us on Instagram right now')).toBe(false);
    expect(isHandoff('Final copy, Figma designs and fonts are coming from us on Monday')).toBe(true);
  });

  // Guards: what must keep working.
  it.each([
    ['Please redesign our bakery website before Diwali.', 'Website redesign'],
    ['We want you to build a SaaS for clinic billing.', 'Web app'],
    ['We need a site for our bakery with an order form.', 'Website'],
  ])('still confirms the deliverable in %s', (text, value) => {
    expect(deliverables(text)).toContain(value);
  });

  it('a cost that includes delivery is still a cost line, not a second budget (A5 qa-004 shape)', () => {
    expect(flags('The whole job is £600 all in: a £520 design fee and £80 including delivery.').filter((f) => f.decision === 'budget')).toEqual([]);
  });

  it('two project budgets still conflict', () => {
    expect(flags('Our budget is ₹50,000. The budget is capped at ₹40,000.').filter((f) => f.decision === 'budget').length).toBeGreaterThan(0);
  });
});
