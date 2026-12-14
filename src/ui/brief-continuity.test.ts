import { expect, it } from 'vitest';
import { analyze } from '../engine/analyze';
import { createDraft, decidedLaunchCount, recordSentQuestions, saveReviewAnswer, undoDecision } from '../engine/draft';
import { analyzeReply, applyReply } from '../engine/reply';
import { SAMPLES } from '../engine/samples';
import { clientMessage, clientOptions } from './changes';
import { buildClientSharePayload, encodeClientShareHash, decodeClientShareHash } from './clientLink';
import { decidable, decideOpenPoints } from './decide';
import { liveSnapshot, receiveLive } from './liveMerge';
import { appReducer, INITIAL_STATE } from './state';
import { publishedOnly } from '../../worker/src/share';

const request = SAMPLES.find(s => s.id === 'chat')!.text;
const review = analyze(request);
const draft = createDraft(review);
const sent = recordSentQuestions(draft, q => clientOptions(q, draft));
const conversation = { request, replies: [] };

it('keeps all earlier exclusions in both the proposed and merged 3C change', () => {
  const reply = analyzeReply(conversation, review, sent, '3C');
  const change = reply.changes[0]!;
  const merged = applyReply(conversation, review, sent, reply, [change.id]);
  for (const value of [change.after.value, merged.draft.fields.find(f => f.key === 'exclusions')?.value]) {
    expect(value).toMatch(/third-party scripts.*no login.*blog/i);
  }
});

it('parses the five inline answers with their original offsets and keeps a skipped answer open', () => {
  const text = '1) A 2) actually C not B 3) B 5) skip that 6) B';
  const result = analyzeReply(conversation, review, sent, text);
  expect(result.changes).toHaveLength(5);
  expect(result.changes[1]?.after.value).toBe(sent.sentOptions!['q-deadline']![2]);
  expect(result.changes[3]?.defaultAccept).toBe(false);
  for (const quote of result.changes.flatMap(c => c.quotes)) expect(text.slice(quote.start, quote.end)).toBe(quote.text);
  const wix = analyzeReply(conversation, review, sent, '6. wix please, we already pay for it');
  expect(wix.changes.map(c => c.after.value)).toEqual(['Wix']);
});

it('keeps a Hinglish cap and festival provisional and protects the existing features', () => {
  const text = 'pages 5 chahiye, budget 30k se zyada nahi, diwali se pehle launch karo, blog nahi';
  const a = analyzeReply(conversation, review, sent, text);
  expect(a.changes.map(c => c.decision)).toEqual(['pages','budget','deadline','exclusions']);
  expect(a.changes[1]).toMatchObject({defaultAccept:false, after:{value:'up to ₹30,000'}});
  expect(a.changes[2]).toMatchObject({defaultAccept:false, after:{value:'Before Diwali'}});
});

it('keeps an arrival separate from the deadline and surfaces a conflicting Arabic budget', () => {
  const text = 'We need a website. Budget ₹90,000. Launch by 15 Jan 2027. The mats arrived today.\r\nنحتاج نسخة عربية، الميزانية ₹50,000.';
  const r = analyze(text);
  expect(r.findings.filter(f=>f.decision==='deadline').map(f=>f.value).join()).not.toMatch(/today/i);
  expect(r.findings.some(f=>f.value.includes('Arabic version'))).toBe(true);
  expect(r.findings.some(f=>f.decision==='budget' && f.label==='unclear' && /90,000.*50,000/.test(f.value))).toBe(true);
});

it('routes the new 1B to the only remaining question and accepts the offered choice on a live link', () => {
  const request = 'We need a website for a bakery.';
  const r = analyze(request);
  const s = recordSentQuestions(createDraft(r));
  const first = analyzeReply({request, replies:[]}, r, s, '1A');
  const prior = applyReply({request, replies:[]}, r, s, first, first.changes.map(c=>c.id));
  const open = {...prior.draft, questions: prior.draft.questions.map(q => ({...q,included:q.id==='q-integrations'}))};
  const snap = liveSnapshot(open,prior.review);
  const q = snap.payload.questions[0]!;
  expect(q.options[1]).toBe('WhatsApp, maps or a booking tool');
  const a = analyzeReply(prior.conversation,prior.review,open,'1B [Scope ' + snap.payload.scopeId + ']');
  expect(a.changes[0]).toMatchObject({decision:'integrations',defaultAccept:true});
  const applied = applyReply(prior.conversation,prior.review,open,a,a.changes.map(c => c.id));
  expect(applied.draft.fields.find(f=>f.key==='integrations')?.value).toBe(q.options[1]);
  const received = receiveLive(open,prior.review,snap,{id:'reply',seq:1,version:1,answers:[{questionId:q.id,text:q.options[1]!,kind:'choice'}]});
  expect(received.liveHistory?.[0]?.status).toBe('applied');
  expect(received.questions.filter(q=>q.included).map(q=>q.id)).not.toContain(q.id);
});

it('restores the earlier authored answer on Undo', () => {
  const first = saveReviewAnswer(draft,'platform','Wix','q-platform');
  const next = saveReviewAnswer(first,'platform','WordPress','q-platform');
  expect(undoDecision(next,'platform').fields.find(f=>f.key==='platform')).toEqual(first.fields.find(f=>f.key==='platform'));
});

it('publishes proposed defaults separately on live and offline links without the excluded Maps embed', async () => {
  const base = appReducer(appReducer(INITIAL_STATE,{type:'SET_COMPOSER',text:request}),{type:'REVIEW_REQUEST'});
  const items = await decideOpenPoints(review,decidable(base.draft!.questions),{cloud:false,draft:base.draft!,signal:new AbortController().signal});
  const next = appReducer(base,{type:'DECIDE_MANY',items}).draft!;
  const payload = buildClientSharePayload(next,review);
  expect(decidedLaunchCount(next,review)).toBe(12);
  expect(payload.launch.join()).toMatch(/online ordering/i);
  expect(payload.launch.join()).not.toMatch(/google maps/i);
  expect(payload.assumptions?.length).toBeGreaterThan(4);
  expect(decodeClientShareHash(encodeClientShareHash(payload))?.assumptions).toEqual(payload.assumptions);
  expect(publishedOnly(payload)?.assumptions).toEqual(payload.assumptions);
  expect(clientMessage(next,review,false)).not.toContain('[Scope #');
  const approval = analyzeReply(conversation,review,next,'Go with whatever you suggested');
  const refusal = analyzeReply(conversation,review,next,"Don't go with whatever you suggested");
  expect(refusal.changes.filter(c => c.defaultAccept)).toHaveLength(0);
  expect(approval.changes.some(c => c.decision==='platform' && c.defaultAccept)).toBe(true);
});
