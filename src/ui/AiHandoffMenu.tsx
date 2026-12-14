import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { briefPrompt, type Draft, type Review } from '../engine';
import { copyText } from '../utils/clipboard';
import { AI_ASSISTANTS, buildAiAssistantUrl, openExternalHandoff, type AiAssistantId } from '../utils/handoff';
import { buildAgentSpecMarkdown } from '../utils/specExport';
import { AiAssistantGlyph, ExportIconCluster } from './ExportIcons';

interface AiHandoffMenuProps {
  draft: Draft;
  review: Review;
  finished?: boolean;
  initiallyOpen?: boolean;
  disabled?: boolean;
  onStatus?: (message: string) => void;
  onManualCopy?: (text: string) => void;
}

export function AiHandoffMenu({
  draft,
  review,
  finished = false,
  initiallyOpen = false,
  disabled = false,
  onStatus,
  onManualCopy,
}: AiHandoffMenuProps) {
  const [open, setOpen] = useState(initiallyOpen && finished && !disabled);
  const [format, setFormat] = useState<'prompt' | 'spec'>('prompt');
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const revision = useRef(0);

  useLayoutEffect(() => {
    if (!finished || disabled) setOpen(false);
    return () => { revision.current++; };
  }, [draft, review, finished, disabled]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const payload = open && finished && !disabled
    ? (format === 'spec' ? buildAgentSpecMarkdown(draft, review) : briefPrompt(draft, review))
    : '';

  const handleLaunch = async (id: AiAssistantId, label: string) => {
    if (!finished || disabled || !open || !wrapRef.current?.isConnected) return;
    const action = ++revision.current;
    const { url, prefilled } = buildAiAssistantUrl(id, payload);
    openExternalHandoff(url);
    const copied = (await copyText(payload)) === 'copied';
    if (action !== revision.current) return;
    const formatNote = format === 'spec' ? 'SPEC.md prompt' : 'AI prompt';
    const message = copied
      ? prefilled
        ? `${formatNote} copied and prefilled — opening ${label}`
        : `Full ${formatNote} copied — paste it into ${label}`
      : `Opened ${label} — copy manually from the box below`;
    onStatus?.(message);
    if (!copied) onManualCopy?.(payload);
    setOpen(false);
  };

  if (!finished) return null;

  return (
    <div ref={wrapRef} className="ai-handoff">
      <button
        ref={triggerRef}
        type="button"
        className="btn btn--secondary btn--with-icons"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>Open in AI</span>
        <ExportIconCluster kind="prompt" />
      </button>

      {open && !disabled ? (
        <div className="ai-handoff__popover" role="region" aria-label="Choose an AI assistant">
          <div className="ai-handoff__modes" role="group" aria-label="Prompt format">
            <button
              type="button"
              className={`chip-btn${format === 'prompt' ? ' chip-btn--active' : ''}`}
              aria-pressed={format === 'prompt'}
              onClick={() => setFormat('prompt')}
            >
              Standard prompt
            </button>
            <button
              type="button"
              className={`chip-btn${format === 'spec' ? ' chip-btn--active' : ''}`}
              aria-pressed={format === 'spec'}
              onClick={() => setFormat('spec')}
            >
              Coding-agent SPEC.md
            </button>
          </div>

          <div className="ai-handoff__list">
            {AI_ASSISTANTS.map((assistant) => (
              <button
                key={assistant.id}
                type="button"
                className="btn btn--quiet ai-handoff__choice"
                onClick={() => void handleLaunch(assistant.id, assistant.label)}
              >
                <span className="btn-swap-wrap">
                  <AiAssistantGlyph id={assistant.id} />
                  <span>Open in {assistant.label}</span>
                </span>
                <span className="ai-handoff__hint">
                  {buildAiAssistantUrl(assistant.id, payload).prefilled ? 'Copies + prefills' : 'Paste after opening'}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
