import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LiveSession } from './useLiveOwner';
import type { ClientSharePayload } from './clientLink';
import { CopyGlyph, EmailGlyph, ExportIconCluster, GmailGlyph, WhatsAppGlyph } from './ExportIcons';

type Channel = 'whatsapp' | 'gmail' | 'email';

const CHANNELS: { id: Channel; label: string; title: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp', title: 'Open WhatsApp' },
  { id: 'gmail', label: 'Gmail', title: 'Gmail web compose (opens in browser)' },
  { id: 'email', label: 'Email', title: 'Default email app on your device' },
];

interface Props {
  live?: LiveSession;
  draft: ClientSharePayload;
  copied: string | null;
  hasOffline: boolean;
  copyLink: () => void | Promise<void>;
  copyText: () => void;
  sendLink: (via: Channel) => void | Promise<void>;
  sendText: (via: Channel) => void;
  onPasteReply?: () => void;
  preview: ReactNode;
  open: boolean;
  toggle: () => void;
  finished?: boolean;
  onFinishReview?: () => void;
  onFinishWithAI?: () => void;
  children: ReactNode;
}

export function ShareDesk({
  live,
  copied,
  hasOffline,
  copyLink,
  copyText,
  sendLink,
  sendText,
  onPasteReply,
  preview,
  open,
  toggle,
  finished = false,
  onFinishReview,
  onFinishWithAI,
  children,
}: Props) {
  const [openMenu, setOpenMenu] = useState<Channel | null>(null);
  const channelsRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Record<Channel, HTMLButtonElement | null>>({
    whatsapp: null,
    gmail: null,
    email: null,
  });

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (channelsRef.current && !channelsRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        const active = openMenu;
        setOpenMenu(null);
        triggerRefs.current[active]?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const linkUnavailable = !live && !hasOffline;
  const showLiveStatus = Boolean(
    live && (live.url || live.syncing || live.busy || live.error || live.expired),
  );

  return (
    <section className="share-desk" aria-label="Share with your client">
      <div className="live-actions">
        <button
          type="button"
          className="btn btn--primary btn--with-icons"
          data-done={copied === 'msg' ? 'true' : undefined}
          onClick={copyText}
        >
          <CopyGlyph />
          {copied === 'msg' ? 'Copied' : 'Copy message for the client'}
        </button>
        <button
          type="button"
          className="btn btn--secondary btn--with-icons"
          data-done={copied === 'link' ? 'true' : undefined}
          disabled={Boolean(live?.busy) || linkUnavailable}
          onClick={() => void copyLink()}
        >
          <CopyGlyph />
          {live?.busy ? 'Syncing…' : copied === 'link' ? 'Copied link' : 'Copy interactive link'}
        </button>
        <div className="share-channels" ref={channelsRef}>
          {CHANNELS.map((ch) => {
            const expanded = openMenu === ch.id;
            return (
              <div key={ch.id} className="share-channel-wrap">
                <button
                  ref={(node) => {
                    triggerRefs.current[ch.id] = node;
                  }}
                  type="button"
                  className="btn btn--secondary btn--with-icons"
                  title={ch.title}
                  aria-haspopup="menu"
                  aria-expanded={expanded}
                  onClick={() => setOpenMenu((cur) => (cur === ch.id ? null : ch.id))}
                >
                  {ch.id === 'whatsapp' ? (
                    <WhatsAppGlyph />
                  ) : ch.id === 'gmail' ? (
                    <GmailGlyph />
                  ) : (
                    <EmailGlyph />
                  )}
                  {ch.label}
                </button>
                {expanded ? (
                  <div
                    className="share-channel-menu"
                    role="menu"
                    aria-label={`Choose how to send via ${ch.label}`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="share-channel-opt"
                      onClick={() => {
                        setOpenMenu(null);
                        sendText(ch.id);
                      }}
                    >
                      <strong>Copy questions</strong>
                      <small>Copies formatted text questions and opens {ch.label}</small>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="share-channel-opt"
                      disabled={Boolean(live?.busy) || linkUnavailable}
                      onClick={() => {
                        setOpenMenu(null);
                        void sendLink(ch.id);
                      }}
                    >
                      <strong>Interactive link (live data updates)</strong>
                      <small>Syncs live link automatically so client updates flow back</small>
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {!finished && onFinishReview && (
        <div className="live-actions share-finish">
          <button type="button" className="btn btn--primary" onClick={onFinishReview}>
            Finish review
          </button>
          {onFinishWithAI && (
            <button type="button" className="btn btn--secondary btn--with-icons" onClick={onFinishWithAI}>
              <span>Finish review &amp; choose AI</span>
              <ExportIconCluster kind="prompt" />
            </button>
          )}
          <p className="share-note">Finishing unlocks the brief, AI prompt and PDF. Unresolved issues stay listed.</p>
        </div>
      )}

      {children}

      <div className="live-actions">
        <button type="button" className="btn btn--link" aria-expanded={open} onClick={toggle}>
          {open ? 'Hide client preview' : 'Preview as client'}
        </button>
        {onPasteReply ? (
          <button type="button" className="btn btn--secondary" onClick={onPasteReply}>
            Paste client reply
          </button>
        ) : null}
      </div>

      {showLiveStatus && live ? (
        <>
          {live.url ? (
            <div className="live-actions">
              <span role="status">
                {live.syncing || live.busy ? 'Syncing live updates…' : 'Synced live'} · v{live.version} · Same link updates automatically · Expires {new Date(live.expiresAt!).toLocaleDateString()}
              </span>
              <button type="button" className="btn btn--link" disabled={live.busy} onClick={() => void live.stop()}>
                Stop sharing
              </button>
            </div>
          ) : live.expired ? (
            <div className="live-actions">
              <span role="status">The previous link is closed.</span>
            </div>
          ) : live.syncing || live.busy ? (
            <div className="live-actions">
              <span role="status">Syncing live link…</span>
            </div>
          ) : null}
          {live.error ? (
            <p role="alert">
              {live.error}
              {live.url || live.changed ? (
                <>
                  {' '}
                  <button
                    type="button"
                    className="btn btn--link"
                    disabled={live.busy}
                    onClick={() => void live.retrySync()}
                  >
                    Retry sync
                  </button>
                </>
              ) : null}
            </p>
          ) : null}
        </>
      ) : null}

      <p className="share-note">
        Gmail opens web compose; Email opens your device’s default email app. Opening a compose window lets you review and send — it is not delivered automatically.
      </p>

      {linkUnavailable ? (
        <p className="share-note">
          Fixed offline links are unavailable for very long briefs. Copy the questions as text or use the live gateway instead.
        </p>
      ) : null}

      {open && preview}
    </section>
  );
}
