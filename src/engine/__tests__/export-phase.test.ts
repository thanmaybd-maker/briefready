/**
 * Round 3 · Improvement 2, exports: every copy and download format shows Launch scope and Later (phase 2)
 * separately when there is a later entry, honours a person's move in both directions, and with no later
 * entry prints exactly what it printed before this round (golden file made from the previous exporter).
 */
import { describe, expect, it } from 'vitest';
import {
  analyze, briefMarkdown, briefPlainText, briefPrompt, checklistMarkdown, checklistPlainText, createDraft, laterEntries,
  moveChecklistItem, questionsMessage, reviewPackMarkdown,
} from '../index';
import golden from './fixtures/export-no-later.json';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const LATER_REQ = 'We need a website for our bakery with online ordering at launch. A loyalty programme and a blog in phase 2. No mobile app.';
const PLAIN_REQ = 'We need a website for our bakery with online ordering and a blog. No mobile app.';

const sectionOf = (md: string, heading: string) => {
  const i = md.indexOf(heading);
  if (i < 0) return '';
  const rest = md.slice(i + heading.length);
  const j = rest.search(/\n#{2,3} /);
  return j < 0 ? rest : rest.slice(0, j);
};

describe('no later entries: output is byte-identical to the previous exporter', () => {
  const r = run(golden.request);
  const d = createDraft(r);
  it('has no later entries to begin with', () => {
    expect(laterEntries(d, r)).toEqual([]);
  });
  it('briefMarkdown', () => expect(briefMarkdown(d, r)).toBe(golden.briefMarkdown));
  it('checklistMarkdown', () => expect(checklistMarkdown(d)).toBe(golden.checklistMarkdown));
  it('checklistMarkdown with the review', () => expect(checklistMarkdown(d, r)).toBe(golden.checklistMarkdown));
  it('briefPlainText', () => expect(briefPlainText(d, r)).toBe(golden.briefPlainText));
  it('checklistPlainText', () => expect(checklistPlainText(d)).toBe(golden.checklistPlainText));
  it('briefPrompt', () => expect(briefPrompt(d, r)).toBe(golden.briefPrompt));
  it('questionsMessage', () => expect(questionsMessage(d)).toBe(golden.questionsMessage));
  it('questionsMessage with the review', () => expect(questionsMessage(d, r)).toBe(golden.questionsMessage));
  it('reviewPackMarkdown', () => expect(reviewPackMarkdown(d, r)).toBe(golden.reviewPackMarkdown));
  it('none of the new headings appear', () => {
    for (const out of [briefMarkdown(d, r), briefPlainText(d, r), briefPrompt(d, r), questionsMessage(d, r), reviewPackMarkdown(d, r)]) {
      expect(out).not.toMatch(/Later \(phase 2\)|Launch scope|LATER \(PHASE 2\)/i);
    }
  });
});

describe('with later entries', () => {
  const r = run(LATER_REQ);
  const d = createDraft(r);

  it('has later entries in the draft and the review', () => {
    const e = laterEntries(d, r);
    expect(e.map((x) => x.value.toLowerCase()).join('|')).toMatch(/loyalty/);
    expect(e.map((x) => x.value.toLowerCase()).join('|')).toMatch(/blog/);
  });

  it('briefMarkdown shows Launch scope and Later (phase 2) as separate sections', () => {
    const md = briefMarkdown(d, r);
    expect(md).toContain('### Launch scope');
    expect(md).toContain('### Later (phase 2)');
    const later = sectionOf(md, '### Later (phase 2)');
    expect(later).toMatch(/loyalty/i);
    expect(later).toMatch(/blog/i);
    const launch = sectionOf(md, '### Launch scope');
    expect(launch).not.toMatch(/loyalty|blog/i);
    expect(launch).toMatch(/Online ordering/i);
  });

  it('briefMarkdown lists a later item once, and keeps it out of the launch checklist', () => {
    const md = briefMarkdown(d, r);
    expect(md.match(/loyalty/gi)!.length).toBe(2); // the request quote and the Later list
    const checklist = sectionOf(md, '## Deliverables checklist');
    expect(checklist).not.toMatch(/loyalty|blog/i);
    expect(md).toContain('### Not included');
  });

  it('checklistMarkdown separates the launch items from the later items', () => {
    const md = checklistMarkdown(d, r);
    expect(md).toContain('### Launch scope');
    expect(md).toContain('### Later (phase 2)');
    expect(sectionOf(md, '### Launch scope')).not.toMatch(/loyalty|blog/i);
    expect(sectionOf(md, '### Later (phase 2)')).toMatch(/loyalty/i);
    expect(md).toContain('### Not included');
  });

  it('checklistMarkdown without a review still separates the draft later items', () => {
    const md = checklistMarkdown(d);
    expect(sectionOf(md, '### Later (phase 2)')).toMatch(/loyalty/i);
    expect(sectionOf(md, '### Launch scope')).not.toMatch(/loyalty/i);
  });

  it('briefPlainText', () => {
    const t = briefPlainText(d, r);
    expect(t).toContain('BRIEF - LAUNCH SCOPE');
    expect(t).toContain('LATER (PHASE 2)');
    const later = t.slice(t.indexOf('LATER (PHASE 2)'));
    expect(later.split('\n').slice(0, 3).join(' ')).toMatch(/loyalty/i);
    expect(t.slice(t.indexOf('DELIVERABLES CHECKLIST'))).not.toMatch(/loyalty|blog/i);
  });

  it('checklistPlainText', () => {
    const t = checklistPlainText(d, r);
    expect(t).toContain('LAUNCH SCOPE');
    expect(t).toContain('LATER (PHASE 2)');
    expect(t.slice(0, t.indexOf('LATER (PHASE 2)'))).not.toMatch(/loyalty|blog/i);
  });

  it('briefPrompt tells the builder to build only the launch scope', () => {
    const p = briefPrompt(d, r);
    expect(p).toContain('Launch scope:');
    expect(p).toContain('Later (phase 2):');
    expect(p).toContain('Build only the launch scope. Do not build the Later (phase 2) items yet; keep the structure easy to extend for them.');
    expect(p).not.toContain('Requirements:');
    expect(p.slice(0, p.indexOf('Later (phase 2):'))).not.toMatch(/loyalty|blog/i);
  });

  it('briefPrompt leaves later items out of the checklist additions', () => {
    let dd = createDraft(r);
    const loyalty = dd.checklist.find((c) => /loyalty/i.test(c.text))!;
    dd = { ...dd, checklist: dd.checklist.map((c) => (c.id === loyalty.id ? { ...c, text: 'Loyalty programme with stamps', edited: true } : c)) };
    const p = briefPrompt(dd, r);
    expect(p).not.toContain('Checklist addition: Loyalty');
  });

  it('questionsMessage mentions what is planned for later', () => {
    const m = questionsMessage(d, r);
    expect(m).toMatch(/Planned for a later phase \(not in the launch\): .*loyalty/i);
    expect(m).toContain('Tell me if any of these must be in the launch.');
    expect(m.indexOf('Planned for a later phase')).toBeLessThan(m.indexOf('Thanks!'));
  });

  it('questionsMessage adds the later line even when nothing else is asked, without claiming quote readiness when open decisions remain', () => {
    const r2 = run('Need a website. A blog in phase 2.');
    const d2 = { ...createDraft(r2), questions: [], fields: createDraft(r2).fields.map((f) => ({ ...f, decidedByAi: false })) };
    const m = questionsMessage(d2, r2);
    expect(m).toContain('Please check the scope below and let me know if anything needs changing.');
    expect(m).not.toContain('I have everything I need to prepare a quote.');
    expect(m).toMatch(/Planned for a later phase \(not in the launch\): .*blog/i);

    const allSettled = {
      ...d2,
      fields: d2.fields.map((f) => ({
        ...f,
        value: f.value?.trim() ? f.value : `Settled ${f.title}`,
        answeredInReview: true,
        decidedByAi: false,
      })),
    };
    expect(questionsMessage(allSettled, r2)).toContain('I have everything I need to prepare a quote.');
    expect(questionsMessage(allSettled, r2)).toMatch(/Planned for a later phase \(not in the launch\): .*blog/i);
  });

  it('reviewPackMarkdown labels later findings in the evidence table', () => {
    const md = reviewPackMarkdown(d, r);
    const rows = md.split('\n').filter((l) => /loyalty|blog/i.test(l) && l.startsWith('|'));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toContain('Later (phase 2)');
    const ordering = md.split('\n').filter((l) => /online ordering/i.test(l) && l.startsWith('|'));
    for (const row of ordering) expect(row).not.toContain('Later (phase 2)');
  });
});

describe("a person's move to later and back", () => {
  const r = run(PLAIN_REQ);
  const blogOf = (d: ReturnType<typeof createDraft>) => d.checklist.find((c) => /blog/i.test(c.text))!;

  it('moving an item to later shows it as Later in every export', () => {
    const d = moveChecklistItem(createDraft(r), blogOf(createDraft(r)).id, 'later');
    expect(sectionOf(briefMarkdown(d, r), '### Later (phase 2)')).toMatch(/blog/i);
    expect(sectionOf(briefMarkdown(d, r), '## Deliverables checklist')).not.toMatch(/blog/i);
    expect(sectionOf(checklistMarkdown(d, r), '### Later (phase 2)')).toMatch(/blog/i);
    expect(briefPlainText(d, r)).toContain('LATER (PHASE 2)');
    expect(checklistPlainText(d, r).slice(checklistPlainText(d, r).indexOf('LATER (PHASE 2)'))).toMatch(/blog/i);
    expect(briefPrompt(d, r)).toContain('Later (phase 2):');
    expect(questionsMessage(d, r)).toMatch(/Planned for a later phase.*blog/i);
    expect(reviewPackMarkdown(d, r)).toContain('### Later (phase 2)');
  });

  it('moving it back to launch removes every later heading', () => {
    let d = createDraft(r);
    const id = blogOf(d).id;
    d = moveChecklistItem(moveChecklistItem(d, id, 'later'), id, 'launch');
    for (const out of [briefMarkdown(d, r), checklistMarkdown(d, r), briefPlainText(d, r), checklistPlainText(d, r), briefPrompt(d, r), questionsMessage(d, r), reviewPackMarkdown(d, r)]) {
      expect(out).not.toMatch(/Later \(phase 2\)|LATER \(PHASE 2\)|Planned for a later phase/i);
    }
    expect(checklistMarkdown(d, r)).toContain('Blog');
  });

  it('moving a rule-found later item back to launch puts it in the launch checklist and drops the Later list', () => {
    const r2 = run('We need a website for our bakery with online ordering. A blog in phase 2.');
    let d = createDraft(r2);
    const blog = d.checklist.find((c) => /blog/i.test(c.text))!;
    expect(blog.phase).toBe('later');
    expect(checklistMarkdown(d, r2)).toContain('### Later (phase 2)');
    d = moveChecklistItem(d, blog.id, 'launch');
    const md = briefMarkdown(d, r2);
    expect(md).not.toContain('### Later (phase 2)');
    expect(sectionOf(md, '## Deliverables checklist')).toMatch(/blog/i);
    expect(questionsMessage(d, r2)).not.toMatch(/Planned for a later phase/);
    expect(briefPrompt(d, r2)).not.toContain('Later (phase 2):');
  });

  it('a later item the person reworded is listed once, under their wording', () => {
    const r2 = run('We need a website for our bakery with online ordering. A blog in phase 2.');
    let d = createDraft(r2);
    const blog = d.checklist.find((c) => /blog/i.test(c.text))!;
    d = { ...d, checklist: d.checklist.map((c) => (c.id === blog.id ? { ...c, text: 'Blog with recipes', edited: true } : c)) };
    const e = laterEntries(d, r2);
    expect(e.filter((x) => /blog/i.test(x.value))).toHaveLength(1);
    expect(e.find((x) => /blog/i.test(x.value))!.value).toBe('Blog with recipes');
  });
});

describe('text safety in the new sections', () => {
  it('later values are escaped in Markdown', () => {
    const r = run('Need a website. A <b>blog</b> in phase 2.');
    const md = briefMarkdown(createDraft(r), r);
    expect(sectionOf(md, '### Later (phase 2)')).not.toMatch(/<b>/);
  });
});
