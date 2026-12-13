/**
 * Failing-first regression tests for all confirmed open engine bugs and live regressions
 * uncovered across the 111 Markdown doc audit at HEAD 01f9953.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { MAX_QUESTIONS, verifyGrounding } from '../build';
import { createDraft, saveReviewAnswer, undoDecision } from '../draft';
import { briefPlainText, briefPrompt, escapeMd } from '../export';
import { analyzeReply, applyReply } from '../reply';
import { segment, trimRange } from '../segment';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-13T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const grounded = (t: string, r: Review) => {
  expect(verifyGrounding(t, r.findings, r.brief).ok).toBe(true);
  for (const f of r.findings) {
    for (const s of f.spans) {
      expect(t.slice(s.start, s.end)).toBe(s.text);
    }
  }
};

describe('A2-03 regression: page-count tension spans stay per-page so intermediate bullets still trigger dependencies', () => {
  it('does not swallow offline-live dependency when named pages bracket an offline bullet', () => {
    const t = [
      'A 5-page portfolio site with About, Services, Gallery, Team, Contact.',
      '- The site must load fully from a laptop with the internet switched off.',
      '- Show our latest Instagram posts as they come on the Home page.',
    ].join('\n');
    const r = run(t);
    const offline = r.findings.find((f) => on(f) && f.kind === 'tension' && /Live content/i.test(f.value));
    expect(offline).toBeTruthy();
    const pageTension = r.findings.find((f) => on(f) && f.decision === 'pages' && f.kind === 'tension');
    expect(pageTension).toBeTruthy();
    expect(pageTension!.spans.some((s) => s.text.includes('internet switched off'))).toBe(false);
    grounded(t, r);
  });
});

describe('R3-07 regression: reply self-correction keeps quoted spans and avoids "no wait," exclusion', () => {
  it('does not drop the second 45k clause or turn "no wait, 25 Jan is better" into an exclusion', () => {
    const req = 'Build a website. Budget around 40k. Launch soon.';
    const review = run(req);
    const draft = createDraft(review);
    const reply = 'Budget is 45k, sorry, I wrote 40k earlier but I meant 45k.\nLaunch on 20 Jan, no wait, 25 Jan is better.';
    const plan = analyzeReply({ request: req, replies: [] }, review, draft, reply, { now: NOW });

    const exclusions = plan.changes.filter((c) => c.kind === 'removes' || c.decision === 'exclusions');
    expect(exclusions.some((c) => /wait/i.test(c.after.value ?? ''))).toBe(false);

    const budget45 = plan.changes.find((c) => c.decision === 'budget' && c.after.value === '45k' && c.kind !== 'unclear');
    expect(budget45).toBeTruthy();
    const allBudgetQuotes = budget45!.quotes.map((q) => q.text).join(' | ');
    expect(allBudgetQuotes).toContain('45k');
    expect(plan.changes.some((c) => c.quotes.some((q) => q.text.includes('I meant 45k'))) || allBudgetQuotes.includes('I meant 45k')).toBe(true);

    const applied = applyReply({ request: req, replies: [] }, review, draft, plan, plan.changes.filter((c) => c.defaultAccept).map((c) => c.id));
    expect(applied.draft.fields.find((f) => f.key === 'deadline')?.value).toContain('25 Jan');
  });
});

describe('ENG-02: CRLF soft-wrap before currency or date digits after tail words', () => {
  it('unwraps "budget of\\r\\n$18,500" and "goes live by\\r\\n15 November" cleanly', () => {
    const t = 'Build a website with a budget of\r\n$18,500 that goes live by\r\n15 November 2027.';
    const r = run(t);
    const budget = r.findings.find((f) => on(f) && f.decision === 'budget');
    const deadline = r.findings.find((f) => on(f) && f.decision === 'deadline');
    expect(budget?.label).toBe('confirmed');
    expect(budget?.value).toContain('$18,500');
    expect(deadline?.label).toBe('confirmed');
    expect(deadline?.value).toContain('15 November');
    grounded(t, r);
  });
});

describe('ENG-03: thousands-comma numbers do not split phrases', () => {
  it('excludes "Printing of 2,000 copies" without splitting at the comma', () => {
    const t = 'Build a brochure. Printing of 2,000 copies is outside this contract.';
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.label === 'confirmed' && f.kind !== 'exclusion' && /Printing of 2\b/.test(f.value))).toBe(false);
    expect(r.findings.some((f) => on(f) && f.kind === 'exclusion' && /2,000|Printing/i.test(f.value))).toBe(true);
    grounded(t, r);
  });
});

describe('ENG-04: negated acceptance and budget approval guard', () => {
  it('does not confirm acceptance on negated sign-off or budget approval', () => {
    const t1 = "Leadership hasn't signed off on the copy yet. The client has not approved the layout. No formal sign-off is needed.";
    const r1 = run(t1);
    expect(r1.findings.some((f) => on(f) && f.decision === 'acceptance' && f.label === 'confirmed')).toBe(false);

    const t2 = 'Our monthly rent is $4,000, and the board approved $12,000 for this build.';
    const r2 = run(t2);
    expect(r2.findings.some((f) => on(f) && f.decision === 'acceptance' && f.label === 'confirmed')).toBe(false);
    const budget = r2.findings.find((f) => on(f) && f.decision === 'budget' && f.label === 'confirmed');
    expect(budget?.value).toContain('$12,000');
    grounded(t2, r2);
  });
});

describe('ENG-05: negation polarity inversions', () => {
  it('excludes hosting, HubSpot, Tally, and preserves positive items on "Do not remove"', () => {
    const t1 = 'Exclude hosting and domain setup.';
    const r1 = run(t1);
    expect(r1.findings.some((f) => on(f) && f.decision === 'hosting' && f.label === 'confirmed')).toBe(false);
    expect(r1.findings.some((f) => on(f) && f.kind === 'exclusion' && /hosting/i.test(f.value))).toBe(true);

    const t2 = 'It must not connect to HubSpot. It must not be linked to Tally.';
    const r2 = run(t2);
    expect(r2.findings.some((f) => on(f) && f.decision === 'integrations' && f.label === 'confirmed')).toBe(false);
    expect(r2.findings.some((f) => on(f) && f.kind === 'exclusion' && /HubSpot/i.test(f.value))).toBe(true);
    expect(r2.findings.some((f) => on(f) && f.kind === 'exclusion' && /Tally/i.test(f.value))).toBe(true);

    const t3 = 'Build a website. Do not remove the contact form and blog.';
    const r3 = run(t3);
    expect(r3.findings.some((f) => on(f) && f.kind === 'exclusion')).toBe(false);
    expect(r3.findings.some((f) => on(f) && f.label === 'confirmed' && /Contact form/i.test(f.value))).toBe(true);
    expect(r3.findings.some((f) => on(f) && f.label === 'confirmed' && /Blog/i.test(f.value))).toBe(true);

    const t4 = 'No need for online payments.';
    const r4 = run(t4);
    const payExcl = r4.findings.find((f) => on(f) && f.kind === 'exclusion');
    expect(payExcl?.value).toBe('Online payments');
  });
});

describe('ENG-06: indirect wondering/wants-to-know questions stay unclear', () => {
  it('does not confirm features/integrations inside wondering/wants-to-know clauses', () => {
    const t = 'Wondering whether SMS alerts would comply. Our CFO wants to know if HubSpot CRM is necessary.';
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.label === 'confirmed')).toBe(false);
    grounded(t, r);
  });
});

describe('ENG-07: quoted earlier email budget does not conflict with active budget', () => {
  it('keeps fresh $3,000 confirmed and quoted $25,000 unclear without raising a conflict', () => {
    const t = 'Budget is $3,000.\n\nOn Mon, 7 Dec 2026, John wrote:\n> Budget is $25,000.';
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
    expect(r.findings.some((f) => on(f) && f.decision === 'budget' && f.label === 'confirmed' && f.value.includes('$3,000'))).toBe(true);
    expect(r.findings.some((f) => on(f) && f.decision === 'budget' && f.label === 'unclear' && f.value.includes('$25,000'))).toBe(true);
    grounded(t, r);
  });
});

describe('ENG-11: lowercase "ms." ends a sentence cleanly', () => {
  it('splits "250 ms. Do not include a blog." into separate sentences', () => {
    const t = 'API latency must not exceed 250 ms. Do not include a blog.';
    const st = segment(t);
    expect(st.sentences).toHaveLength(2);
    const r = run(t);
    expect(r.findings.some((f) => on(f) && f.kind === 'exclusion' && /Blog/i.test(f.value))).toBe(true);
    expect(r.findings.some((f) => on(f) && f.decision === 'acceptance' && f.value.includes('Do not include'))).toBe(false);
  });
});

describe('ENG-14: undoDecision keeps questions <= MAX_QUESTIONS', () => {
  it('never exceeds MAX_QUESTIONS after saveReviewAnswer + undoDecision', () => {
    const r = run('Build a website.');
    let d = createDraft(r);
    const q = d.questions.find((x) => x.included && x.decision)!;
    d = saveReviewAnswer(d, q.decision!, 'WordPress', q.id);
    d = undoDecision(d, q.decision!, q.id);
    const openIncluded = d.questions.filter((x) => x.included);
    expect(openIncluded.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });
});

describe('ENG-15 & ENG-18: email/form headers not speakers, trimRange strips [x]', () => {
  it('does not classify From/Sent/Organization/Target Users as chat speakers', () => {
    const t = 'From: client@example.com\nSent: Monday\nOrganization: Acme Bakery\nTarget Users: Retail buyers\nNeed a menu page.';
    const r = run(t);
    expect(r.speakers).toHaveLength(0);
  });

  it('strips leading markdown checkbox "[x] " in trimRange', () => {
    const s = '[x] Home page';
    const tr = trimRange(s, { start: 0, end: s.length });
    expect(s.slice(tr.start, tr.end)).toBe('Home page');
  });
});

describe('ENG-08 & ENG-16: export formatting fixes', () => {
  it('avoids double article and empty Requirements header in briefPrompt, escapes ~, and marks (edited) in briefPlainText', () => {
    const r = run('Hello, hope you are well.');
    const d = createDraft(r);
    const emptyPrompt = briefPrompt(d, r);
    expect(emptyPrompt).not.toContain('Requirements:\n');

    const r2 = run('Build a website with a blog. No logins.');
    let d2 = createDraft(r2);
    d2 = {
      ...d2,
      fields: d2.fields.map((f) =>
        f.key === 'deliverable'
          ? { ...f, value: 'a marketing site', edited: true }
          : f.key === 'budget'
            ? { ...f, value: '₹40,000', edited: true }
            : f,
      ),
    };
    const p2 = briefPrompt(d2, r2);
    expect(p2).toContain('Build a marketing site for my client.');
    expect(p2).not.toContain('Build a a ');

    const plain = briefPlainText(d2, r2);
    expect(plain).toContain('Budget: ₹40,000 (edited)');

    expect(escapeMd('~strike~')).toBe('\\~strike\\~');
  });
});
