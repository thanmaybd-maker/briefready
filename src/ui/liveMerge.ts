import { NON_COMMITTING_ANSWER_RE, saveReviewAnswer, type DecisionKey, type Draft, type Review } from '../engine';
import { presetReplies, replyMeaning, sameReply } from '../engine/options';
import { syncTitle, undoDecision } from '../engine/draft';
import { buildClientSharePayload, type ClientSharePayload, type ClientShareQuestion } from './clientLink';
import { respectsExclusions } from './decide';
import type { LiveReply } from './liveApi';

export type Publication = { payload: ClientSharePayload; baselines: Record<string,string> };
type Field = Draft['fields'][number];
export interface Received {
  id: string;
  questionId: string;
  text: string;
  answer: string;
  decision: DecisionKey | null;
  status: 'pending'|'applied'|'dismissed'|'undone'|'acknowledged';
  prior?: Field;
  applied?: string;
  reason?: string;
  version?: number;
  receivedAt?: number;
}
declare module '../engine/types' {
  interface Draft {
    liveHistory?: Received[];
    liveCursor?: number;
  }
}

// The private comparison includes only the target field, never the entire mutable draft.
export function liveSnapshot(draft: Draft, review: Review): Publication {
  const payload = buildClientSharePayload(draft,review);
  const baselines: Record<string,string> = Object.create(null);
  for (const q of payload.questions) {
    const field = draft.fields.find(f=>f.key===q.decision);
    const parts = draft.checklist.filter(c=>c.kind === ({features:'feature', integrations:'integration', pages:'page'} as Record<string,string>)[q.decision ?? ''])
      .map(c=>[c.text,c.phase ?? 'launch']).sort();
    baselines[q.id] = JSON.stringify([field?.value,field?.answeredQuestionId,draft.questionAnswers?.[q.id]?.answer,parts]);
    if (field?.value && (q.decision==='deadline'||q.decision==='budget')) q.context = field.value;
  }
  return {payload,baselines};
}

function sameQuestion(q:ClientShareQuestion, current:Publication, then:Publication) {
  const match = current.payload.questions.find(item=>item.id===q.id);
  return match?.text===q.text && match.decision===q.decision && current.baselines[q.id]===then.baselines[q.id]
    && JSON.stringify([...match.options].sort())===JSON.stringify([...q.options].sort());
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function validDay(year: number | undefined, month: number, day: number): boolean {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1) return false;
  if (month === 2) {
    if (year === undefined) return day <= 28;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return day <= (leap ? 29 : 28);
  }
  return day <= ([0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month] ?? 31);
}

