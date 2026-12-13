import { expect, it } from 'vitest';
import { analyze, createDraft, editField } from '../engine';
import { liveSnapshot, receiveLive, resolveLive } from './liveMerge';
const review = analyze('Build a website with a contact page for my shop.');
const base = createDraft(review);
const draft = { ...base, questions: (['acceptance','deadline'] as const).map(key => ({
 id: 'q-'+key, decision:key, original:key, text:key === 'acceptance' ? 'Who signs off?' : 'When is launch?', tier:null,included:true,added:false,edited:false
})) };
const snapshot = liveSnapshot(draft,review);
const reply = {id:'abc123',version:1,seq:1,answers:[
 {questionId:'q-acceptance',kind:'text' as const,text:'Priya'},
 {questionId:'q-deadline',kind:'text' as const,text:'19 March'}
]};
it('merges independent unchanged questions, keeps changed answers for review and supports scoped Undo',()=>{
 const newer=editField(draft,'deadline','22 March');
 const next=receiveLive(newer,review,snapshot,reply);
 expect(next.fields.find(f=>f.key==='acceptance')?.value).toContain('Priya');
 expect(next.pendingReplyConflicts?.[0]?.text).toContain('19 March');
 expect(next.fields.find(f=>f.key==='deadline')?.value).toBe('22 March');
 const edited=editField(next,'budget','₹25K');
 const undone=resolveLive(edited,next.liveHistory![0]!.id,'undo');
 expect(undone.fields.find(f=>f.key==='budget')?.value).toBe('₹25K');
 expect(undone.fields.find(f=>f.key==='acceptance')?.value).not.toBe('Priya');
 expect(receiveLive(undone,review,snapshot,reply)).toBe(undone);
});
it('rejects a changed question with a reused id, an ambiguous answer and a second reply',()=>{
 const updated={...draft,questions:draft.questions.map(q=>q.decision==='acceptance'?{...q,text:'Who owns the company?'}:q)};
 const pending=receiveLive(updated,review,snapshot,{...reply,answers:[reply.answers[0]!,{...reply.answers[1]!,text:'Maybe next week'}]});
 expect(pending.pendingReplyConflicts).toHaveLength(2);
 const merged=receiveLive(draft,review,snapshot,reply);
 const duplicate=receiveLive(merged,review,snapshot,{...reply,seq:2,id:'abc124'});
 expect(duplicate.pendingReplyConflicts).toHaveLength(2);
});
