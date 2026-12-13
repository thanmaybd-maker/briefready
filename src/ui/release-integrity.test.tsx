// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { appReducer, INITIAL_STATE, MAX_REQUEST_CHARS } from './state';
import { hasManualChanges } from '../utils/formatters';
import { loadDraftRecovery, saveDraftRecovery, loadSession } from '../utils/storage';
import { analyze, createDraft, recordSentQuestions } from '../engine';
import { SavedBriefsDrawer } from './SavedBriefsDrawer';
import { loadSavedBriefs, serializeBackup, upsertSavedBrief, parseBackupJson, mergeSavedBriefs } from './savedBriefs';

const calls = vi.hoisted(() => ({ additions: vi.fn(async () => []) }));
vi.mock('../ai/cloud', async original => ({
  ...await original<typeof import('../ai/cloud')>(), cloudAvailable: async () => true, fetchAdditions: calls.additions,
}));
const request = 'Build a bakery website with booking and a contact form. No login.';
const edited = 'Add a contact page and a shop. A different request.';
const draft = createDraft(analyze(request));
const session = { v: 1 as const, request, draft, conversation: {request, replies: []}, savedAt: new Date().toISOString(), findingChanges: [] };
const btn = (name: string) => screen.getByRole('button', { name });
const input = () => screen.getByLabelText('Client request');
const type = (value: string) => fireEvent.change(input(), { target: { value } });
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear(); window.history.replaceState(null, '', '/');});

it('requires a fresh opt-in for each client and sample, including after a previous opt-in', async () => {
  render(<App />);
  type(request);
  fireEvent.click(btn('Review request'));
  const box = () => screen.getByLabelText('Allow cloud AI checks for this brief');
  expect(box()).toHaveProperty('checked', false);
  expect(calls.additions).not.toHaveBeenCalled();
  fireEvent.click(box());
  await waitFor(() => expect(calls.additions).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getAllByRole('button',{name:'Edit request'})[0]!);
  type(edited);
  fireEvent.click(btn('Review request'));
  expect(box()).toHaveProperty('checked', false);
  expect(calls.additions).toHaveBeenCalledTimes(1);
  expect(appReducer({...INITIAL_STATE, cloudAllowed:true},{type:'LOAD_SAMPLE',text:request}).cloudAllowed).toBe(false);
});
it('keeps reviewed draft and changed input together after resume, blocks native stale print', () => {
  render(<App />);
  type(request);
  fireEvent.click(btn('Review request'));
  fireEvent.click(btn('Open full editor'));
  fireEvent.change(screen.getByLabelText('Deliverable'),{target:{value:'Handwritten scope'}});
  fireEvent.click(screen.getAllByRole('button',{name:'Edit request'})[0]!);
  type(edited);
  fireEvent(window, new Event('beforeprint'));
  expect(document.querySelector('.print-sheet')).toBeNull();
  fireEvent(window,new Event('afterprint'));
  cleanup();
  render(<App />);
  fireEvent.click(btn('Resume draft'));
  expect(input()).toHaveProperty('value',edited);
  expect(screen.getByLabelText('Deliverable')).toHaveProperty('value','Handwritten scope');
  expect(btn('Simple view')).toHaveProperty('disabled',true);
});
it('restores stale edits over a previously sent snapshot without exposing obsolete share actions', () => {
  const sent = recordSentQuestions(draft);
  saveDraftRecovery({session:{...session,draft:sent,view:'ask'},composerText:edited});
  render(<App />);
  fireEvent.click(btn('Resume draft'));
  expect(input()).toHaveProperty('value',edited);
  expect(loadSession().data?.draft.sentScopeId).toBe(sent.sentScopeId);
  cleanup();
  render(<App />);
  expect(input()).toHaveProperty('value',edited);
  expect(screen.queryByRole('button',{name:'Copy client link'})).toBeNull();
  expect(btn('Simple view')).toHaveProperty('disabled',true);
});
it('erases recovery on backspace and reports a failed replacement without deleting the previous copy', () => {
  render(<App />);
  type(request);
  const original = Storage.prototype.setItem;
  const write = vi.spyOn(Storage.prototype,'setItem').mockImplementation(function (this:Storage,k:string,v:string){
    if (this===sessionStorage) throw new DOMException('Quota exceeded','QuotaExceededError');
    original.call(this,k,v);
  });
  type(edited);
  expect(loadDraftRecovery()?.composerText).toBe(request);
  expect(screen.getByText(/storage is blocked|not be saved|storage is unavailable|storage unavailable|cannot save|storage is full/i)).toBeTruthy();
  write.mockRestore();
  type('');
  expect(loadDraftRecovery()).toBeNull();
});
it('gives separate truncated projects separate ids and protects phase-only edits', () => {
  const clipped = (text:string) => appReducer({...INITIAL_STATE,cloudAllowed:true,composerText:text+'x'.repeat(MAX_REQUEST_CHARS)}, {type:'REVIEW_TRUNCATED'});
  const one=clipped(request),two=clipped(edited);
  expect(one.projectId).not.toBe(two.projectId);
  expect(one.cloudAllowed).toBe(false);
  expect(hasManualChanges({...draft,checklist:draft.checklist.map(c=>({...c,movedByPerson:true}))},[])).toBe(true);
});
it('restores twelve Unicode projects even when the exported backup exceeds 2 MB', async () => {
  const long = 'Build a website. '+'आ'.repeat(28500);
  const large = {...session,request:long,draft:createDraft(analyze(long)),conversation:{request:long,replies:[]}};
  for(let i=0;i<12;i++) expect(upsertSavedBrief({...large,projectId:'project-'+i}).ok).toBe(true);
  const entries=loadSavedBriefs();
  const file = new File([serializeBackup(entries)],'backup.json',{type:'application/json'});
  expect(file.size).toBeGreaterThan(2_000_000);
  localStorage.clear();
  const restore = vi.fn(mergeSavedBriefs);
  render(<SavedBriefsDrawer open entries={[]} canSaveCurrent={false} onSaveCurrent={vi.fn()} onLoadEntry={vi.fn()} onDeleteEntry={vi.fn()} onImportEntries={restore} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText(/Import saved briefs JSON/i),{target:{files:[file]}});
  await waitFor(()=>expect(restore).toHaveBeenCalledOnce());
  expect(loadSavedBriefs().map(x=>x.id)).toEqual(entries.map(x=>x.id));
  expect(loadSavedBriefs()[0]?.session.request).toEqual(long);
});
it('bounds the parser even if an oversized input bypasses the file picker', () => {
  const valid=serializeBackup([upsertSavedBrief(session).saved]);
  expect(parseBackupJson(valid+' '.repeat(16*1024*1024)).ok).toBe(false);
});
