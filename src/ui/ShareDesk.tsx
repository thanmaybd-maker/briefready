import { useState, type ReactNode } from 'react';
import type { LiveSession } from './useLiveOwner';
import type { ClientSharePayload } from './clientLink';
import { CopyGlyph, EmailGlyph, GmailGlyph, WhatsAppGlyph } from './ExportIcons';

type Channel='whatsapp'|'gmail'|'email';
interface Props {
  live?:LiveSession;
  draft:ClientSharePayload;
  copied:string|null;
  hasOffline:boolean;
  copyLink:()=>void;
  copyText:()=>void;
  sendLink:(via:Channel)=>void;
  sendText:(via:Channel)=>void;
  preview:ReactNode;
  open:boolean;
  toggle:()=>void;
  children:ReactNode;
}
export function ShareDesk({live,draft,copied,copyLink,copyText,sendLink,sendText,preview,open,toggle,children,hasOffline}:Props){
  const [linkMode,setLinkMode]=useState(Boolean(live?.url));
  return <section className="share-desk" aria-label="Share with your client">
    <div className="share-mode">
      <div role="group" aria-label="What to send">
        <button className="btn" type="button" aria-pressed={!linkMode} onClick={()=>setLinkMode(false)}>Questions as text</button>
        <button className="btn" type="button" aria-pressed={linkMode} onClick={()=>setLinkMode(true)}>Interactive link</button>
      </div>
      <button type="button" className="btn btn--link" aria-expanded={open} onClick={toggle}>{open?'Hide client preview':'Preview as client'}</button>
    </div>
    {linkMode && live ? <>
      <p className="share-note">Anyone with the link can read the published scope and questions. Replies return here automatically. Publishing saves this brief on this device. Links expire 14 days after publication.</p>
      {live.url ? <div className="live-actions">
        <span role="status">{live.changed?'Unpublished changes · Clients still see the last version.':'Published'} · v{live.version} · Expires {new Date(live.expiresAt!).toLocaleDateString()}</span>
        <button type="button" className="btn btn--secondary" disabled={live.busy||!live.changed} onClick={live.publish}>Update shared link</button>
        <button type="button" className="btn btn--link" disabled={live.busy} onClick={live.stop}>Stop sharing</button>
      </div> : <div className="live-actions">
        {live.expired && <span>The previous link is closed.</span>}
        <button type="button" className="btn btn--primary" disabled={live.busy} onClick={live.publish}>{live.busy?'Publishing…':'Create live link'}</button>
      </div>}
      {live.error && <p role="alert">{live.error}</p>}
      {live.changed && live.published && <details><summary>Compare before publishing</summary>
        <div className="share-diff">{[live.published,draft].map((p,i)=><div key={i}>
          <strong>{i?'Current draft':'Client version'}</strong>
          <p>{p.title}</p>
          <p>Launch · {p.launch.join(', ')||'None'}</p><p>Later · {p.later.join(', ')||'None'}</p><p>Excluded · {p.excluded.join(', ')||'None'}</p>
          {p.questions.map(q=><p key={q.id}>{q.text} {q.context} {q.options.join(' / ')}</p>)}
        </div>)}</div>
      </details>}
    </>:null}
    {(!linkMode || live?.url || (!live && hasOffline)) && <div className="live-actions">
      <button type="button" className="btn btn--primary btn--with-icons" onClick={linkMode?copyLink:copyText}>
        <CopyGlyph/>
        {copied===(linkMode?'link':'msg')?(linkMode?'Copied link':'Copied'):linkMode?'Copy client link':'Copy message for the client'}
      </button>
      {(['whatsapp','gmail','email'] as const).map(channel=><button key={channel} type="button" className="btn btn--secondary btn--with-icons"
        title={channel==='gmail'?'Gmail web compose (opens in browser)':channel==='email'?'Default email app on your device':'Open WhatsApp'}
        onClick={()=>linkMode?sendLink(channel):sendText(channel)}>
        {channel==='whatsapp'?<WhatsAppGlyph/>:channel==='gmail'?<GmailGlyph/>:<EmailGlyph/>}
        {channel==='whatsapp'?'WhatsApp':channel==='gmail'?'Gmail':'Email'}{linkMode?' link':''}
      </button>)}
    </div>}
    {(!linkMode || live?.url || (!live && hasOffline)) && (
      <p className="share-note">Gmail opens web compose; Email opens your device’s default email app. Opening a compose window lets you review and send — it is not delivered automatically.</p>
    )}
    {linkMode && !live?.url && hasOffline && <details className="offline-share"><summary>Share a fixed copy instead</summary>
      <p>This link contains the questions. The client sends answers back manually.</p>
      <button type="button" className="btn btn--secondary btn--with-icons" onClick={copyLink}><CopyGlyph/>{copied==='link'?'Copied':'Copy offline link'}</button>
    </details>}
    {linkMode && !live?.url && !hasOffline && (
      <div className="offline-share">
        <p>This scope is too long for a fixed offline link. {live ? 'Create a live link above, or copy the questions as text instead.' : 'Copy the questions as text instead.'}</p>
        <button type="button" className="btn btn--secondary btn--with-icons" onClick={copyText}><CopyGlyph/>{copied==='msg'?'Copied':'Copy questions instead'}</button>
      </div>
    )}
    {children}
    {open&&preview}
  </section>;
}
