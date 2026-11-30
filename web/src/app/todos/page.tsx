'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useApp } from '@/components/AppProvider';
import { Empty, Icon, Linked, Meta, Pill, Tag, type Tone } from '@/components/ui';
import { addTodo, commentTodo, isImage, openUrl, signTodoFiles, subscribeRetainer, tidyDictation, todoAction, uploadTodoFile, TODO_FILE_ACCEPT, TODO_FILES_PER_COMMENT, type Attachment, type Todo } from '@/lib/data';
import { useDictation } from '@/lib/dictation';
import { FilePreview } from '@/components/FilePreview';
import { canPreview } from '@/lib/filepreview';
import { dayMonth, msgTime } from '@/lib/format';
import { dur, isRetainer, studioName, TODO_LABEL } from '@/lib/retainer';

const TONE: Record<Todo['status'], Tone> = { open: 'mute', progress: 'info', review: 'mint', done: 'good' };
const FILTERS = [['all', 'All'], ['active', 'Active'], ['review', 'Ready for you'], ['done', 'Done']] as const;
const SORTS = [['new', 'Newest first'], ['old', 'Oldest first'], ['updated', 'Recently updated'], ['due', 'Due date'], ['urgent', 'Urgent first']] as const;
const SORT: Record<(typeof SORTS)[number][0], (a: Todo, b: Todo) => number> = {
  new: (a, b) => (a.createdAt < b.createdAt ? 1 : -1),
  old: (a, b) => (a.createdAt < b.createdAt ? -1 : 1),
  updated: (a, b) => ((a.updatedAt || a.createdAt) < (b.updatedAt || b.createdAt) ? 1 : -1),
  /* Dated ones first, soonest at the top; the rest newest first. */
  due: (a, b) => (a.dueOn && b.dueOn ? (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0) : a.dueOn ? -1 : b.dueOn ? 1 : 0) || (a.createdAt < b.createdAt ? 1 : -1),
  urgent: (a, b) => (a.priority === b.priority ? 0 : a.priority === 'urgent' ? -1 : 1) || (a.createdAt < b.createdAt ? 1 : -1),
};

