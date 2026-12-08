import { describe, expect, it } from 'vitest';
import { DECISIONS } from '../engine';
import { betterHomeFor, fitsClient, localSuggestions, PLACEHOLDER_RE, ruleAnswer } from './guide';

describe('betterHomeFor', () => {
  it('moves an animation answer out of Visual assets into Core features', () => {
    expect(betterHomeFor('Create a 3.js animation of a rotating print block.', 'assets')).toBe('features');
    expect(betterHomeFor('Make the vase rotate as I scroll', 'pages')).toBe('features');
    expect(betterHomeFor('A WebGL hero with parallax', 'content')).toBe('features');
  });

  it('keeps it where it is once it is already under Core features', () => {
    expect(betterHomeFor('Create a 3.js animation of a rotating print block.', 'features')).toBeNull();
  });

  it('lets a supplied model stay under Visual assets', () => {
    expect(betterHomeFor('The 3D model files will be supplied by the client for the rotating vase', 'assets')).toBeNull();
  });

  it('does not second-guess short, empty or unclear answers', () => {
    expect(betterHomeFor('', 'deadline')).toBeNull();
    expect(betterHomeFor('Soon', 'deadline')).toBeNull();
    expect(betterHomeFor('Whatever the client prefers', 'budget')).toBeNull();
  });
});

describe('localSuggestions', () => {
  it('offers three options for every field', () => {
    for (const d of DECISIONS) expect(localSuggestions(d.key, 'Build a website.')).toHaveLength(3);
  });

  it('includes an option a client who does not know can accept, never a bare instruction to ask', () => {
    for (const d of DECISIONS) {
      const options = localSuggestions(d.key, 'Build a website.');
      expect(options.some((o) => !PLACEHOLDER_RE.test(o))).toBe(true);
      expect(options.some((o) => /^Ask the client/i.test(o))).toBe(false);
    }
  });

  it('adapts asset and feature options to a 3D request with photos', () => {
    const request = 'Make the vase rotate as I scroll. I have photos but no 3D model.';
    expect(localSuggestions('assets', request)).toContain('Please quote for creating the 3D model');
    expect(localSuggestions('assets', request).join(' ')).toMatch(/photos/);
    expect(localSuggestions('features', request).join(' ')).toMatch(/3D animation/);
  });

  it('never proposes that the client supplies a 3D model they said they do not have', () => {
    for (const request of [
      'Make the vase rotate as I scroll. I have photos but no 3D model.',
      'Spin the product in 3D. We do not have a model yet.',
      "Three.js hero please. I don't have a 3D model.",
    ]) {
      const options = localSuggestions('assets', request);
      expect(options.some((o) => /client will supply the 3D model/i.test(o)), request).toBe(false);
    }
    expect(localSuggestions('assets', 'Rotate our chair in 3D; I will send the GLB model.')[0]).toBe('The client will supply the 3D model (GLB or similar)');
  });

  it('defaults are decisions, not claims about what the client owns', () => {
    expect(localSuggestions('hosting', 'Build a website.')[0]).toBe('Set up hosting and a domain, unless the client already has them');
    expect(localSuggestions('integrations', 'A website with a workshop booking calendar.')[0]).toMatch(/booking/);
    expect(localSuggestions('integrations', 'A website for my bakery.')[0]).toBe('No integrations needed at launch');
  });
});

describe('betterHomeFor keeps an answer that names its own topic', () => {
  it('a deadline answer mentioning approval stays under Deadline', () => {
    expect(betterHomeFor('Agree the print deadline once the design is approved.', 'deadline')).toBeNull();
    expect(betterHomeFor('The budget is fixed once the quote is approved.', 'budget')).toBeNull();
  });

  it('still moves an animation typed for Visual assets to Core features', () => {
    expect(betterHomeFor('Create a 3.js animation of the vase', 'assets')).toBe('features');
  });
});

describe('PLACEHOLDER_RE', () => {
  it('flags unfilled template slots only', () => {
    expect(PLACEHOLDER_RE.test('Launch by [date]')).toBe(true);
    expect(PLACEHOLDER_RE.test('Launch by 1 May 2027')).toBe(false);
    expect(PLACEHOLDER_RE.test('Use the [ ] checkbox list\nlater ]')).toBe(true);
  });
});

describe('fitsClient and ruleAnswer zero-defect checks (ZD-MATCH-02 & ZD-MATCH-03)', () => {
  it('never confuses 4K resolution or 5m width with money, checks ISO/slash dates and SERVICES on platform, and accepts suffixed currencies', () => {
    expect(fitsClient('Budget of $4,000 for the project.', 'We need a 4K video landing page.', '', 'budget')).toBeNull();
    expect(fitsClient('Project budget is $5,000,000.', 'The exhibition booth is 5m wide.', '', 'budget')).toBeNull();
    expect(fitsClient('Launch by 2027-04-01.', 'Build a modern website quickly.', '', 'deadline')).toBeNull();
    expect(fitsClient('Launch by 15/04/2027.', 'Build a modern website quickly.', '', 'deadline')).toBeNull();
    expect(fitsClient('The approved budget is $5,000.', 'Our budget is 5000 dollars.', '', 'budget')).toBe('The approved budget is $5,000.');
    expect(fitsClient('Build on Shopify with Stripe and HubSpot.', 'Build a modern website quickly.', '', 'platform')).toBeNull();
  });

  it('does not false-trigger VAGUE on literal domain modifiers like small bakery, fresh flowers, fast loading, or full-time', () => {
    expect(ruleAnswer('pages', 'Hi, we run a small bakery in Mysuru and want a website.')).not.toMatch(/single page/i);
    expect(ruleAnswer('assets', 'We sell fresh flowers and organic honey.')).not.toMatch(/clean, modern look/i);
    expect(ruleAnswer('deadline', 'We need a fast loading website.')).not.toMatch(/two to three weeks/i);
    expect(ruleAnswer('deadline', 'Quick question: can you build this?')).not.toMatch(/two to three weeks/i);
    expect(ruleAnswer('pages', 'We have 5 full-time dentists.')).not.toMatch(/Portfolio or Products/i);
  });
});