function isValidCalendarDate(raw: string): boolean {
  const s = raw.trim().replace(/^by\s+/i, '');
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) {
    const year = Number(m[1]);
    return year >= 2000 && year <= 2100 && validDay(year, Number(m[2]), Number(m[3]));
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    // Unclear DMY vs MDY dates like 03/04/2027 must be reviewed instead of auto-applied.
    if (p1 <= 12 && p2 <= 12 && p1 !== p2) return false;
    const rawYear = Number(m[3]);
    const year = m[3]!.length === 2 ? 2000 + rawYear : rawYear;
    return year >= 2000 && year <= 2100 && validDay(year, p2, p1);
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})(?:,?\s*(\d{4}))?$/i.exec(s);
  if (m) {
    const month = MONTHS[m[2]!.toLowerCase()];
    const year = m[3] ? Number(m[3]) : undefined;
    if (!month || (year !== undefined && (year < 2000 || year > 2100))) return false;
    return validDay(year, month, Number(m[1]));
  }
  m = /^([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?$/i.exec(s);
  if (m) {
    const month = MONTHS[m[1]!.toLowerCase()];
    const year = m[3] ? Number(m[3]) : undefined;
    if (!month || (year !== undefined && (year < 2000 || year > 2100))) return false;
    return validDay(year, month, Number(m[2]));
  }
  return false;
}

function isValidBudgetAmount(raw: string): boolean {
  const m = /^(?:(?:₹|\$|€|£|inr|usd|eur|gbp|rs\.?)\s*)?(?:(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)|(\d+(?:,\d{2,3})*(?:\.\d{1,2})?))\s*(?:k|lakh[s]?|lac[s]?|m|million|inr|usd|eur|gbp|rupees|dollars|euros?|pounds?)?$/i.exec(raw.trim());
  if (!m) return false;
  const numStr = m[1] ? m[1].replaceAll('.', '').replace(',', '.') : m[2]!.replaceAll(',', '');
  const num = Number(numStr);
  return Number.isFinite(num) && num > 0;
}

function isBareCurrencyAmount(raw: string): boolean {
  const v = raw.trim();
  const numPart = '(?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?)';
  return new RegExp(`^(?:₹|\\$|€|£|inr|usd|eur|gbp|rs\\.?)\\s*${numPart}\\s*(?:k|lakh[s]?|lac[s]?|m|million|rupees|dollars|euros?|pounds?)?$`, 'i').test(v)
    || new RegExp(`^${numPart}\\s*(?:k\\s*(?:inr|usd|eur|gbp|rs\\.?|rupees|dollars)?|lakh[s]?|lac[s]?|inr|usd|eur|gbp|rs\\.?|rupees|dollars|euros?|pounds?)$`, 'i').test(v);
}

const NON_OWNERSHIP_ANSWER_RE =
  /^(?:not\s+me|nobody|no\s+one|none|neither|no\s+idea|someone\s+else|not\s+applicable)[.!]?$/i;

const PAGE_ANSWER_CUE_RE =
  /\b(?:pages?|screens?|sections?|one[- ]?pager|single[- ]?page|home|about|contact|services|menu|faq|blog|shop|store|gallery|pricing|portfolio|work|team|booking|classes|products|catalog(?:ue)?|landing|checkout|cart|log ?in|dashboard|privacy|terms)\b/i;

const NON_COMMITTING_TYPED_RE =
  /\b(?:i\s+(?:do\s+not|don['’]?t)\s+know|(?:do\s+not|don['’]?t)\s+know|dunno|no\s+idea|no\s+clue|not\s+certain|can['’]?t\s+say|cannot\s+say|will\s+(?:confirm|let\s+you\s+know|check|revert)|let\s+me\s+check|need\s+to\s+(?:check|ask)|have\s+to\s+(?:check|ask)|haven['’]?t\s+decided|have\s+not\s+decided|still\s+deciding|up\s+to\s+you|whatever\s+works)\b/i;

function concern(draft:Draft, review:Review, q:ClientShareQuestion, value:string, choice:boolean):string|undefined {
  if (choice && !q.options.includes(value)) return 'This option was not offered.';
  const isRecognizedPreset =
    (choice && q.options.includes(value)) ||
    presetReplies({ decision: q.decision, text: q.text }).some((p) => sameReply(p, value));
  if (!value || !/[\p{L}\p{N}]/u.test(value) || NON_COMMITTING_ANSWER_RE.test(value) || replyMeaning(value)!=='answer'
    || (!isRecognizedPreset && (/\?|(?:^|\s)(?:maybe|unsure|not sure|possibly|either|or|depends|tbd|tbc|probably|unknown|not decided|not yet|i think|might|perhaps|later)(?:\s|$|[,.!])/i.test(value)
      || NON_COMMITTING_TYPED_RE.test(value))))
    return 'The answer needs clarification.';
  if (q.decision && review.findings.some(f => f.decision === q.decision && !f.dismissed && !f.supersededBy && (f.kind === 'conflict' || f.kind === 'tension'))) return 'There is conflicting evidence.';
  if (q.decision!=='exclusions' && !respectsExclusions(value,review,'',draft)) return 'Check the existing exclusions.';
  if (choice || (isRecognizedPreset && replyMeaning(value)==='answer')) return;
  if (q.decision==='budget' && !isValidBudgetAmount(value)) return 'Verify the budget.';
  if (q.decision==='deadline' && !isValidCalendarDate(value)) return 'Verify the launch date.';
  if (q.decision && q.decision!=='deadline' && q.decision!=='exclusions' && isValidCalendarDate(value)) return 'This looks like a date rather than an answer to this question.';
  if (q.decision && q.decision!=='budget' && isBareCurrencyAmount(value)) return 'This looks like a budget amount rather than an answer to this question.';
  if (q.decision && NON_OWNERSHIP_ANSWER_RE.test(value.trim())) return 'Check who is responsible for this.';
  if (q.decision==='pages' && !/\d/.test(value) && !PAGE_ANSWER_CUE_RE.test(value) && !/[,;]/.test(value) && value.trim().split(/\s+/).length < 3) {
    return 'Verify which pages are needed.';
  }
  if (q.decision==='acceptance' && (/^\d[\d,.\s]*$/.test(value) || isValidCalendarDate(value))) return 'Check what this answer refers to.';
  if (/^(yes|no|ok|fine|sure|n\/a)[.!]?$/i.test(value) && !/^(?:is|are|can|do|will|should|would)\b/i.test(q.text)) return 'Check what this answer refers to.';
  if (value.length>300 || /[\n;]|\b(?:except|unless|but|instead)\b/i.test(value)) return 'Review the conditions before applying.';
}

function record(draft:Draft, history:Received[]):Draft {
  return {...draft, liveHistory:history, pendingReplyConflicts:history.filter(h=>h.status==='pending').map(h=>({
    decision:h.decision,questionId:h.questionId,text:h.text+' — '+h.answer
  }))};
}
function apply(draft:Draft, entry:Received, value:string):Draft {
  const q=draft.questions.find(q=>q.id===entry.questionId && q.decision===entry.decision);
  if (!q || !value.trim() || NON_COMMITTING_ANSWER_RE.test(value)) return draft;
  const prior=draft.fields.find(f=>f.key===q.decision);
  const next=saveReviewAnswer(draft,q.decision??'features',value,q.id);
  if (next===draft) return draft;
  const fields=next.fields.map(f=> f.key===q.decision && f.answeredQuestionId===q.id
    ? {...f,clientAnswer:{value:f.value??value,quote:entry.answer}} : f);
  const applied=JSON.stringify(next.questionAnswers?.[q.id] ?? fields.find(f=>f.key===q.decision));
  return record({...next,fields},(draft.liveHistory??[]).map(item=>item.id===entry.id?
    {...item,status:'applied',applied,prior}:item));
}

export function receiveLive(draft:Draft,review:Review,snapshot:Publication|undefined,reply:LiveReply):Draft {
  if ((draft.liveCursor??0)>=reply.seq) return draft;
  const receivedAt=Date.now();
  let next={...draft,liveCursor:reply.seq} as Draft;
  const add=(entry:Received)=>{next=record(next,[...(next.liveHistory??[]),entry]);};
  for (const [index,a] of reply.answers.entries()) {
    const question=snapshot?.payload.questions.find(q=>q.id===a.questionId);
    const answer=a.text.trim();
    const current=liveSnapshot(next,review);
    const reason=!snapshot || !question || !sameQuestion(question,current,snapshot)
      ? 'The question changed or was already answered.'
      : concern(next,review,question,answer,a.kind==='choice');
    const entry:Received={id:reply.id+'-'+index,questionId:a.questionId,decision:question?.decision??null,
      text:question?.text??'Earlier question',answer,status:'pending',reason,version:reply.version,receivedAt};
    add(entry);
    if (!reason) next=apply(next,entry,answer);
  }
  if (reply.note?.trim()) add({id:reply.id+'-note',questionId:'',decision:null,text:'Client note',answer:reply.note,status:'pending',version:reply.version,receivedAt});
  if (reply.approved) {
    const matches=snapshot && JSON.stringify(snapshot.payload)===JSON.stringify(liveSnapshot(draft,review).payload);
    add({id:reply.id+'-approval',questionId:'',decision:null,text:'Scope confirmation',answer:'Client approved version '+reply.version,
      reason:matches?undefined:'This refers to an earlier scope.',status:matches?'acknowledged':'pending',version:reply.version,receivedAt});
  }
  return next;
}

export function resolveLive(draft:Draft,id:string,action:'undo'|'keep'|'accept',value?:string):Draft {
  const history=draft.liveHistory??[];
  const entry=history.find(item=>item.id===id);
  if(!entry) return draft;
  if(action==='accept' && entry.status==='pending') return apply(draft,entry,value?.trim()??entry.answer);
  const change=(status:Received['status'],reason?:string)=>history.map(h=>h.id===id?{...h,status,reason}:h);
  if(action==='keep' && entry.status==='pending') return record(draft,change('dismissed'));
  if(action!=='undo'||entry.status!=='applied')return draft;
  const qa=draft.questionAnswers?.[entry.questionId];
  const current=qa??draft.fields.find(f=>f.key===entry.decision);
  if(JSON.stringify(current)!==entry.applied) return record(draft,change('pending','This field changed again. Your newer edit was preserved.'));
  const restored=undoDecision(draft,entry.decision,entry.questionId);
  const fields=restored.fields.map(f=>!qa&&entry.prior&&f.key===entry.decision?entry.prior:f);
  return record(syncTitle({...restored,fields}),change('undone'));
}

/** Sync owner-side Undo / Reset on a decision or question back to the matching liveHistory entry. */
export function markLiveUndone(draft: Draft, key: DecisionKey | null, questionId?: string): Draft {
  const history = draft.liveHistory ?? [];
  if (!history.length) return draft;
  let touched = false;
  const updated = history.map((h) => {
    if (h.status !== 'applied') return h;
    const match = questionId ? h.questionId === questionId : Boolean(key && h.decision === key);
    if (!match) return h;
    touched = true;
    return { ...h, status: 'undone' as const, reason: undefined };
  });
  return touched ? record(draft, updated) : draft;
}