function Todos() {
  const { detail, refresh } = useApp();
  const d = detail!;
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get('id');
  const composing = params.get('new') === '1';
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>('new');
  const [q, setQ] = useState('');
  useEffect(() => subscribeRetainer(d.project.id, () => { refresh(); }), [d.project.id]);

  if (!isRetainer(d)) return <div className="page"><Empty title="No to-dos on this project">To-dos are for retainer work.</Empty></div>;
  const of = (k: string) => d.todos.filter(t => (k === 'all' ? true : k === 'active' ? t.status === 'open' || t.status === 'progress' : t.status === k));
  /* Searching looks through every to-do, whatever its status: the title,
     reference, details and comments. */
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (t: Todo) => [t.ref, t.title, t.details, ...t.comments.map(c => c.body)].join(' ').toLowerCase();
  const list = (words.length ? d.todos.filter(t => { const h = hay(t); return words.every(w => h.includes(w)); }) : of(filter)).slice().sort(SORT[sort]);
  const selected = d.todos.find(t => t.id === id) || (!composing ? of('review')[0] || list[0] : null) || null;
  const go = (q: string) => router.replace('/todos/' + q, { scroll: false });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>To-dos</h1>
          <p>Add anything you need from the team, any day. Embed picks it up, keeps you posted here, and sends it back for you to check.</p>
        </div>
        <button className="btn" onClick={() => go('?new=1')}>Add a to-do</button>
      </div>
      <div className="split">
        <div className="stack" style={{ gap: 14 }}>
          <label className="search"><span className="sr">Search to-dos</span><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search to-dos" autoComplete="off" />{q && <button type="button" onClick={() => setQ('')} aria-label="Clear search">Clear</button>}</label>
          {words.length ? <p className="hint" role="status" style={{ margin: 0 }}>{list.length} of {d.todos.length} to-dos match, across every status.</p>
            : <span className="seg seg-wide">{FILTERS.map(([k, v]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{v} {of(k).length}</button>)}</span>}
          {d.todos.length > 1 && <label className="sortby"><span>Sort</span><select value={sort} onChange={e => setSort(e.target.value as (typeof SORTS)[number][0])}>{SORTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          {list.length ? (
            <div className="card card-flush">
              {list.map((t, i) => (
                <button key={t.id} className="row" aria-current={!composing && selected?.id === t.id} onClick={() => go('?id=' + t.id)} style={{ animation: `up .45s var(--ease) ${i * 40}ms both` }}>
                  <span className={'tick ' + (t.status === 'done' ? 'done' : t.status === 'review' ? 'review' : t.status === 'progress' ? 'progress' : '')}>{t.status === 'done' ? '✓' : ''}</span>
                  <span className="grow"><strong>{t.title}</strong><small><Meta parts={[t.ref, t.priority === 'urgent' && 'urgent', t.dueOn && 'by ' + dayMonth(t.dueOn), t.comments.length > 0 && t.comments.length + (t.comments.length === 1 ? ' comment' : ' comments')]} /></small></span>
                  {t.status === 'review' ? <Pill tone="mint">Check it</Pill> : <Pill tone={TONE[t.status]}>{TODO_LABEL[t.status]}</Pill>}
                </button>
              ))}
            </div>
          ) : <div className="empty" style={{ padding: 24 }}><Tag tag="inbox-zero">{words.length ? 'No to-dos match that search' : filter === 'review' ? 'Nothing waiting for you to check' : filter === 'done' ? 'Nothing done yet' : filter === 'all' ? 'No to-dos yet' : 'No open to-dos'}</Tag></div>}
          <div className="card stack" style={{ gap: 12 }}>
            <Tag tag="how-it-works" />
            <ol className="stack" style={{ gap: 8, margin: 0, paddingLeft: 18, fontSize: 14 }}>
              <li><b>Add</b> what you need. Mark it urgent if it can’t wait.</li>
              <li><b>Embed</b> picks it up, comments here and logs the time it takes.</li>
              <li><b>Check</b> it when it’s ready: mark it done, or send it back with a note.</li>
            </ol>
          </div>
        </div>
        {composing ? <TodoForm onDone={newId => go(newId ? '?id=' + newId : '')} /> : selected ? <TodoDetail key={selected.id} t={selected} /> : null}
      </div>
    </div>
  );
}

const ext = (name: string) => (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || 'file').toUpperCase();
const size = (n: number) => (n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const Mic = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>;

/** The files on a comment: pictures as thumbnails, documents as a card with a
    preview taken from the file (components/FilePreview), anything else as a named chip. */
function Files({ items, urls }: { items: Attachment[]; urls: Record<string, string> }) {
  return (
    <div className="files">
      {items.map(a => {
        const url = urls[a.path];
        return isImage(a.mime)
          ? <a key={a.path} className="file-img" href={openUrl(url, a.name)} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + a.name}>{url ? <img src={url} alt={a.name} loading="lazy" /> : <span />}</a>
          : canPreview(a.name, a.mime)
            ? <a key={a.path} className="file-doc" href={openUrl(url, a.name)} target="_blank" rel="noopener noreferrer"><FilePreview path={a.path} url={url} name={a.name} mime={a.mime} size={a.size} label={ext(a.name)} /><span className="file-doc-body"><b>{a.name}</b><small>{size(a.size)}</small></span></a>
            : <a key={a.path} className="file-chip" href={openUrl(url, a.name)} target="_blank" rel="noopener noreferrer"><span className="attach-ext">{ext(a.name)}</span><span><b>{a.name}</b><small>{size(a.size)}</small></span></a>;
      })}
    </div>
  );
}

function TodoDetail({ t }: { t: Todo }) {
  const { detail, profile, refresh, toast, celebrate } = useApp();
  const d = detail!;
  const lead = d.project.leadName;
  const [draft, setDraft] = useState('');
  const [back, setBack] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [t.comments.length]);
  const mins = d.time.filter(e => e.todoId === t.id && !e.running).reduce((n, e) => n + e.minutes, 0);
  const working = d.time.filter(e => e.todoId === t.id && e.running);
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); await refresh(); if (ok) toast(ok); }
    catch (e) { toast((e as Error).message === "can't withdraw" ? 'Only an open to-do you added can be withdrawn.' : 'That didn’t go through. Try again.'); }
    setBusy(false);
  };
  /* Files picked for the next comment: uploaded straight away, sent with it. */
  const [files, setFiles] = useState<{ key: string; name: string; done?: Attachment; error?: string }[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  /* The box grows with what is typed or dictated, up to its CSS max-height. */
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = box.current; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 140) + 'px'; }, [draft]);
  const uploading = files.some(f => !f.done && !f.error);
  const ready = files.filter(f => f.done).map(f => f.done!);
  const addFiles = (list: FileList | File[] | null) => {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    const room = TODO_FILES_PER_COMMENT - files.filter(f => !f.error).length;
    if (picked.length > room) toast('Up to ' + TODO_FILES_PER_COMMENT + ' files on one comment.');
    for (const file of picked.slice(0, Math.max(0, room))) {
      const key = crypto.randomUUID();
      setFiles(x => [...x, { key, name: file.name }]);
      uploadTodoFile(d.project.id, t.id, file)
        .then(done => setFiles(x => x.map(f => (f.key === key ? { ...f, done, name: done.name } : f))))
        .catch(e => setFiles(x => x.map(f => (f.key === key ? { ...f, error: (e as Error).message } : f))));
    }
  };
  /* Links to the files already on this to-do, signed for an hour. */
  const paths = t.comments.flatMap(c => c.attachments.map(a => a.path)).concat(ready.map(a => a.path));
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => { let on = true; signTodoFiles(paths).then(u => { if (on) setUrls(u); }); return () => { on = false; }; }, [paths.join('|')]);

  /* Voice: words land in the box as they are spoken, after whatever was typed.
     After a pause the studio's server tidies them and offers the result. */
  const base = useRef('');
  const [tidy, setTidy] = useState<{ spoken: string; clean: string; base: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const join = (a: string, b: string) => (a.trim() ? a.replace(/\s+$/, '') + ' ' : '') + b;
  const voice = useDictation({
    onText: spoken => setDraft(join(base.current, spoken)),
    onDone: async spoken => {
      if (spoken.length < 12) return;
      const at = base.current;
      setChecking(true);
      const clean = await tidyDictation(spoken, t.title);
      setChecking(false);
      if (clean && clean !== spoken) setTidy({ spoken, clean, base: at });
    },
  });
  const speak = () => { if (voice.listening) return voice.stop(); base.current = draft; setTidy(null); voice.start(); };

  const comment = () => {
    const b = draft.trim();
    if ((!b && !ready.length) || uploading) return;
    if (voice.listening) voice.stop();
    const sent = ready;
    setDraft(''); setFiles([]); setTidy(null);
    act(() => commentTodo(d.project.id, t.id, b, sent));
  };
  return (
    <article className="card stack split-detail" style={{ gap: 16 }}>
      <div className="section-head"><span className="eyebrow"><Meta parts={[t.ref, t.fromClient ? 'added by ' + (t.createdBy === profile?.id ? 'you' : t.byName) : 'added by ' + studioName(t.byName, lead), msgTime(t.createdAt)]} /></span><Pill tone={TONE[t.status]}>{TODO_LABEL[t.status]}</Pill></div>
      <h2 style={{ fontSize: 26 }}>{t.title}</h2>
      {t.details && <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><Linked text={t.details} /></p>}
      <p className="hint"><Meta parts={[t.priority === 'urgent' && 'Urgent', t.dueOn && 'Wanted by ' + dayMonth(t.dueOn), mins > 0 && dur(mins) + ' logged', working.length > 0 && working.map(e => e.personName).join(', ') + ' on it now']} /></p>
      {t.status === 'review' && (
        <div className="callout stack" style={{ gap: 10 }}>
          <strong>Ready for you to check</strong>
          {back === null ? (
            <div className="actions">
              <button className="btn" disabled={busy} onClick={() => act(async () => { await todoAction(t.id, 'approve'); await celebrate('Done', 'signed-off', t.ref + ' ' + t.title); })}>Mark done</button>
              <button className="btn btn-quiet" disabled={busy} onClick={() => setBack('')}>Send back</button>
            </div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              <label className="field"><span>What needs changing?</span><textarea rows={3} value={back} onChange={e => setBack(e.target.value)} autoFocus /></label>
              <div className="actions">
                <button className="btn" disabled={busy || back.trim().length < 3} onClick={() => act(() => todoAction(t.id, 'reopen', back.trim()), 'Sent back to the team.').then(() => setBack(null))}>Send back</button>
                <button className="link" onClick={() => setBack(null)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="stack" style={{ gap: 10 }}>
        <span className="eyebrow">Comments</span>
        {t.comments.length ? t.comments.map(c => (
          <div key={c.id} className={'bubble' + (c.fromClient ? ' me' : '')}>{c.body && <p><Linked text={c.body} /></p>}{c.attachments.length > 0 && <Files items={c.attachments} urls={urls} />}<small><Meta parts={[!c.fromClient ? studioName(c.authorName, lead) : c.authorId === profile?.id ? 'You' : c.authorName, msgTime(c.createdAt)]} /></small></div>
        )) : <p className="hint">No comments yet. Add details, links or questions for the team.</p>}
        <div ref={end} />
        {files.length > 0 && (
          <ul className="attach-list">
            {files.map(f => (
              <li key={f.key} className={f.error ? 'bad' : ''}>
                {f.done && isImage(f.done.mime) && urls[f.done.path] ? <img src={urls[f.done.path]} alt="" /> : <span className="attach-ext">{f.error ? '!' : f.done ? ext(f.done.name) : '…'}</span>}
                <span className="grow"><b>{f.name}</b><small>{f.error || (f.done ? size(f.done.size) : 'Uploading')}</small></span>
                <button type="button" className="link" onClick={() => setFiles(x => x.filter(y => y.key !== f.key))} aria-label={'Remove ' + f.name}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {tidy && (
          <div className="callout stack" style={{ gap: 8 }} role="status">
            <strong>Tidied from what you said</strong>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{tidy.clean}</p>
            <div className="actions">
              <button className="btn btn-sm" onClick={() => { setDraft(join(tidy.base, tidy.clean)); setTidy(null); }}>Use this</button>
              <button className="link" onClick={() => setTidy(null)}>Keep mine</button>
            </div>
          </div>
        )}
        {(voice.listening || checking || voice.error) && <p className={'hint voice-line' + (voice.listening ? ' on' : '')} role="status">{voice.error || (voice.listening ? 'Listening. Pause when you’re done, or tap the microphone to stop.' : 'Checking what you said…')}</p>}
        <div className="composer composer-rich" style={{ padding: 0, border: 0 }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
          <input ref={picker} type="file" multiple hidden accept={TODO_FILE_ACCEPT} onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" className="icon-btn" onClick={() => picker.current?.click()} aria-label="Attach a file" title="Attach images, PDFs or documents"><Icon name="AuthoringAttach" size={18} /></button>
          <textarea ref={box} rows={1} value={draft} placeholder={voice.listening ? 'Speak now…' : 'Write a comment'} onChange={e => setDraft(e.target.value)} onPaste={e => { const fs = Array.from(e.clipboardData.files); if (fs.length) { e.preventDefault(); addFiles(fs); } }} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); comment(); } }} />
          {voice.supported && <button type="button" className={'icon-btn' + (voice.listening ? ' live' : '')} onClick={speak} aria-pressed={voice.listening} aria-label={voice.listening ? 'Stop voice input' : 'Speak your comment'} title={voice.listening ? 'Stop' : 'Speak instead of typing'}><Mic /></button>}
          <button className="btn btn-sm" disabled={busy || uploading || (!draft.trim() && !ready.length)} onClick={comment}>{uploading ? 'Uploading' : 'Send'}</button>
        </div>
      </div>
      {t.status === 'open' && t.createdBy === profile?.id && <button className="link" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => { if (confirm('Withdraw ' + t.ref + '? The team hasn’t started it.')) act(() => todoAction(t.id, 'withdraw'), 'Withdrawn.'); }}>Withdraw this to-do</button>}
    </article>
  );
}

function TodoForm({ onDone }: { onDone: (id?: string) => void }) {
  const { detail, refresh, toast } = useApp();
  const d = detail!;
  const [f, setF] = useState({ title: '', details: '', priority: 'normal' as 'normal' | 'urgent', dueOn: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.title.trim().length < 3 || busy) return;
    setBusy(true);
    try { const id = await addTodo(d.project.id, f); await refresh(); toast('Added. The team has been told.'); onDone(id); }
    catch { toast('Couldn’t add it. Try again.'); setBusy(false); }
  };
  return (
    <form className="card stack split-detail" style={{ gap: 18 }} onSubmit={submit}>
      <h2 style={{ fontSize: 26 }}>Add a to-do</h2>
      <label className="field"><span>What do you need?</span><input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Update the homepage banner for the November offer" autoFocus /></label>
      <label className="field"><span>Details (optional)</span><textarea rows={4} value={f.details} onChange={e => setF({ ...f, details: e.target.value })} placeholder="Copy, links, where it goes, anything the team should know." /></label>
      <div className="field"><span>Priority</span><div className="chips">{(['normal', 'urgent'] as const).map(p => <button type="button" key={p} className="chip" aria-pressed={f.priority === p} onClick={() => setF({ ...f, priority: p })}>{p === 'normal' ? 'Normal' : 'Urgent'}</button>)}</div></div>
      <label className="field"><span>Wanted by (optional)</span><input type="date" value={f.dueOn} onChange={e => setF({ ...f, dueOn: e.target.value })} /></label>
      <div className="actions"><button className="btn" disabled={busy || f.title.trim().length < 3}>{busy ? 'Adding…' : 'Add to-do'}</button><button type="button" className="link" onClick={() => onDone()}>Cancel</button></div>
    </form>
  );
}

export default function Page() { return <Suspense><Todos /></Suspense>; }
