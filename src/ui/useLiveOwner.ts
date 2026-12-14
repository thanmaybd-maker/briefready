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
  const [syncing,setSyncing]=useState(false);
  const [error,setError]=useState('');
  const [offline,setOffline]=useState('');
  const [closed,setClosed]=useState(false);
  const [onlineTick,setOnlineTick]=useState(0);
  const link=active.project===project?active.link:null;
  const latest=useRef(project);
  latest.current=project;
  const busyRef=useRef(false);
  const failedPayloadRef=useRef<string|null>(null);
  const refresh=useCallback(()=>setActive({project,link:read(project)}),[project]);
  useEffect(()=>{
    refresh(); setError(''); setOffline(''); setClosed(false); setSyncing(false); failedPayloadRef.current=null;
    const crossTab=(event:StorageEvent)=>{if(event.key===prefix+project||!event.key)refresh();};
    window.addEventListener('storage',crossTab);
    return ()=>window.removeEventListener('storage',crossTab);
  },[refresh,project]);
  useEffect(()=>{
    const onOnline=()=>{
      failedPayloadRef.current=null;
      setOnlineTick((t)=>t+1);
    };
    window.addEventListener('online',onOnline);
    return ()=>window.removeEventListener('online',onOnline);
  },[]);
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

  const publishInternal=async(isAuto:boolean):Promise<string|null>=>{
    if(!draft||!review||busyRef.current||!enabled)return null;
    const snapshot=liveSnapshot(draft,review);
    const payloadSig=JSON.stringify(snapshot.payload);
    busyRef.current=true;
    setBusy(true);
    if(isAuto)setSyncing(true);
    setError('');
    if(!isAuto)failedPayloadRef.current=null;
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
      if(latest.current!==project)return null;
      failedPayloadRef.current=null;
      setClosed(false);setActive({project,link:updated});setOffline('');
      dispatch({type:'PUBLISHED',projectId:project,source:draft,newLink:!existing});
      return liveURL(owner);
    }catch(e){
      if(latest.current===project){
        failedPayloadRef.current=payloadSig;
        setError((e instanceof Error?e.message:'Unable to publish.')+' You can still send the questions as text.');
      }
      return null;
    }finally{
      busyRef.current=false;
      setBusy(false);
      setSyncing(false);
    }
  };
  const publish=async():Promise<string|null>=>publishInternal(false);
  const publishAutoRef=useRef(publishInternal);
  publishAutoRef.current=publishInternal;

  const stop=async()=>{
    if(!link||busyRef.current)return;
    busyRef.current=true;
    setBusy(true);setError('');failedPayloadRef.current=null;
    try{
      if(!expired)await revokeShare(link.owner);
      forgetLink(project);
      if(latest.current===project){setClosed(false);setOffline('');refresh();}
    }catch{setError('Could not stop sharing. Check your connection and try again.');}
    finally{busyRef.current=false;setBusy(false);}
  };
  const published=link?.versions[link.owner.version]?.payload;
  const currentPayloadJson=draft&&review&&published?JSON.stringify(liveSnapshot(draft,review).payload):'';
  const changed=Boolean(draft&&review&&published&&currentPayloadJson!==JSON.stringify(published));

  useEffect(()=>{
    if(!link||expired||!changed||busy||!enabled)return;
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
    if(failedPayloadRef.current&&failedPayloadRef.current===currentPayloadJson)return;
    const timer=window.setTimeout(()=>{
      void publishAutoRef.current(true);
    },800);
    return ()=>window.clearTimeout(timer);
  },[project,link,expired,changed,busy,enabled,currentPayloadJson,onlineTick]);

  return {
    url:link&&!expired?liveURL(link.owner):'',
    versions:link?.versions??{},
    published,
    changed,
    version:link?.owner.version,
    expiresAt:link?.owner.expiresAt,
    expired,
    publish,
    retrySync:publish,
    stop,
    busy,
    syncing,
    error:error||offline,
  };
}
