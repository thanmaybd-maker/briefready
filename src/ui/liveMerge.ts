import { NON_COMMITTING_ANSWER_RE, saveReviewAnswer, type DecisionKey, type Draft, type Review } from '../engine';
import { replyMeaning } from '../engine/options';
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

function concern(draft:Draft, review:Review, q:ClientShareQuestion, value:string, choice:boolean):string|undefined {
  if (choice && !q.options.includes(value)) return 'This option was not offered.';
  if (!value || NON_COMMITTING_ANSWER_RE.test(value) || replyMeaning(value)!=='answer'
    || /\?|(?:^|\s)(?:maybe|unsure|not sure|possibly|either|or|depends|tbd|tbc|probably|unknown|not decided|not yet|i think|might|perhaps|later)(?:\s|$|[,.!])/i.test(value))
    return 'The answer needs clarification.';
  if (q.decision && review.findings.some(f => f.decision === q.decision && !f.dismissed && !f.supersededBy && (f.kind === 'conflict' || f.kind === 'tension'))) return 'There is conflicting evidence.';
  if (q.decision!=='exclusions' && !respectsExclusions(value,review,'',draft)) return 'Check the existing exclusions.';
  if (choice) return;
  if (q.decision==='budget' && !/^(?:₹|\$|€|£|inr|usd|rs\.?)?\s*[\d,.]+\s*(?:k|lakh[s]?|inr|usd)?$/i.test(value)) return 'Verify the budget.';
  if (q.decision==='deadline' && !/^(?:[0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{1,4}|(?:by )?\d\d?(?:st|nd|rd|th)?\s+[a-z]{3,9}(?:,? \d{4})?|[a-z]{3,9} \d\d?(?:,? \d{4})?)$/i.test(value)) return 'Verify the launch date.';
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
