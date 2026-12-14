import { useEffect, useId, useMemo, useRef, useState, type Dispatch } from 'react';
import { cloudAvailable, fetchAdditions, type CloudAddition, type CloudConflict } from '../ai/cloud';
import type { Draft, Review } from '../engine';
import { dismissalSignature, editTarget, suggestEdits, type AiEditAction, type AiEditState, type AiSuggestion } from './aiEdits';
import type { Readiness } from './useReadiness';
import './intelligentEdits.css';

export interface Refinement {
  seq: number;
  additions?: { seq: number; items: CloudAddition[] };
  cloudConflicts?: { seq: number; items: CloudConflict[] };
  additionsBusy: boolean;
  unavailable?: boolean;
}

interface Run extends Refinement {
  request: string;
  baseline: Draft;
}

/** Mounted on the owner page, outside tab panels. Only a new review or an explicit
 * cloud action starts a request. Changes to the draft invalidate affected results. */
export function useRefinement(review: Review | null, draft: Draft | null, seq: number, enabled: boolean, settled = true): Refinement {
  const [result, setResult] = useState<Run | null>(null);
  const current = useRef({ review, draft });
  current.current = { review, draft };
  const request = review?.request;
  const ready = Boolean(enabled && settled && draft && request);
  useEffect(() => {
    const { review: source, draft: baseline } = current.current;
    if (!ready || !source || !baseline) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    const signal = controller.signal;
    const run = { seq, request: source.request, baseline };
    setResult({ ...run, additionsBusy: true });
    void (async () => {
      try {
        const available = await cloudAvailable();
        if (signal.aborted) return;
        if (!available) {
          setResult({ ...run, additionsBusy: false, unavailable: true });
          return;
        }
        const context = source.findings.filter(f => !f.dismissed && !f.supersededBy && f.kind !== 'missing')
          .map(f => f.decision + ' · ' + f.value).join('\n').slice(0, 4_000);
        let conflicts: CloudConflict[] = [];
        const additions = await fetchAdditions(source.request, context, signal, undefined, { review: source, draft: baseline },
          items => { conflicts = items; });
        if (signal.aborted) return;
        setResult({ ...run, additionsBusy: false, additions: { seq, items: additions }, cloudConflicts: { seq, items: conflicts } });
      } catch {
        if (!signal.aborted) setResult({ ...run, additionsBusy: false, unavailable: true });
      }
    })();
    return () => controller.abort();
  }, [ready, seq, request]);

  return useMemo(() => {
    if (!ready || !draft || !result || result.seq !== seq || result.request !== request) return { seq, additionsBusy: false };
    const unchanged = ({ decision }: CloudAddition | CloudConflict) =>
      editTarget(draft, decision) === editTarget(result.baseline, decision);
    return {
      seq, additionsBusy: result.additionsBusy, unavailable: result.unavailable,
      additions: { seq, items: result.additions?.items.filter(unchanged) ?? [] },
      cloudConflicts: { seq, items: result.cloudConflicts?.items.filter(unchanged) ?? [] },
    };
  }, [draft, ready, request, result, seq]);
}

export function CloudControl({ enabled, onChange, readiness }: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  readiness?: Readiness;
}) {
  const info = useId();
  const unavailable = readiness?.offline ||
    (readiness?.cloud.state === 'done' && !readiness.cloud.result?.gateway);
  return (
    <div className="cloud-control">
      <label>
        <input type="checkbox" checked={enabled} onChange={e => onChange(e.currentTarget.checked)}
          aria-label="Cloud refinement" aria-describedby={info} />
        Cloud refinement {enabled ? 'on' : 'off'}
      </label>
      <details>
        <summary>What gets shared</summary>
        <p id={info}>Cloud AI can receive the full request, relevant brief details and questions. Providers may retain prompts.
          Turn this off for local review. Health checks use sample text. Restored drafts and replies stay local until you enable cloud help.</p>
      </details>
      {enabled && unavailable ? <small>Cloud unavailable. You can keep working locally.</small> : null}
    </div>
  );
}

interface EditProps {
  area: 'brief' | 'checklist' | 'spotted';
  review: Review;
  draft: Draft;
  dispatch: Dispatch<AiEditAction>;
  edits?: AiEditState;
  refinement?: Refinement;
}

export function IntelligentEdits(props: EditProps) {
  return <Preview key={props.refinement?.seq ?? props.review.request} {...props} />;
}

