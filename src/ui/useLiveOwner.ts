import { useCallback, useEffect, useRef, useState, type Dispatch } from 'react';
import { createShare, publishShare, getReplies, revokeShare, liveURL, type Owner } from './liveApi';
import type { Draft, Review } from '../engine';
import { liveSnapshot, type Publication } from './liveMerge';
import type { AppAction } from './state';

interface Link { owner: Owner; versions: Record<number, Publication> }
const prefix = 'briefready.live.owner.';
export function forgetLink(project: string) {
  try { localStorage.removeItem(prefix + project); } catch { /* Device storage unavailable. */ }
}
function read(project: string):Link|null {
  try {
    const link: Link|null=JSON.parse(localStorage.getItem(prefix + project) || 'null');
    if (!link || !link.versions[link.owner.version]?.payload.questions) return null;
    return link;
  } catch { return null; }
}
export type LiveSession=ReturnType<typeof useLiveOwner>;
export function useLiveOwner(project:string,draft:Draft|null,review:Review|null,enabled:boolean,dispatch:Dispatch<AppAction>,save:()=>boolean) {
  const [active,setActive]=useState(()=>({project,link:read(project)}));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [offline,setOffline]=useState('');
  const [closed,setClosed]=useState(false);
  const link=active.project===project?active.link:null;
  const latest=useRef(project);
  latest.current=project;
  const refresh=useCallback(()=>setActive({project,link:read(project)}),[project]);
  useEffect(()=>{
    refresh(); setError(''); setOffline(''); setClosed(false);
    const crossTab=(event:StorageEvent)=>{if(event.key===prefix+project||!event.key)refresh();};
    window.addEventListener('storage',crossTab);
    return ()=>window.removeEventListener('storage',crossTab);
  },[refresh,project]);
  const cursor=draft?.liveCursor??0;
  const expired=Boolean(link && (link.owner.expiresAt<=Date.now()||closed));
  useEffect(()=>{
    if(!link||!enabled||expired)return;
    let stopped=false;
    let running=false;
    let timer:number;
    const poll=async()=>{
      if(running||stopped)return;
      window.clearTimeout(timer);
      if(document.hidden || navigator.onLine===false){
        if(navigator.onLine===false)setOffline('Offline. Replies will resume when connected.');
        timer=window.setTimeout(poll,5000);
        return;
      }
      running=true;
      try{
        const replies=await getReplies(link.owner,cursor);
        if(stopped)return;
        setOffline('');
        for(const reply of replies.slice().sort((a,b)=>a.seq-b.seq)){
          dispatch({type:'LIVE_REPLY',project,reply,snapshot:link.versions[reply.version]});
        }
      }catch(e){
        if(!stopped){
          if((e as {status?:number}).status===410)setClosed(true);
          else setOffline('Could not check for replies. Retrying automatically.');
        }
      }finally{
        running=false;
        if(!stopped)timer=window.setTimeout(poll,4000);
      }
    };
    void poll();
    window.addEventListener('online',poll);
    document.addEventListener('visibilitychange',poll);
    return ()=>{stopped=true;window.clearTimeout(timer);window.removeEventListener('online',poll);document.removeEventListener('visibilitychange',poll);};
  },[project,link,cursor,enabled,expired,dispatch]);

  const publish=async()=>{
    if(!draft||!review||busy||!enabled)return;
    const snapshot=liveSnapshot(draft,review);
    setBusy(true);setError('');
    try{
      // Save recoverable project identity locally before handing out a client URL.
      if(!save()) throw new Error('Cannot save this brief on this device. Free some browser storage or copy the questions.');
      const existing=expired?null:link;
      const owner=existing?await publishShare(existing.owner,snapshot.payload):await createShare(snapshot.payload);
      const updated={owner,versions:{...existing?.versions,[owner.version]:snapshot}};
      try{localStorage.setItem(prefix+project,JSON.stringify(updated));}
      catch{
        if(!existing)await revokeShare(owner).catch(()=>undefined);
        throw new Error('Could not save the link on this device. Check browser storage before sharing.');
      }
      if(latest.current!==project)return;
      setClosed(false);setActive({project,link:updated});setOffline('');
      dispatch({type:'PUBLISHED',projectId:project,source:draft,newLink:!existing});
    }catch(e){
      if(latest.current===project)setError((e instanceof Error?e.message:'Unable to publish.')+' You can still send the questions as text.');
    }finally{setBusy(false);}
  };
  const stop=async()=>{
    if(!link||busy)return;
    setBusy(true);setError('');
    try{
      if(!expired)await revokeShare(link.owner);
      forgetLink(project);
      if(latest.current===project){setClosed(false);setOffline('');refresh();}
    }catch{setError('Could not stop sharing. Check your connection and try again.');}
    finally{setBusy(false);}
  };
  const published=link?.versions[link.owner.version]?.payload;
  const changed=!!(draft&&review&&published&&JSON.stringify(liveSnapshot(draft,review).payload)!==JSON.stringify(published));
  return {url:link&&!expired?liveURL(link.owner):'',published,changed,version:link?.owner.version,expiresAt:link?.owner.expiresAt,expired,publish,stop,busy,error:error||offline};
}
