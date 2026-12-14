import { CloudControl, IntelligentEdits, useRefinement, type Refinement } from './IntelligentEdits';
import type { AiEditState } from './aiEdits';
import type { LiveSession } from './useLiveOwner';
import { decidedCount, stillOpenPointCount } from './changes';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type ReactNode } from 'react';
import { briefPlainText, briefPrompt, DECISIONS, fileName, isClarification, isSettledLaunchField, launchFieldValue, NON_COMMITTING_ANSWER_RE, reviewPackMarkdown, saveReviewAnswer, laterEntries, scopeOf, settledLaunchCount, splitLaunchField, type ChecklistKind, type DecisionKey, type Draft, type DraftQuestion, type Review } from '../engine';
import { cloudAvailable, fetchSuggestions } from '../ai/cloud';
import { proposalAllowed } from '../ai/proposal-audit';
import { aiEvidenceVerdict } from '../engine/policy';
import { copyText } from '../utils/clipboard';
import { downloadTextFile } from '../utils/download';
import { prefersReducedMotion } from '../utils/motion';
import type { StoredAnsweredQuestion, StoredAppliedReply } from '../utils/storage';
import { AiHandoffMenu } from './AiHandoffMenu';
import { betterHomeFor, fieldPresets, fitsClient, isContradictingExclusion, localSuggestions, PLACEHOLDER_RE } from './guide';
import { decidable, decidedTag, decideOpenPoints, excludedText, respectsExclusions, STAGE_LABEL, type DecidedItem, type DecideStage } from './decide';
import { DownloadGlyph, ExportIconCluster, type ExportIconKind } from './ExportIcons';
import { AskPage, ChangesPage, Stepper } from './ReviewSteps';
import { ScopeHistory } from './ScopeHistory';
import type { AppAction, GuideState } from './state';
import type { LocalAiState } from './useLocalAi';
import type { Readiness } from './useReadiness';
import { explainDecisionChoice, summarizeEngineStack } from './whyChosen';

const TITLE: Record<string, string> = Object.fromEntries(DECISIONS.map((d) => [d.key, d.title]));
const KEY_OF_KIND: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
};
const normText = (s: string) => s.trim().toLowerCase();
/** The heading for an open point. A clause no field could take has only a fallback field, so it says so. */
const pointTitle = (q: DraftQuestion) => (isClarification(q) ? 'To clarify' : TITLE[q.decision ?? 'features']);
/** Brief order: what to build first, the money and dates after, what is ruled out last. */
const ORDER: DecisionKey[] = ['deliverable', 'features', 'pages', 'content', 'assets', 'integrations', 'platform', 'hosting', 'deadline', 'budget', 'acceptance', 'exclusions'];

export interface PendingInlineEdit {
  label: string;
  detail: string;
}

export interface PendingEditControl {
  commitAction: () => AppAction | null;
  discard: () => void;
  focus: () => void;
}

interface Props {
  view: 'review' | 'guide' | 'changes' | 'ask';
  review: Review;
  draft: Draft;
  guide: GuideState | null;
  reviewSeq: number;
  projectId?: string;
  isStale?: boolean;
  finishedReview?: boolean;
  replyChangedDecisions?: DecisionKey[];
  answeredQuestionIds?: string[];
  answeredQuestions?: StoredAnsweredQuestion[];
  hasAppliedReplies?: boolean;
  appliedReplies?: StoredAppliedReply[];
  onPrintScope?: (overrideDraft?: Draft) => void;
  onPreviewClientReply?: (replyText: string) => void;
  onFinishReview?: () => void;
  onPendingEditChange?: (edit: PendingInlineEdit | null) => void;
  pendingEditControlRef?: MutableRefObject<PendingEditControl | null>;
  onRequestGoStep?: (step: 'review' | 'changes' | 'ask') => void;
  onGuardExport?: (run: (overrideDraft?: Draft) => void, actionLabel: string) => void;
  edits?: AiEditState;
  refinement?: Refinement;
  live?: LiveSession;
  issueSummary?: ReactNode;
  dispatch: Dispatch<AppAction>;
  localAi: LocalAiState;
  readiness?: Readiness;
  /** True once the local models finished (or had their fair wait), so the cloud refinement can start. */
  settled: boolean;
  cloudAllowed?: boolean;
  onSetCloudConsent?: (enabled: boolean) => void;
  onEditRequest: () => void;
}

/**
 * Whether the AI gateway answers, decided at the moment of the click: a click that lands before the
 * page's availability check has finished waits for it (at most 4 s) instead of skipping the AI.
 */
async function cloudNow(known: boolean): Promise<boolean> {
  if (known) return true;
  return cloudAvailable();
}

// A pending decision belongs to exactly one rendered draft. Abort on edits, skipped
// questions and navigation, even when the underlying provider ignores cancellation.
function useDecisionTask(_review: Review, draft: Draft, reviewSeq: number, cloudAllowed: boolean, guide?: GuideState) {
  const owner = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const draftSig = JSON.stringify([
    draft.fields.map((f) => [f.key, f.value, f.edited, f.answeredInReview, f.customWording]),
    draft.questions.map((q) => [q.id, q.included, q.text, q.decision]),
    draft.questionAnswers ?? null,
    draft.removedChecklist ?? null,
  ]);
  const guideSig = guide
    ? JSON.stringify([guide.order, guide.index, guide.answers, guide.targets])
    : '';
  useLayoutEffect(() => {
    setPending(null);
    return () => {
      owner.current?.abort();
      owner.current = null;
    };
  }, [draftSig, reviewSeq, cloudAllowed, guideSig]);
  const run = async (id: string, work: (signal: AbortSignal) => Promise<void>) => {
    if (owner.current) return;
    const task = new AbortController();
    owner.current = task;
    setPending(id);
    try {
      await work(task.signal);
    } finally {
      if (owner.current === task) {
        owner.current = null;
        setPending(null);
      }
    }
  };
  return { pending, run };
}

function useCloudEnabled(active = true): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void cloudAvailable().then((ok) => { if (live) setEnabled(ok); });
    return () => { live = false; };
  }, [active]);
  return enabled;
}

/** "I have photos" reads as the client talking; a brief says "Client has photos". */
export function clientVoice(text: string): string {
  const t = text.trim();
  const swaps: [RegExp, string][] = [
    [/^(?:i|we)\s+(?:already\s+)?have\b/i, 'Client has'],
    [/^(?:i|we)\s+(?:will|['’]ll)\b|^(?:i|we)['’]ll\b/i, 'Client will'],
    [/^(?:i\s+am|i['’]m|we\s+are|we['’]re)\b/i, 'Client is'],
    [/^(?:i|we)\s+can\b/i, 'Client can'],
    [/^(?:i|we)\s+(?:need|want)\b/i, 'Client needs'],
  ];
  for (const [re, to] of swaps) {
    if (re.test(t)) return t.replace(re, to).replace(/\b(?:my|our)\b/gi, 'their');
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}


/** Suggestions that survive the check against the client's own words, rewritten in the brief's voice. */
function checkedSuggestions(review: Review, draft: Draft, options: string[], decision: DecisionKey): string[] {
  const excluded = excludedText(review, draft);
  return options.map((o) => fitsClient(o, review.request, excluded, decision)).filter((o): o is string => Boolean(o));
}


function CopyButton({ label, text, primary, disabled, iconKind, onCopyClick }: { label: string; text: () => string; primary?: boolean; disabled?: boolean; iconKind?: ExportIconKind; onCopyClick?: () => void }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [manualText, setManualText] = useState('');
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state === 'manual') areaRef.current?.select();
    if (state !== 'copied') return;
    const t = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(t);
  }, [state]);
  return (
    <span className="copy-btn">
      <button
        type="button"
        className={`btn ${primary ? 'btn--primary' : 'btn--secondary'}${iconKind ? ' btn--with-icons' : ''}`}
        disabled={disabled}
        data-done={state === 'copied' ? 'true' : undefined}
        onClick={async () => {
          const value = text();
          const result = await copyText(value);
          if (result === 'copied') onCopyClick?.();
          setManualText(value);
          setState(result);
        }}
      >
        <span>{state === 'copied' ? 'Copied' : label}</span>
        {iconKind ? <ExportIconCluster kind={iconKind} /> : null}
      </button>
      {state === 'manual' ? (() => {
        const manualId = `manual-${label.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'copy'}`;
        return (
          <span className="copy-btn__manual">
            <label htmlFor={manualId}>Copy this text yourself (Ctrl+C):</label>
            <textarea id={manualId} ref={areaRef} readOnly value={manualText} rows={6} />
          </span>
        );
      })() : null}
    </span>
  );
}

