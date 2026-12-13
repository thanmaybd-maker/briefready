import { useState,type Dispatch } from 'react';
import type { Draft } from '../engine';
import type { AppAction } from './state';
import type { Received } from './liveMerge';

function Answer({row,draft,dispatch}:{row:Received;draft:Draft;dispatch:Dispatch<AppAction>}) {
  const [text,setText]=useState(row.answer);
  const isPending=row.status==='pending';
  const eligible=draft.questions.some(q=>q.id===row.questionId && q.decision===row.decision);
  const act=(operation:'accept'|'keep'|'undo')=>dispatch({type:'RESOLVE_LIVE',id:row.id,operation,value:text});
  return <li className="reply-entry">
    <div><strong>{row.text}</strong> <span className="live-state">{isPending?'Review required':row.status}</span></div>
    <q>{row.answer}</q>
    {row.reason && <p>{row.reason}</p>}
    {isPending && <div className="live-actions">
      {eligible && <><input aria-label={'Answer for '+row.text} className="field-input" value={text} onChange={event=>setText(event.target.value)}/>
        <button type="button" className="btn btn--secondary" disabled={!text.trim()} onClick={()=>act('accept')}>Apply answer</button></>}
      <button type="button" className="btn btn--quiet" onClick={()=>act('keep')}>{eligible?'Keep my answer':'Dismiss'}</button>
    </div>}
    {row.status==='applied' && <button type="button" className="btn btn--link" onClick={()=>act('undo')}>Undo answer</button>}
  </li>;
}
export function LiveInbox({draft,dispatch}:{draft:Draft;dispatch:Dispatch<AppAction>}) {
  const rows=draft.liveHistory??[];
  if(!rows.length)return null;
  const pending=rows.filter(r=>r.status==='pending').length;
  return <details className="live-inbox" key={rows.length} open={pending>0}>
    <summary><span role="status">Client replies · {rows.filter(r=>r.status==='applied').length} applied · {pending} to review</span></summary>
    <ul>{rows.slice().reverse().map(row=><Answer row={row} draft={draft} dispatch={dispatch} key={row.id}/>)}</ul>
  </details>;
}