function Preview({ area, draft, review, dispatch, edits, refinement }: EditProps) {
  const [selected, setSelected] = useState<AiSuggestion[]>([]);
  const [localDismissed, setLocalDismissed] = useState<Record<string, string>>({});
  const [opened, setOpened] = useState(area === 'spotted');
  const all = useMemo(() => suggestEdits(review, draft, refinement?.additions?.items), [review, draft, refinement?.additions]);
  const sharedDismissed = edits?.dismissed;
  useEffect(() => {
    if (!sharedDismissed) setLocalDismissed({});
  }, [sharedDismissed]);
  const isDismissed = (item: AiSuggestion) => {
    const sig = dismissalSignature(item);
    return (sharedDismissed ? sharedDismissed[item.id] === sig : false) || localDismissed[item.id] === sig;
  };
  const visible = all.filter(item => !isDismissed(item));
  const dismissedCount = all.length - visible.length;
  const stale = selected.some(item => !visible.some(candidate => JSON.stringify(candidate) === JSON.stringify(item)));
  const apply = (items: AiSuggestion[]) => {
    dispatch({ type: 'APPLY_AI_EDITS', selected: items, seq: refinement?.seq });
    setSelected([]);
  };
  const heading = useId();
  const panel = useId();
  const spotted = area === 'spotted';
  if (spotted && !all.length && !edits?.message && !edits?.group && !selected.length && !refinement?.unavailable) return null;
  return (
    <section className="intelligent-edits" aria-labelledby={heading}>
      <div className="intelligent-edits__head">
        {spotted ? <h3 className="brief-block__title" id={heading}>Also spotted</h3> : null}
        <button type="button" className="btn btn--secondary" id={spotted ? undefined : heading}
          aria-expanded={opened} aria-controls={panel} onClick={() => setOpened(x => !x)}>
          {opened ? 'Hide suggestions' : 'Edit with AI'}{visible.length > 0 ? ' · ' + visible.length : ''}
        </button>
      </div>
      {edits?.message || edits?.group ? <div className="intelligent-edits__head"><span role="status">{edits.message}</span>
        {edits.group ? <button type="button" className="btn btn--link" onClick={() => {
          dispatch({ type: 'UNDO_AI_EDITS' });
          setSelected([]);
        }}>Undo selected edits</button> : null}</div> : null}
      <div id={panel} hidden={!opened}>
        {refinement?.unavailable ? <p className="intelligent-edits__help">Cloud refinement unavailable. Local review is still active.</p> : null}
        {refinement?.additionsBusy ? <p className="intelligent-edits__help" role="status">Checking for more details…</p> : null}
        {stale ? <div role="alert">The draft changed. Review the updated suggestions before applying.
          <button type="button" className="btn btn--link" onClick={() => setSelected([])}>Review again</button>
        </div> : null}
        {visible.length ? <p className="intelligent-edits__help">Choose changes to preview and apply privately. Your original request stays intact.</p>
          : <p className="intelligent-edits__help">No more supported changes. You can still edit manually.</p>}
        {visible.map(item => {
          const checked = selected.some(s => s.id === item.id);
          const deselect = () => setSelected(s => s.filter(x => x.id !== item.id));
          return (
            <article className="intelligent-edits__item" key={item.id}>
              <label>
                <input type="checkbox" checked={checked} aria-label={'Select ' + item.proposed}
                  onChange={() => checked ? deselect() : setSelected(s => [...s, item])} />
                <strong>{item.affects}</strong>
              </label>
              <dl>
                <div><dt>Current</dt><dd>{item.current}</dd></div>
                <div><dt>Proposed</dt><dd>{item.proposed}</dd></div>
              </dl>
              <p>{item.reason}</p>
              {item.quote ? <q>{item.quote}</q> : null}
              <div className="intelligent-edits__head">
                <small>{item.source}</small>
                {item.change.type === 'addition' ? <button type="button" className="btn btn--link" disabled={stale}
                  onClick={() => apply([item])}>Add<span className="visually-hidden"> {item.proposed}</span></button> : null}
                <button type="button" className="btn btn--quiet" onClick={() => {
                  const sig = dismissalSignature(item);
                  setLocalDismissed(d => ({ ...d, [item.id]: sig }));
                  dispatch({ type: 'DISMISS_AI_EDIT', item });
                  deselect();
                }}>Not needed<span className="visually-hidden"> {item.proposed}</span></button>
              </div>
            </article>
          );
        })}
        <div className="intelligent-edits__head">
          {visible.length ? <button type="button" className="btn btn--primary" disabled={!selected.length || stale}
            onClick={() => apply(selected)}>Apply selected</button> : null}
          {dismissedCount > 0 ? <button type="button" className="btn btn--link" onClick={() => {
            setLocalDismissed({});
            dispatch({ type: 'SHOW_DISMISSED_AI_EDITS' });
          }}>Show dismissed</button> : null}
        </div>
      </div>
    </section>
  );
}