export function GuidedReview(props: Props) {
  if (props.view === 'guide' && props.guide) return <GuideStep {...props} guide={props.guide} />;
  if (props.view === 'changes') {
    return (
      <ChangesPage finished={props.finishedReview}
        draft={props.draft}
        review={props.review}
        appliedReplies={props.appliedReplies}
        issueSummary={props.issueSummary}
        dispatch={props.dispatch}
      />
    );
  }
  if (props.view === 'ask') {
    return (
      <AskPage live={props.live} finished={props.finishedReview}
        draft={props.draft}
        review={props.review}
        projectId={props.projectId}
        issueSummary={props.issueSummary}
        dispatch={props.dispatch}
        answeredQuestionIds={props.answeredQuestionIds}
        answeredQuestions={props.answeredQuestions}
        hasAppliedReplies={props.hasAppliedReplies}
        onPrintScope={props.onPrintScope}
        onPreviewClientReply={props.onPreviewClientReply}
        onFinishReview={props.onFinishReview}
      />
    );
  }
  return <BriefPage {...props} />;
}

/* ---------- The brief: one page, plain words ---------- */

interface Row {
  text: string;
  quote?: string;
  findingId?: string;
  checklistId?: string;
  /** The guided-review answer (the AI's or the person's), as opposed to something the client said. */
  answer?: boolean;
  /** Separate manual custom wording added by the person. */
  custom?: boolean;
}

function BriefPage({
  review,
  draft,
  reviewSeq,
  isStale = false,
  finishedReview = false,
  replyChangedDecisions = [],
  appliedReplies = [],
  onPrintScope,
  onFinishReview,
  onPendingEditChange,
  pendingEditControlRef,
  onRequestGoStep,
  onGuardExport,
  edits,
  refinement,
  issueSummary,
  dispatch,
  localAi,
  readiness,
  settled,
  cloudAllowed = false,
  onSetCloudConsent,
  onEditRequest,
}: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const finishHeadingRef = useRef<HTMLHeadingElement>(null);
  const refinementResolved = Boolean(refinement && (refinement.unavailable || refinement.additions || refinement.cloudConflicts));
  const probedCloud = useCloudEnabled(settled && !refinementResolved);
  const cloud = refinementResolved ? Boolean(!refinement?.unavailable && (refinement?.additions || refinement?.cloudConflicts)) : probedCloud;
  const cloudPermitted = cloud && cloudAllowed;
  const fallbackRefinement = useRefinement(review,draft,reviewSeq,!refinement && cloudAllowed,settled);
  const actualRefinement = refinement ?? fallbackRefinement;
  const {cloudConflicts,additionsBusy}=actualRefinement;
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<{ key: DecisionKey; text: string; initialText: string } | null>(null);
  const [editingQa, setEditingQa] = useState<{ id: string; text: string; initialText: string } | null>(null);
  const [customDraft, setCustomDraft] = useState('');
  const { pending, run } = useDecisionTask(review, draft, reviewSeq, cloudAllowed);
  const decidingAll = pending === 'all';
  const allowed = useMemo(() => proposalAllowed(review, draft), [review, draft]);
  const [stage, setStage] = useState<DecideStage | null>(null);
  const [decidedNote, setDecidedNote] = useState<string | null>(null);
  const [mdDownloaded, setMdDownloaded] = useState(false);
  const [handoffStatus, setHandoffStatus] = useState<string | null>(null);
  const [handoffManual, setHandoffManual] = useState<string | null>(null);

  useEffect(() => {
    if (finishedReview) finishHeadingRef.current?.focus({ preventScroll: false });
    else {
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && !/jsdom/i.test(navigator.userAgent)) {
        window.scrollTo(0, 0);
      }
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [reviewSeq, finishedReview]);

  const excluded = useMemo(() => excludedText(review, draft), [review, draft]);
  const reviewChecklistById = useMemo(
    () => new Map(review.checklist.map((c) => [c.id, c] as const)),
    [review.checklist],
  );
  const findingsById = useMemo(
    () => new Map(review.findings.map((f) => [f.id, f] as const)),
    [review.findings],
  );
  const excludedItemsNorm = useMemo(() => {
    const exField = draft.fields.find((f) => f.key === 'exclusions');
    const activeExcl = exField ? splitLaunchField(draft, exField, review).confirmed : '';
    return new Set([
      ...draft.checklist
        .filter((c) => !c.open && c.kind === 'exclusion')
        .map((c) => normText(c.text.replace(/^Not included:\s*/i, ''))),
      ...activeExcl
        .split(/\s*;\s*/)
        .map((s) => normText(s.replace(/^Not included:\s*/i, '')))
        .filter(Boolean),
    ]);
  }, [draft, review]);
  const decided = useMemo(() => ORDER.map((key) => {
    const field = draft.fields.find((f) => f.key === key);
    const itemsForKey = draft.checklist.filter((c) => !c.open && KEY_OF_KIND[c.kind] === key);
    const movedToLater = itemsForKey.filter((c) => c.movedByPerson && scopeOf(c) === 'later');
    const extraLaunch = itemsForKey.filter((c) => (c.movedByPerson || c.added) && scopeOf(c) === 'launch' && c.text.trim());
    const rawVal = field?.value?.trim() ?? '';
    const hasUsableVal = Boolean(rawVal) && !NON_COMMITTING_ANSWER_RE.test(rawVal);
    if (!field || (!hasUsableVal && extraLaunch.length === 0)) return null;

    const movedToLaterNorms = new Set<string>();
    const movedToLaterFindingIds = new Set<string>();
    for (const c of movedToLater) {
      movedToLaterNorms.add(normText(c.text));
      movedToLaterNorms.add(normText(c.original));
      movedToLaterNorms.add(normText(clientVoice(c.text)));
      movedToLaterNorms.add(normText(clientVoice(c.original)));
      for (const fid of reviewChecklistById.get(c.id)?.findingIds ?? []) {
        movedToLaterFindingIds.add(fid);
      }
    }
    const removedForKey = new Set<string>();
    for (const r of draft.removedChecklist ?? []) {
      if (KEY_OF_KIND[r.kind] !== key) continue;
      removedForKey.add(normText(r.text));
      removedForKey.add(normText(r.original));
      removedForKey.add(normText(clientVoice(r.text)));
      removedForKey.add(normText(clientVoice(r.original)));
    }
    const isPhaseable = key === 'deliverable' || key === 'pages' || key === 'features' || key === 'integrations';
    const editedMap = new Map<string, string>();
    for (const c of itemsForKey) {
      if (scopeOf(c) !== 'launch' || !c.edited) continue;
      const origClean = c.original.replace(/^Not included:\s*/i, '').trim();
      const textClean = c.text.replace(/^Not included:\s*/i, '').trim();
      if (normText(origClean) !== normText(textClean)) {
        editedMap.set(normText(origClean), textClean);
        editedMap.set(normText(clientVoice(origClean)), clientVoice(textClean));
      }
    }

    const confirmedRows = (): Row[] => review.findings
      .filter((f) =>
        f.decision === key &&
        !f.dismissed &&
        !f.supersededBy &&
        (f.label === 'confirmed' || f.userConfirmed) &&
        f.kind !== 'missing' &&
        !(isPhaseable && f.relation?.phase === 'later') &&
        !((f.abstainedCategory || f.tentativeFiling) && !f.userConfirmed),
      )
      .filter((f) => {
        const n = normText(f.value);
        const vn = normText(clientVoice(f.value));
        if (movedToLaterFindingIds.has(f.id) || movedToLaterNorms.has(n) || movedToLaterNorms.has(vn)) return false;
        if (removedForKey.has(n) || removedForKey.has(vn)) return false;
        if (key !== 'exclusions' && (excludedItemsNorm.has(n) || excludedItemsNorm.has(vn))) return false;
        return true;
      })
      .map((f) => ({ text: clientVoice(f.value), quote: f.spans[0]?.text, findingId: f.id }));

    // Peel off separate manual custom wording regardless of semicolon position.
    let baseValue = hasUsableVal ? (field.value ?? '') : '';
    let customRow: Row | null = null;
    if (field.customWording?.trim()) {
      const cw = field.customWording.trim();
      const cwParts = cw.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
      const cwSet = new Set(cwParts.map(normText));
      if (normText(baseValue) === normText(cw)) {
        baseValue = '';
        customRow = { text: cw, custom: true };
      } else {
        const allParts = baseValue.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
        const remainingParts = allParts.filter((p) => !cwSet.has(normText(p)));
        if (remainingParts.length < allParts.length) {
          baseValue = remainingParts.join('; ');
          customRow = { text: cw, custom: true };
        }
      }
    }
    let rows: Row[];
    if (!baseValue.trim()) {
      rows = [];
    } else if (field.answeredInReview) {
      // What the client confirmed stays, with its quote; layered AI picks, manual edits, and answers each stay visible.
      const answer = field.reviewAnswer ?? baseValue;
      const suffix = `; ${answer}`;
      if (baseValue === answer) {
        rows = [{ text: answer, answer: true }];
      } else if (baseValue.endsWith(suffix)) {
        const before = baseValue.slice(0, -suffix.length).trim();
        const confirmed = before === field.original?.trim() ? confirmedRows() : [];
        rows = [...(confirmed.length ? confirmed : before.split(/\s*;\s*/).filter(Boolean).map((text) => ({ text }))), { text: answer, answer: true }];
      } else {
        const baseParts = baseValue.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
        const basePartNorms = new Set(baseParts.map(normText));
        const confirmed = confirmedRows().filter((r) => basePartNorms.has(normText(r.text)));
        const coveredNorms = new Set(confirmed.map((r) => normText(r.text)));
        const layered = baseParts
          .filter((p) => !coveredNorms.has(normText(p)))
          .map((text) => ({ text, answer: true }));
        rows = [...confirmed, ...layered];
        if (!rows.length) rows = [{ text: baseValue }];
      }
    } else if (field.edited && baseValue !== field.original?.trim()) {
      rows = baseValue.split(/\s*;\s*/).filter(Boolean).map((text) => ({ text }));
    } else {
      rows = confirmedRows();
      if (!rows.length) rows = [{ text: baseValue }];
    }

    if (editedMap.size > 0) {
      rows = rows.map((r) => {
        const repl = editedMap.get(normText(r.text));
        return repl ? { ...r, text: repl } : r;
      });
    }

    rows = rows.filter((r) => {
      const t = r.text.trim();
      if (!t || NON_COMMITTING_ANSWER_RE.test(t)) return false;
      const n = normText(t);
      if (movedToLaterNorms.has(n) || removedForKey.has(n)) return false;
      if (key !== 'exclusions' && excludedItemsNorm.has(n)) return false;
      return true;
    });

    for (const c of extraLaunch) {
      const textNorm = normText(c.text);
      const voiceNorm = normText(clientVoice(c.text));
      const origNorm = normText(c.original);
      const alreadyPresent = rows.some((r) => {
        const rn = normText(r.text);
        return rn === textNorm || rn === voiceNorm || rn === origNorm;
      });
      if (!alreadyPresent) {
        const fId = reviewChecklistById.get(c.id)?.findingIds[0];
        const quote = fId ? findingsById.get(fId)?.spans[0]?.text : undefined;
        rows.push({ text: clientVoice(c.text), quote, findingId: fId, checklistId: c.id });
      }
    }

    const launchItems = itemsForKey.filter((c) => scopeOf(c) === 'launch');
    const claimed = new Set<string>(rows.map((r) => r.checklistId).filter((id): id is string => Boolean(id)));
    rows = rows.map((r) => {
      if (r.checklistId || r.custom) return r;
      const match =
        (r.findingId
          ? launchItems.find((c) => !claimed.has(c.id) && (reviewChecklistById.get(c.id)?.findingIds.includes(r.findingId!) ?? false))
          : undefined)
        ?? launchItems.find((c) => {
          if (claimed.has(c.id)) return false;
          const rn = normText(r.text);
          return (
            normText(c.text) === rn ||
            normText(clientVoice(c.text)) === rn ||
            normText(c.original) === rn ||
            normText(clientVoice(c.original)) === rn
          );
        });
      if (match) {
        claimed.add(match.id);
        return { ...r, checklistId: match.id };
      }
      return r;
    });

    if (customRow) rows = [...rows, customRow];
    if (!rows.length) return null;
    return { key, field, rows };
  }).filter((x): x is NonNullable<typeof x> => x !== null), [draft, review, reviewChecklistById, findingsById, excludedItemsNorm]);

  const questionAnswerRows = useMemo(
    () =>
      Object.entries(draft.questionAnswers ?? {}).filter(
        ([, qa]) => qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
      ),
    [draft.questionAnswers],
  );

  const laterByKey = useMemo(() => {
    // One canonical later list (engine `laterEntries`), so this view, the Brief and every export agree.
    const out = new Map<DecisionKey, { value: string; quote?: string; checklistId?: string }[]>();
    const claimedChecklist = new Set<string>();
    const laterChecklist = draft.checklist.filter((c) => !c.open && scopeOf(c) === 'later');
    for (const l of laterEntries(draft, review)) {
      const quote = l.findingIds[0] ? findingsById.get(l.findingIds[0])?.spans[0]?.text : undefined;
      const valNorm = normText(l.value);
      const match = laterChecklist.find(
        (c) =>
          !claimedChecklist.has(c.id) &&
          KEY_OF_KIND[c.kind] === l.key &&
          (normText(c.text) === valNorm ||
            normText(c.original) === valNorm ||
            l.findingIds.some((fid) => reviewChecklistById.get(c.id)?.findingIds.includes(fid))),
      );
      if (match) claimedChecklist.add(match.id);
      out.set(l.key, [...(out.get(l.key) ?? []), { value: l.value, quote, checklistId: match?.id }]);
    }
    return out;
  }, [draft, review, findingsById, reviewChecklistById]);

  const laterOnlyKeys = useMemo(
    () => ORDER.filter((key) => !decided.some((d) => d.key === key) && (laterByKey.get(key)?.length ?? 0) > 0),
    [decided, laterByKey],
  );

  const open = draft.questions.filter((q) => q.included && q.text.trim());
  // A suggestion whose quote overlaps something already confirmed repeats it (often with invented detail), so it is not shown.
  const confirmedSpans = review.findings
    .filter((f) => (f.label === 'confirmed' || f.userConfirmed) && !f.dismissed && !f.supersededBy && f.kind !== 'missing')
    .flatMap((f) => f.spans.filter((sp) => sp.doc === 'request'));
  const covered = (start: number, end: number) => confirmedSpans.some((sp) => sp.start < end && sp.end > start);
  // Every AI proposal, local or cloud, passes the same evidence check the rules use (src/engine/policy.ts):
  // a hedge, a question, background or someone else's idea is never offered as a requirement.
  // Nothing the client ruled out is offered back as something to add ("No blog" hides a found blog).
  const aiFound = review.findings.filter((f) => f.source === 'ai' && !f.dismissed && !f.userConfirmed && f.kind !== 'missing'
    && f.kind !== 'conflict' && f.kind !== 'tension' && f.kind !== 'hedge' && f.kind !== 'exclusion'
    && (respectsExclusions(f.value, review, '', draft) && allowed({ text: f.value, decision: f.decision }))
    && !f.spans.some((sp) => covered(sp.start, sp.end))
    && f.spans.every((sp) => aiEvidenceVerdict(review, sp.start, sp.end, f.decision) === 'ok'));
  const visibleCloudConflicts = cloudPermitted && cloudConflicts && cloudConflicts.seq === reviewSeq
    ? cloudConflicts.items.filter((c) => !hidden[`conflict:${c.quoteA}|${c.quoteB}`])
    : [];
  const checking = localAi.phase === 'loading' || localAi.phase === 'checking' || additionsBusy;

  const decideOne = (q: DraftQuestion) => run(q.id, async (signal) => {
    const useCloud = cloudAllowed ? await cloudNow(cloud) : false;
    if (signal.aborted) return;
    const [item] = await decideOpenPoints(review, [q], { cloud: useCloud, draft, signal });
    if (item && !signal.aborted) {
      dispatch({ type: 'DECIDE_QUESTION', id: q.id, key: item.key, answer: item.answer, source: item.source });
      const by = item.source === 'Rules' ? 'BriefReady’s rules' : item.source;
      const guardNote = 'Checked against the client’s words and exclusions by BriefReady’s rules.';
      setDecidedNote(`${pointTitle(q)} decided by ${by}. ${guardNote} Check it, then proceed.`);
    }
  });
  // Answering a point can move a waiting point into the list. Every round runs on a local copy of the
  // draft and all answers are saved in one update at the end, so the brief changes once, with no flicker.
  const decideAll = () => run('all', async (signal) => {
    setStage(null);
    setDecidedNote(null);
    const all: DecidedItem[] = [];
    try {
      const tried = new Set<string>();
      let sim = draft;
      const useCloud = cloudAllowed ? await cloudNow(cloud) : false;
      if (signal.aborted) return;
      for (let round = 0; round < 3; round++) {
        const next = decidable(sim.questions).filter((q) => !tried.has(q.id));
        if (!next.length) break;
        next.forEach((q) => tried.add(q.id));
        const items = await decideOpenPoints(review, next, { cloud: useCloud, draft: sim, signal, onStage: setStage });
        if (signal.aborted) return;
        all.push(...items);
        sim = items.reduce((d, i) => saveReviewAnswer(d, i.key, i.answer, i.id, 'ai', i.source), sim);
      }
      if (all.length) dispatch({ type: 'DECIDE_MANY', items: all });
    } finally {
      if (!signal.aborted) setStage(null);
    }
    const sources = [...new Set(all.map((i) => i.source))];
    const guardNote = 'Checked against the client’s words and exclusions by BriefReady’s rules.';
    if (all.length) setDecidedNote(`${all.length} ${all.length === 1 ? 'point' : 'points'} decided by ${sources.join(', ').replace('Rules', 'BriefReady’s rules')}. ${guardNote} Check them, then proceed.`);
  });

  const engineStack = useMemo(() => summarizeEngineStack(review, readiness), [review, readiness]);
  const conflicts = useMemo(
    () =>
      review.findings.filter((f) => {
        if (
          f.dismissed ||
          f.userConfirmed ||
          f.supersededBy ||
          f.label !== 'unclear' ||
          (f.kind !== 'tension' && f.kind !== 'conflict')
        ) {
          return false;
        }
        const field = draft.fields.find((x) => x.key === f.decision);
        if (
          field &&
          (field.edited || field.answeredInReview || Boolean(field.customWording)) &&
          isSettledLaunchField(draft, field, review)
        ) {
          return false;
        }
        return true;
      }),
    [review, draft],
  );

  const pendingEdit: PendingInlineEdit | null = useMemo(() => {
    if (editing && customDraft.trim().length > 0) {
      return { label: TITLE[editing.key] ?? editing.key, detail: customDraft.trim() };
    }
    if (editing && editing.text !== editing.initialText) {
      return { label: TITLE[editing.key] ?? editing.key, detail: editing.text.trim() || '(empty)' };
    }
    if (editingQa && editingQa.text !== editingQa.initialText) {
      return {
        label: draft.questionAnswers?.[editingQa.id]?.text ?? 'Question answer',
        detail: editingQa.text.trim() || '(empty)',
      };
    }
    return null;
  }, [editing, editingQa, customDraft, draft.questionAnswers]);

  useEffect(() => {
    onPendingEditChange?.(pendingEdit);
  }, [pendingEdit, onPendingEditChange]);

  useEffect(() => {
    if (!pendingEditControlRef) return;
    pendingEditControlRef.current = {
      commitAction: () => {
        if (editing && customDraft.trim().length > 0) {
          return { type: 'ADD_CUSTOM_WORDING', key: editing.key, text: customDraft.trim() };
        }
        if (editing && editing.text !== editing.initialText) {
          return { type: 'EDIT_FIELD', key: editing.key, value: editing.text };
        }
        if (editingQa && editingQa.text !== editingQa.initialText) {
          return { type: 'EDIT_QUESTION_ANSWER', id: editingQa.id, answer: editingQa.text };
        }
        return null;
      },
      discard: () => {
        setEditing(null);
        setEditingQa(null);
        setCustomDraft('');
      },
      focus: () => {
        if (typeof document === 'undefined') return;
        const targetId = editing
          ? (customDraft.trim().length > 0 ? `bp-custom-${editing.key}` : `edit-${editing.key}`)
          : editingQa
            ? `edit-qa-${editingQa.id}`
            : null;
        if (!targetId) return;
        const el = document.getElementById(targetId);
        if (el) {
          if (typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'center' });
          }
          el.focus();
        }
      },
    };
  });

  useEffect(() => {
    return () => {
      onPendingEditChange?.(null);
      if (pendingEditControlRef) pendingEditControlRef.current = null;
    };
  }, [onPendingEditChange, pendingEditControlRef]);

  const settledCount = decidedCount(draft, review);
  const proposed = settledCount - settledLaunchCount(draft, review);
  const stillOpenCount = stillOpenPointCount(draft, review);

  const goStep = (step: 'review' | 'changes' | 'ask') => {
    if (onRequestGoStep) onRequestGoStep(step);
    else dispatch({ type: 'GO_STEP', step });
  };

  return (
    <section className="brief-page pane-sheet" aria-labelledby="guided-heading">
      <Stepper current="review" dispatch={dispatch} />
      <header className="brief-page__head">
        <div className="brief-page__title-group">
          <h2 id="guided-heading" ref={headingRef} tabIndex={-1} className="brief-page__title">Your brief</h2>
          <p className="brief-page__sub">
            {settledCount} {proposed ? 'filled (' + proposed + ' proposed)' : 'decided'} · {stillOpenCount ? `${stillOpenCount} still open` : 'nothing left open'}
          </p>
        </div>
        <div className="brief-page__actions">
          <button type="button" className="btn btn--secondary" onClick={() => goStep('ask')}>Ask client</button>
          {!finishedReview && <button type="button" className="btn btn--primary" disabled={isStale} onClick={onFinishReview}>Finish review</button>}
          {finishedReview && <>
          <CopyButton primary label="Copy brief" iconKind="brief" disabled={isStale} text={() => briefPlainText(draft, review)} />
          <CopyButton label="Copy as AI prompt" iconKind="prompt" disabled={isStale} text={() => briefPrompt(draft, review)} />
          <AiHandoffMenu finished={finishedReview} draft={draft} review={review} disabled={isStale} onStatus={setHandoffStatus} onManualCopy={setHandoffManual} />
          <button
            type="button"
            className="btn btn--secondary"
            disabled={isStale}
            onClick={() => {
              const runPrint = (overrideDraft?: Draft) => {
                if (onPrintScope) onPrintScope(overrideDraft);
                else if (typeof window !== 'undefined' && typeof window.print === 'function') window.print();
              };
              if (onGuardExport) onGuardExport(runPrint, 'print or save PDF');
              else runPrint();
            }}
          >
            Print / Save PDF
          </button>
          </>}
        </div>
      </header>
      {issueSummary}
      {onSetCloudConsent && <CloudControl enabled={cloudAllowed} onChange={onSetCloudConsent} readiness={readiness}/>}
      {finishedReview && handoffStatus ? <p className="export-status" role="status">{handoffStatus}</p> : null}
      {finishedReview && handoffManual ? (
        <div className="manual-copy-box" role="region" aria-label="Manual copy fallback">
          <div className="manual-copy-box__head">
            <label htmlFor="brief-handoff-manual" className="composer__label">
              Copy this prompt text (Ctrl+C):
            </label>
            <button type="button" className="btn btn--quiet" onClick={() => setHandoffManual(null)}>Close</button>
          </div>
          <textarea id="brief-handoff-manual" readOnly className="field-textarea" value={handoffManual} />
        </div>
      ) : null}

      {finishedReview ? (
        <section id="editor-finish-banner" className="editor-finish-box" aria-labelledby="editor-finish-heading">
          <h3 id="editor-finish-heading" ref={finishHeadingRef} tabIndex={-1} className="editor-finish-box__title">
            Review finished — ready to proceed
          </h3>
          <p className="editor-finish-box__sub">
            Your updated brief is below. Copy or download it, or proceed to see what changed and confirm client questions.
          </p>
          <div className="editor-finish-box__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                goStep('changes');
              }}
            >
              Proceed: see what changed <span aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                const runDownload = (overrideDraft?: Draft) => {
                  const targetDraft = overrideDraft ?? draft;
                  if (downloadTextFile(fileName(targetDraft), reviewPackMarkdown(targetDraft, review))) {
                    setMdDownloaded(true);
                  }
                };
                if (onGuardExport) onGuardExport(runDownload, 'download Markdown');
                else runDownload();
              }}
            >
              <DownloadGlyph />
              {mdDownloaded ? '✓ Saved .md' : 'Download .md'}
            </button>
          </div>
        </section>
      ) : null}

      {checking ? (
        <p className="brief-page__status" role="status">
          <span className="brief-page__dot" aria-hidden="true" />
          Checking for anything missed{localAi.progress !== null && localAi.phase === 'loading' ? ` (${localAi.progress}%)` : ''}…
        </p>
      ) : null}

      {stillOpenCount ? (
        <div className="brief-callout">
          <p className="brief-callout__text">
            <strong>{stillOpenCount} {stillOpenCount === 1 ? 'thing is' : 'things are'} still open.</strong> Answer them, or let AI pick sensible defaults you can change later.
          </p>
          <div className="brief-callout__actions">
            <button type="button" className="btn btn--primary" onClick={() => dispatch({ type: 'OPEN_GUIDE' })}>
              Answer one by one
            </button>
            {decidable(open).length > 0 ? (
              <button type="button" className="btn btn--secondary" disabled={pending !== null} onClick={() => void decideAll()}>
                {decidingAll ? 'Deciding…' : 'Let AI decide all'}
              </button>
            ) : null}
          </div>
        </div>
      ) : open.length > 0 ? (
        <div className="brief-callout">
          <p className="brief-callout__text">
            <strong>{open.length} follow-up {open.length === 1 ? 'question is' : 'questions are'} waiting.</strong> Answer them now or send them to your client.
          </p>
          <div className="brief-callout__actions">
            <button type="button" className="btn btn--primary" onClick={() => dispatch({ type: 'OPEN_GUIDE' })}>
              Answer one by one
            </button>
          </div>
        </div>
      ) : null}

      {decidingAll && stage ? (
        <p className="brief-page__status" role="status">
          <span className="brief-page__dot" aria-hidden="true" />
          {STAGE_LABEL[stage]}…
        </p>
      ) : null}
      {!decidingAll && decidedNote ? <p className="brief-page__status brief-page__status--done" role="status">{decidedNote}</p> : null}

      {review.findings.length > 0 && review.findings.every((f) => f.kind === 'missing') && !decided.length && !laterOnlyKeys.length && !questionAnswerRows.length ? (
        <div className="notice-well" role="status">
          <span>BriefReady didn’t spot specific project requirements in this text yet. Try pasting the client’s message with scope, pages, timeline, or budget details.</span>
          <button type="button" className="btn btn--secondary" onClick={onEditRequest}>
            Update request text
          </button>
        </div>
      ) : null}

      <section className="brief-block" aria-labelledby="decided-heading">
        <h3 id="decided-heading" className="brief-block__title">What the client wants</h3>
        {decided.length || laterOnlyKeys.length || questionAnswerRows.length ? (
          <dl className="bp-list">
            {decided.map(({ key, field, rows }) => (
              <div className="bp-row" key={key}>
                <dt className="bp-row__label">{TITLE[key]}</dt>
                <dd className="bp-row__body">
                  {editing?.key === key ? (
                    <div className="bp-row__edit-wrap">
                      <form
                        className="bp-row__edit"
                        onSubmit={(e) => {
                          e.preventDefault();
                          dispatch({ type: 'EDIT_FIELD', key, value: editing.text });
                          setEditing(null);
                          setCustomDraft('');
                        }}
                      >
                        <label className="visually-hidden" htmlFor={`edit-${key}`}>{TITLE[key]}</label>
                        <textarea
                          id={`edit-${key}`}
                          className="field-textarea field-textarea--compact"
                          rows={2}
                          value={editing.text}
                          autoFocus
                          onChange={(e) => setEditing((prev) => (prev ? { ...prev, text: e.target.value } : { key, text: e.target.value, initialText: '' }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditing(null);
                              setCustomDraft('');
                            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                              e.preventDefault();
                              dispatch({ type: 'EDIT_FIELD', key, value: editing.text });
                              setEditing(null);
                              setCustomDraft('');
                            }
                          }}
                        />
                        <div className="field-presets" role="group" aria-label={`Preset choices for ${TITLE[key]}`}>
                          {fieldPresets(key, review.request, excluded).map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              className="chip-btn"
                              onClick={() => {
                                const base = editing.text.trim();
                                const next = !base ? preset : base.toLowerCase().includes(preset.toLowerCase()) ? base : `${base}; ${preset}`;
                                setEditing((prev) => (prev ? { ...prev, text: next } : { key, text: next, initialText: '' }));
                              }}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <span className="bp-row__edit-actions">
                          <button type="submit" className="btn btn--primary">Save</button>
                          <button type="button" className="btn btn--quiet" onClick={() => { setEditing(null); setCustomDraft(''); }}>Cancel</button>
                        </span>
                      </form>
                      <form
                        className="field-custom-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = customDraft.trim();
                          if (!trimmed) return;
                          dispatch({ type: 'ADD_CUSTOM_WORDING', key, text: trimmed });
                          setCustomDraft('');
                          setEditing(null);
                        }}
                      >
                        <label htmlFor={`bp-custom-${key}`} className="field-custom-form__label">
                          Add separate custom wording for {TITLE[key]}
                        </label>
                        <div className="field-custom-form__row">
                          <input
                            id={`bp-custom-${key}`}
                            type="text"
                            className="field-input"
                            placeholder={`Write custom wording for ${TITLE[key]!.toLowerCase()}…`}
                            value={customDraft}
                            onChange={(e) => setCustomDraft(e.target.value)}
                          />
                          <button type="submit" className="btn btn--secondary" disabled={!customDraft.trim()}>
                            Add custom wording
                          </button>
                        </div>
                      </form>
                    </div>
                  ) : (
                    <>
                      <ul className="bp-row__items">
                        {rows.map((r, i) => (
                          <li key={`${key}-${i}`} className={r.custom ? 'bp-row__custom' : r.answer && rows.length > 1 ? 'bp-row__answer' : undefined}>
                            <span className="bp-row__text">{r.text}</span>
                            {r.quote ? <q className="bp-row__quote">{r.quote}</q> : null}
                            {r.custom ? <span className="brief-tag brief-tag--custom">Custom wording</span> : null}
                            {r.checklistId && key !== 'deliverable' ? (
                              <button
                                type="button"
                                className="btn btn--link btn--small bp-phase-btn"
                                onClick={() => dispatch({ type: 'MOVE_CHECKLIST_PHASE', id: r.checklistId!, to: 'later' })}
                              >
                                Move to later<span className="visually-hidden">{` "${r.text}"`}</span>
                              </button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      {(laterByKey.get(key)?.length ?? 0) > 0 ? (
                        <div className="brief-later-row">
                          <span className="brief-later-row__label">Later (phase 2):</span>
                          <ul className="brief-later-row__list">
                            {laterByKey.get(key)!.map((l, i) => (
                              <li key={`${key}-later-${i}`} className="brief-later-row__item">
                                <span>{l.value}</span>
                                {l.quote ? <q className="bp-row__quote">{l.quote}</q> : null}
                                {l.checklistId ? (
                                  <button
                                    type="button"
                                    className="btn btn--link btn--small bp-phase-btn"
                                    onClick={() => dispatch({ type: 'MOVE_CHECKLIST_PHASE', id: l.checklistId!, to: 'launch' })}
                                  >
                                    Move to launch<span className="visually-hidden">{` "${l.value}"`}</span>
                                  </button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {(() => {
                        const fromClientReply =
                          !field.decidedByAi &&
                          (Boolean(field.clientAnswer && field.value === field.clientAnswer.value) ||
                            (replyChangedDecisions.includes(key) && !field.edited));
                        return (
                          <span className="bp-row__meta">
                            {field.decidedByAi ? <span className="brief-tag brief-tag--ai">{decidedTag(field.decidedBy)}</span> : null}
                            {field.customWording && !rows.some((r) => r.custom) ? <span className="brief-tag brief-tag--custom">Custom wording</span> : null}
                            {fromClientReply ? <span className="brief-tag brief-tag--reply">From client reply</span> : null}
                            {!field.decidedByAi && field.answeredInReview && !fromClientReply ? <span className="brief-tag">Your answer</span> : null}
                            {!field.decidedByAi && !field.answeredInReview && !field.customWording && !fromClientReply && field.edited ? <span className="brief-tag">Edited</span> : null}
                            <details className="why-chosen">
                              <summary className="why-chosen__summary">Why chosen</summary>
                              <p className="why-chosen__text">{explainDecisionChoice(key, field, review, excluded)}</p>
                            </details>
                            <button type="button" className="btn btn--link" onClick={() => {
                              setCustomDraft('');
                              const initial = launchFieldValue(draft, field, review) || '';
                              setEditing({ key, text: initial, initialText: initial });
                            }}>
                              Edit<span className="visually-hidden"> {TITLE[key]}</span>
                            </button>
                            {field.answeredInReview ? (
                              <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'UNDO_DECISION', key })}>
                                Undo<span className="visually-hidden"> {TITLE[key]}</span>
                              </button>
                            ) : null}
                          </span>
                        );
                      })()}
                    </>
                  )}
                </dd>
              </div>
            ))}
            {laterOnlyKeys.map((key) => (
              <div className="bp-row" key={`${key}-later-only`}>
                <dt className="bp-row__label">{TITLE[key]}</dt>
                <dd className="bp-row__body">
                  <div className="brief-later-row">
                    <span className="brief-later-row__label">Later (phase 2):</span>
                    <ul className="brief-later-row__list">
                      {laterByKey.get(key)!.map((l, i) => (
                        <li key={`${key}-lo-${i}`} className="brief-later-row__item">
                          <span>{l.value}</span>
                          {l.quote ? <q className="bp-row__quote">{l.quote}</q> : null}
                          {l.checklistId ? (
                            <button
                              type="button"
                              className="btn btn--link btn--small bp-phase-btn"
                              onClick={() => dispatch({ type: 'MOVE_CHECKLIST_PHASE', id: l.checklistId!, to: 'launch' })}
                            >
                              Move to launch<span className="visually-hidden">{` "${l.value}"`}</span>
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                </dd>
              </div>
            ))}
            {questionAnswerRows.map(([qId, qa]) => (
              <div className="bp-row" key={`qa-${qId}`}>
                <dt className="bp-row__label">{qa.text}</dt>
                <dd className="bp-row__body">
                  {editingQa?.id === qId ? (
                    <form
                      className="bp-row__edit"
                      onSubmit={(e) => {
                        e.preventDefault();
                        dispatch({ type: 'EDIT_QUESTION_ANSWER', id: qId, answer: editingQa.text });
                        setEditingQa(null);
                      }}
                    >
                      <label className="visually-hidden" htmlFor={`edit-qa-${qId}`}>{qa.text}</label>
                      <textarea
                        id={`edit-qa-${qId}`}
                        className="field-textarea field-textarea--compact"
                        rows={2}
                        value={editingQa.text}
                        autoFocus
                        onChange={(e) => setEditingQa((prev) => (prev ? { ...prev, text: e.target.value } : { id: qId, text: e.target.value, initialText: '' }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingQa(null);
                          } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault();
                            dispatch({ type: 'EDIT_QUESTION_ANSWER', id: qId, answer: editingQa.text });
                            setEditingQa(null);
                          }
                        }}
                      />
                      <span className="bp-row__edit-actions">
                        <button type="submit" className="btn btn--primary">Save</button>
                        <button type="button" className="btn btn--quiet" onClick={() => setEditingQa(null)}>Cancel</button>
                      </span>
                    </form>
                  ) : (
                    <>
                      <ul className="bp-row__items">
                        <li className="bp-row__answer">
                          <span className="bp-row__text">{qa.answer}</span>
                          {'quote' in qa && qa.quote ? <q className="bp-row__quote">{qa.quote.text}</q> : null}
                        </li>
                      </ul>
                      <span className="bp-row__meta">
                        {qa.by === 'ai' ? <span className="brief-tag brief-tag--ai">{decidedTag(undefined)}</span> : null}
                        {qa.by === 'client' ? <span className="brief-tag brief-tag--reply">From client reply</span> : null}
                        {qa.by === 'person' ? <span className="brief-tag">Your answer</span> : null}
                        <button type="button" className="btn btn--link" onClick={() => setEditingQa({ id: qId, text: qa.answer, initialText: qa.answer })}>
                          Edit{' '}<span className="visually-hidden">{qa.text}</span>
                        </button>
                        <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'UNDO_DECISION', key: qa.key, id: qId })}>
                          Undo{' '}<span className="visually-hidden">{qa.text}</span>
                        </button>
                      </span>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="brief-block__empty">Nothing is settled yet. Answer the open points below, or let AI pick defaults.</p>
        )}
      </section>

      <IntelligentEdits area="spotted" review={review} draft={draft} dispatch={dispatch} edits={edits} refinement={actualRefinement}/>
      {aiFound.length ? (
        <section className="brief-block" aria-labelledby="spotted-heading">
          <h3 id="spotted-heading" className="brief-block__title">On-device findings</h3>
          <p className="brief-block__hint">These look like requirements too. Add the ones that are right.</p>
          <ul className="spotted-list">
            {aiFound.map((f) => (
              <li key={f.id} className="spotted">
                <span className="spotted__text">{clientVoice(f.value)}</span>
                {f.spans[0] ? <q className="bp-row__quote">{f.spans[0].text}</q> : null}
                <span className="spotted__field">{TITLE[f.decision]}</span>
                <span className="spotted__actions">
                  <button type="button" className="btn btn--secondary" onClick={() => dispatch({ type: 'CONFIRM_FINDING', id: f.id })}>
                    Add<span className="visually-hidden"> {f.value}</span>
                  </button>
                  <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'DISMISS_FINDING', id: f.id })}>
                    Not needed<span className="visually-hidden"> {f.value}</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {conflicts.length || visibleCloudConflicts.length ? (
        <section className="brief-block brief-conflicts" aria-labelledby="conflicts-heading">
          <h3 id="conflicts-heading" className="brief-block__title">Conflicts to resolve</h3>
          <ul className="conflict-list">
            {conflicts.map((f) => {
              const rqIds = review.questions
                .filter((rq) => rq.decision === f.decision && f.spans.some((sp) => rq.quotes.includes(sp.text)))
                .map((rq) => rq.id);
              const matchQ =
                open.find((q) => rqIds.includes(q.id))
                ?? open.find((q) => f.spans.some((sp) => sp.text.length >= 4 && q.text.includes(sp.text)))
                ?? open.find((q) => q.decision === f.decision);

              return (
                <li key={f.id} className="conflict-card">
                  <div className="conflict-card__head">
                    <strong className="conflict-card__title">{f.value}</strong>
                    <div className="conflict-card__badges">
                      <span className="tag-inline tag-inline--conflict">
                        {f.kind === 'tension' ? 'Implied conflict' : 'Conflict'}
                      </span>
                      {f.source === 'ai' ? <span className="tag-inline">On-device AI</span> : null}
                    </div>
                  </div>
                  {f.reason ? <p className="conflict-card__reason">{f.reason}</p> : null}
                  {f.spans.length > 0 ? (
                    <div className="conflict-card__quotes">
                      {f.spans.map((sp, i) => (
                        <q key={`${f.id}-q-${i}`} className="bp-row__quote">{sp.text}</q>
                      ))}
                    </div>
                  ) : null}
                  <div className="conflict-card__actions">
                    {matchQ ? (
                      <button
                        type="button"
                        className="btn btn--link btn--small"
                        onClick={() => dispatch({ type: 'OPEN_GUIDE', at: matchQ.id })}
                      >
                        Answer<span className="visually-hidden"> conflict: {f.value}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--link btn--small"
                        onClick={() => {
                          if (decided.some((d) => d.key === f.decision)) {
                            const cf = draft.fields.find((x) => x.key === f.decision);
                            setCustomDraft('');
                            const initial = cf ? launchFieldValue(draft, cf, review) || '' : '';
                            setEditing({ key: f.decision, text: initial, initialText: initial });
                          } else {
                            dispatch({ type: 'OPEN_EDITOR' });
                            dispatch({ type: 'JUMP_TO_DECISION', key: f.decision });
                          }
                        }}
                      >
                        Edit<span className="visually-hidden"> {TITLE[f.decision]}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
            {visibleCloudConflicts.map((c, idx) => {
              const hiddenKey = `conflict:${c.quoteA}|${c.quoteB}`;
              return (
                <li key={`${c.decision}-${c.quoteA}-${idx}`} className="conflict-card">
                  <div className="conflict-card__head">
                    <strong className="conflict-card__title">{TITLE[c.decision]}</strong>
                    <div className="conflict-card__badges">
                      <span className="tag-inline tag-inline--conflict">Implied conflict</span>
                      <span className="tag-inline">{`Suggested by ${c.provider ?? 'AI'} · check it`}</span>
                    </div>
                  </div>
                  <p className="conflict-card__reason">{c.reason}</p>
                  <div className="conflict-card__quotes">
                    <q className="bp-row__quote">{c.quoteA}</q>
                    <q className="bp-row__quote">{c.quoteB}</q>
                  </div>
                  <p className="conflict-card__reason">{c.question}</p>
                  <div className="conflict-card__actions">
                    <button
                      type="button"
                      className="btn btn--link btn--small"
                      onClick={() => setHidden((m) => ({ ...m, [hiddenKey]: true }))}
                    >
                      Dismiss<span className="visually-hidden"> conflict: {c.quoteA}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {open.length ? (
        <section className="brief-block" aria-labelledby="open-heading">
          <h3 id="open-heading" className="brief-block__title">Still open</h3>
          <ol className="open-list">
            {open.map((q) => (
              <li key={q.id} className="open-item">
                <span className="open-item__field">{pointTitle(q)}</span>
                <span className="open-item__text">{q.text}</span>
                <span className="open-item__actions">
                  <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'OPEN_GUIDE', at: q.id })}>
                    Answer<span className="visually-hidden"> {pointTitle(q)}</span>
                  </button>
                  {isClarification(q) || q.decision === null ? null : (
                    <button type="button" className="btn btn--link" disabled={pending !== null} onClick={() => void decideOne(q)}>
                      {pending === q.id ? 'Deciding…' : 'Let AI decide'}<span className="visually-hidden"> {pointTitle(q)}</span>
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <ScopeHistory appliedReplies={appliedReplies} draft={draft} />

      <details className="engine-proof">
        <summary className="engine-proof__summary">
          <span className="engine-proof__title">{engineStack.title}</span>
          <span className="engine-proof__meta">
            MiniLM · DeBERTa-v3 · RoBERTa-SQuAD2 · {engineStack.localStatusText}
          </span>
        </summary>
        <div className="engine-proof__body">
          <p className="engine-proof__lead">
            Not a generic AI wrapper: BriefReady anchors scope client-side first so models cannot hallucinate confirmed requirements.
          </p>
          <ul className="engine-proof__layers">
            <li>
              <strong>1. Deterministic Grounding Engine:</strong> {engineStack.confirmedCount}/12 decisions confirmed verbatim by offset,{' '}
              {engineStack.unclearCount} flagged unclear/conflicting, {engineStack.exclusionCount} exclusions enforced.
            </li>
            <li>
              <strong>2. 3 On-Device ONNX Models (zero client text leaves browser):</strong>{' '}
              <code>all-MiniLM-L6-v2</code> (topic routing) · <code>nli-deberta-v3-xsmall</code> (3-way wording verification) ·{' '}
              <code>roberta-base-squad2</code> (missing-slot QA). Models can only flag for review — never promote unconfirmed claims.
            </li>
            <li>
              <strong>3. Verified Open-Point Drafting:</strong> Open-point suggestions are checked locally against all client exclusions and fall back smoothly from cloud providers to local On-device AI and BriefReady’s rules.
            </li>
          </ul>
        </div>
      </details>

      <footer className="brief-page__foot">
        {!finishedReview && <button type="button" className="btn btn--primary brief-page__proceed" disabled={decidingAll} onClick={() => goStep('changes')}>
          Proceed: see what changed <span aria-hidden="true">→</span>
        </button>}
        <button type="button" className="btn btn--quiet" onClick={onEditRequest}>Edit request</button>
        <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'OPEN_EDITOR' })}>Open full editor</button>
        <details className="brief-page__source">
          <summary>Client’s message</summary>
          <p className="guided__request">{review.request}</p>
        </details>
      </footer>
    </section>
  );
}

/* ---------- One open point at a time ---------- */

type CloudState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'ready'; items: string[] }
  | { status: 'error' };

function GuideStep({ review, draft, guide, reviewSeq, dispatch, cloudAllowed = false, issueSummary }: Props & { guide: GuideState }) {
  const id = guide.order[guide.index]!;
  const question = draft.questions.find((q) => q.id === id);
  const answer = guide.answers[id] ?? '';
  const asked: DecisionKey = guide.targets[id] ?? question?.decision ?? 'features';
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cloud = useCloudEnabled();
  const cloudPermitted = cloud && cloudAllowed;
  const [cloudState, setCloudState] = useState<{ key: string; state: CloudState }>({ key: '', state: { status: 'off' } });
  const [keepHere, setKeepHere] = useState<Record<string, boolean>>({});
  const [showSection, setShowSection] = useState(false);
  const { pending, run } = useDecisionTask(review, draft, reviewSeq, cloudAllowed, guide);
  const deciding = pending === id;
  const allowed = useMemo(() => proposalAllowed(review, draft), [review, draft]);
  const askKey = JSON.stringify([reviewSeq, id, asked, question?.text]);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: prefersReducedMotion() });
    // A clarification has no real field yet, so the section choice is shown from the start.
    setShowSection(Boolean(question && isClarification(question)));
  }, [id]); // question is read for its id only

  // Suggestions arrive on their own for every question. A reply that belongs to an earlier question or
  // review is dropped, so it can never appear under the wrong question.
  useEffect(() => {
    if (!cloudPermitted || !question) {
      setCloudState({ key: '', state: { status: 'off' } });
      return;
    }
    const controller = new AbortController();
    const key = askKey;
    setCloudState({ key, state: { status: 'loading' } });
    fetchSuggestions({ request: review.request, question: question.text, decision: asked, currentValue: '' }, controller.signal, undefined, { review, draft })
      .then((items) => {
        if (!controller.signal.aborted) setCloudState((s) => (s.key === key ? { key, state: { status: 'ready', items } } : s));
      })
      .catch(() => {
        if (!controller.signal.aborted) setCloudState((s) => (s.key === key ? { key, state: { status: 'error' } } : s));
      });
    return () => controller.abort();
  }, [cloudPermitted, askKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!question) return null;

  // An animation answer typed under Visual assets is saved where it belongs, with a visible note.
  const home = keepHere[id] ? null : betterHomeFor(answer, asked);
  const target = home ?? asked;
  const current = cloudPermitted && cloudState.key === askKey ? cloudState.state : { status: 'off' as const };
  const excluded = excludedText(review, draft);
  const local = localSuggestions(asked, asked === 'features' ? question.text : review.request, question.text)
    .filter((s) => !isContradictingExclusion(s, excluded, asked));
  const picks = [...new Set([...(current.status === 'ready' ? checkedSuggestions(review, draft, current.items, asked) : []), ...local])].filter(text => allowed({ text, question: question.text, decision: asked })).slice(0, 6);
  const placeholder = PLACEHOLDER_RE.test(answer);
  const nonCommitting = NON_COMMITTING_ANSWER_RE.test(answer.trim());
  const canSave = answer.trim().length > 0 && !placeholder && !nonCommitting;

  const save = (by: 'person' | 'ai' = 'person') => {
    if (target !== guide.targets[id]) dispatch({ type: 'GUIDE_TARGET', id, key: target });
    dispatch({ type: 'GUIDE_SAVE', id, by });
  };

  return (
    <section className="guided pane-sheet guided--step" aria-labelledby="guide-question">
      <div className="guided__progress">
        <span>{guide.index + 1} of {guide.order.length}</span>
        <progress max={guide.order.length} value={guide.index + 1} aria-label="Open points answered or skipped" />
      </div>
      <p className="guided__field">{isClarification(question) ? 'To clarify' : TITLE[question.decision ?? asked] ?? 'Open point'}</p>
      <h2 id="guide-question" ref={headingRef} tabIndex={-1} className="guided__question">{question.text}</h2>
      {issueSummary}

      <label className="guided__label" htmlFor="guide-answer">Your answer</label>
      <textarea
        id="guide-answer"
        name="guide-answer"
        className="field-textarea field-textarea--compact guided__answer"
        rows={3}
        value={answer}
        onChange={(e) => dispatch({ type: 'GUIDE_ANSWER', id, text: e.target.value })}
        placeholder="Type your answer, or tap one below"
      />
      {placeholder ? <p className="guided__hint" role="status">Fill in the part in [brackets] first.</p> : null}
      {nonCommitting ? <p className="guided__hint" role="status">That sounds undecided — use &ldquo;Not sure, skip for now&rdquo; to keep it open for your client.</p> : null}

      <div className="guided__help">
        <p className="guided__subtitle" id="picks-label">Tap one to use it</p>
        <div className="guided__chips" role="group" aria-labelledby="picks-label">
          {picks.map((s) => (
            <button key={s} type="button" className="chip-btn" onClick={() => dispatch({ type: 'GUIDE_ANSWER', id, text: s })}>{s}</button>
          ))}
        </div>
        {current.status === 'loading' ? <p className="guided__muted">Getting more suggestions…</p> : null}
      </div>

      <p className="guided__dest">
        <span>{home ? <>Saving under <strong>{TITLE[home]}</strong>, where this belongs.</> : <>Saving under <strong>{TITLE[target]}</strong>.</>}</span>
        {home ? (
          <button type="button" className="btn btn--link" onClick={() => setKeepHere((m) => ({ ...m, [id]: true }))}>
            Keep it under {TITLE[asked]}
          </button>
        ) : (
          <button type="button" className="btn btn--link" aria-expanded={showSection} onClick={() => setShowSection((v) => !v)}>
            Change section
          </button>
        )}
      </p>
      {showSection && !home ? (
        <div className="guided__row">
          <label className="guided__label" htmlFor="guide-target">Save this answer under</label>
          <select
            id="guide-target"
            name="guide-target"
            className="field-select"
            value={asked}
            onChange={(e) => dispatch({ type: 'GUIDE_TARGET', id, key: e.target.value as DecisionKey })}
          >
            {DECISIONS.map((d) => <option key={d.key} value={d.key}>{d.title}</option>)}
          </select>
        </div>
      ) : null}

      <div className="guided__actions">
        <button type="button" className="btn btn--primary" disabled={!canSave} onClick={() => save()}>
          Save and continue
        </button>
        {isClarification(question) || question.decision === null ? null : (
          <button
            type="button"
            className="btn btn--secondary"
            disabled={deciding}
            onClick={() => void run(id, async (signal) => {
              const useCloud = cloudAllowed ? await cloudNow(cloud) : false;
              if (signal.aborted) return;
              const [pick] = await decideOpenPoints(review, [{ ...question, decision: asked }], { cloud: useCloud, draft, signal });
              if (!pick || signal.aborted) return;
              dispatch({ type: 'GUIDE_ANSWER', id, text: pick.answer });
              if (pick.key !== guide.targets[id]) dispatch({ type: 'GUIDE_TARGET', id, key: pick.key });
              dispatch({ type: 'GUIDE_SAVE', id, by: 'ai', source: pick.source });
            })}
          >
            {deciding ? 'Deciding…' : 'Let AI decide'}
          </button>
        )}
        <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'GUIDE_SKIP', id })}>
          Not sure, skip for now
        </button>
        <button type="button" className="btn btn--quiet" onClick={() => dispatch({ type: 'GUIDE_BACK' })}>Back</button>
      </div>
      <p className="guided__foot">
        <button type="button" className="btn btn--link" onClick={() => dispatch({ type: 'SHOW_SUMMARY' })}>Back to brief</button>
        <span className="guided__muted"> Skipped points stay in the questions for your client.</span>
      </p>
    </section>
  );
}
