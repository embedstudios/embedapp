'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/components/AppProvider';
import { Empty, Meta, Tag } from '@/components/ui';
import { canPreview, drawDocx, filePreview, type FilePrev } from '@/lib/filepreview';
import { isImage, removeProjectUpload, signTodoFiles, uploadProjectFile, TODO_FILE_ACCEPT, type Upload } from '@/lib/data';

/* Every file on the project in one place: what anyone added to the project
   itself (here, by the client or by Embed), what was attached to to-do
   comments, and the links Embed shared against the project's phases. Files
   added here go to the project's own folder; to-do attachments stay with
   their to-do and are only listed, with a link back to it. */
type Item = {
  key: string; kind: 'upload' | 'todo' | 'link'; name: string; mime: string; size: number; path: string | null; url: string | null;
  by: string; at: string | null; note: string; todoId?: string; upload?: Upload; tags: string[]; src: string;
};
/* Tabs: everything, then one per tag Embed has put on a file, then where a
   file came from. A tab with nothing in it isn't shown. */
const SOURCES = [['embed', 'From Embed'], ['client', 'From your team'], ['todo', 'From to-dos'], ['link', 'Links']] as const;

/* The picture on a grid card comes from the file itself (lib/filepreview.ts):
   the image, a PDF's first page, a Word document from its top, the thumbnail
   saved inside a PowerPoint or Excel file, the first lines of a text file.
   Made only once the card is near the screen. A file that gives nothing shows
   its type. */
function Preview({ item, href }: { item: Item; href?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const doc = useRef<HTMLSpanElement>(null);
  const [prev, setPrev] = useState<FilePrev>(null);
  const [drawn, setDrawn] = useState(false);
  const image = !!item.path && isImage(item.mime);
  const lazy = !!item.path && !image && canPreview(item.name, item.mime);
  useEffect(() => {
    if (!lazy || !href || !box.current) return;
    let on = true;
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      filePreview({ path: item.path!, url: href, name: item.name, mime: item.mime, size: item.size }).then(v => { if (on) setPrev(v); });
    }, { rootMargin: '200px' });
    io.observe(box.current);
    return () => { on = false; io.disconnect(); };
  }, [lazy, !!href, item.path]);
  useEffect(() => {
    if (prev?.kind !== 'docx' || !doc.current || !box.current) return;
    let off: (() => void) | undefined, on = true;
    drawDocx(prev.blob, doc.current, box.current).then(f => { if (on) { off = f; setDrawn(true); } else f(); }).catch(() => { if (on) setPrev(null); });
    return () => { on = false; off?.(); };
  }, [prev]);
  const label = item.kind === 'link' ? 'LINK' : ext(item.name);
  return (
    <span ref={box} className={'file-prev' + (prev ? ' is-doc' : '')}>
      {image && href ? <img src={href} alt="" loading="lazy" />
        : prev?.kind === 'img' ? <img src={prev.src} alt="" />
        : prev?.kind === 'text' ? <span className="file-text">{prev.text}</span>
        : prev?.kind === 'docx' ? <><span ref={doc} className="file-docx" aria-hidden="true" />{!drawn && <span className="file-type">{label}</span>}</>
        : <span className="file-type">{label}</span>}
    </span>
  );
}

const ext = (name: string) => (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || 'file').toUpperCase();
const size = (n: number) => (n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function Files() {
  const { detail, profile, refresh, toast } = useApp();
  const d = detail!;
  const [kind, setKind] = useState('all');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  useEffect(() => { try { if (localStorage.getItem('files_view') === 'list') setView('list'); } catch {} }, []);
  const pickView = (v: 'grid' | 'list') => { setView(v); try { localStorage.setItem('files_view', v); } catch {} };
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ key: string; name: string; error?: string }[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const who = (id: string | null, name: string, fromClient: boolean) => (id && id === profile?.id ? 'You' : name || (fromClient ? 'Client' : 'Embed'));

  const items: Item[] = [
    ...d.uploads.map(u => ({ key: 'u' + u.id, kind: 'upload' as const, name: u.name, mime: u.mime, size: u.size, path: u.path, url: null, by: who(u.authorId, u.authorName, u.fromClient), at: u.createdAt, note: '', upload: u, tags: u.tags, src: u.fromClient ? 'client' : 'embed' })),
    ...d.todos.flatMap(t => t.comments.flatMap(c => c.attachments.map(a => ({ key: 't' + a.path, kind: 'todo' as const, name: a.name, mime: a.mime, size: a.size, path: a.path, url: null, by: who(c.authorId, c.authorName, c.fromClient), at: c.createdAt, note: t.ref + ' ' + t.title, todoId: t.id, tags: [] as string[], src: 'todo' })))),
    ...d.files.filter(f => f.url).map(f => ({ key: 'l' + f.id, kind: 'link' as const, name: f.name, mime: '', size: 0, path: null, url: f.url, by: 'Embed', at: null, note: f.meta || '', tags: [] as string[], src: 'link' })),
  ].sort((a, b) => (a.at && b.at ? (a.at < b.at ? 1 : -1) : a.at ? -1 : b.at ? 1 : 0));

  /* Links to the stored files, signed for an hour, a hundred at a time. */
  const paths = items.map(i => i.path).filter(Boolean) as string[];
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let on = true;
    (async () => {
      const out: Record<string, string> = {};
      for (let i = 0; i < paths.length; i += 100) Object.assign(out, await signTodoFiles(paths.slice(i, i + 100)));
      if (on) setUrls(out);
    })();
    return () => { on = false; };
  }, [paths.join('|')]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tags = [...new Set(items.flatMap(i => i.tags))].sort((a, b) => a.localeCompare(b));
  const inTab = (i: Item, k: string) => k === 'all' || (k.startsWith('tag:') ? i.tags.includes(k.slice(4)) : i.src === k);
  const count = (k: string) => items.filter(i => inTab(i, k)).length;
  const tabs: [string, string][] = [['all', 'All files'], ...tags.map(t => ['tag:' + t, t] as [string, string]), ...SOURCES.map(([k, v]) => [k, v] as [string, string])].filter(([k]) => k === 'all' || count(k) > 0) as [string, string][];
  const tab = tabs.some(([k]) => k === kind) ? kind : 'all';
  const list = items.filter(i => inTab(i, tab) && words.every(w => (i.name + ' ' + i.note + ' ' + i.by + ' ' + i.tags.join(' ')).toLowerCase().includes(w)));

  const add = async (files: FileList | File[] | null) => {
    const picked = Array.from(files || []).slice(0, 20);
    if (!picked.length) return;
    const rows = picked.map(f => ({ key: crypto.randomUUID(), name: f.name }));
    setAdding(x => [...x, ...rows]);
    await Promise.all(picked.map((file, i) => uploadProjectFile(d.project.id, file)
      .then(() => setAdding(x => x.filter(r => r.key !== rows[i].key)))
      .catch(e => setAdding(x => x.map(r => (r.key === rows[i].key ? { ...r, error: (e as Error).message } : r))))));
    await refresh();
  };
  const remove = async (i: Item) => {
    if (!i.upload || busy || !confirm('Remove “' + i.name + '” from the project? This can’t be undone.')) return;
    setBusy(true);
    try { await removeProjectUpload(i.upload); await refresh(); toast('Removed.'); } catch { toast('That didn’t go through. Try again.'); }
    setBusy(false);
  };

  return (
    <div className="page" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <div className="page-head">
        <div>
          <h1>Files</h1>
          <p>Everything on this project in one place: files you or Embed add here, and files attached to to-dos. Add briefs, brand assets, photos, documents, anything the team should have.</p>
        </div>
        <button className="btn" onClick={() => picker.current?.click()}>Add files</button>
        <input ref={picker} type="file" multiple hidden accept={TODO_FILE_ACCEPT} onChange={e => { add(e.target.files); e.target.value = ''; }} />
      </div>

      {adding.length > 0 && (
        <ul className="attach-list">
          {adding.map(f => (
            <li key={f.key} className={f.error ? 'bad' : ''}>
              <span className="attach-ext">{f.error ? '!' : '…'}</span>
              <span className="grow"><b>{f.name}</b><small>{f.error || 'Uploading'}</small></span>
              {f.error && <button type="button" className="link" onClick={() => setAdding(x => x.filter(r => r.key !== f.key))}>Dismiss</button>}
            </li>
          ))}
        </ul>
      )}

      {items.length > 0 ? (
        <div className="stack" style={{ gap: 14 }}>
          <label className="search"><span className="sr">Search files</span><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search files" autoComplete="off" />{q && <button type="button" onClick={() => setQ('')} aria-label="Clear search">Clear</button>}</label>
          <div className="files-bar">
            <span className="seg seg-wide">{tabs.map(([k, v]) => <button key={k} aria-pressed={tab === k} onClick={() => setKind(k)}>{v} {count(k)}</button>)}</span>
            <span className="seg" role="group" aria-label="View"><button aria-pressed={view === 'grid'} onClick={() => pickView('grid')}>Grid</button><button aria-pressed={view === 'list'} onClick={() => pickView('list')}>List</button></span>
          </div>
          {list.length ? (view === 'grid' ? (
            <div className="file-grid">
              {list.map(i => {
                const href = i.url || (i.path ? urls[i.path] : undefined);
                return (
                  <div key={i.key} className="file-card">
                    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + i.name}><Preview item={i} href={href} /></a>
                    <div className="file-card-body">
                      <a href={href} target="_blank" rel="noopener noreferrer"><strong>{i.name}</strong></a>
                      <small><Meta parts={[i.kind === 'todo' ? 'To-do, from ' + i.by : i.kind === 'link' ? 'Shared by Embed' : 'Added by ' + i.by, i.at && day(i.at), i.size > 0 && size(i.size)]} /></small>
                      {i.kind === 'todo' && <small><Link href={'/todos/?id=' + i.todoId}>{i.note}</Link></small>}
                      {i.kind === 'link' && i.note && <small>{i.note}</small>}
                      {i.tags.length > 0 && <span className="file-tags">{i.tags.map(t => <button key={t} type="button" onClick={() => setKind('tag:' + t)}>{t}</button>)}</span>}
                      {i.upload && i.upload.authorId === profile?.id && <button type="button" className="link" disabled={busy} onClick={() => remove(i)}>Remove</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="card card-flush">
              {list.map(i => {
                const href = i.url || (i.path ? urls[i.path] : undefined);
                return (
                  <div key={i.key} className="row file-row">
                    {i.path && isImage(i.mime) && href ? <img className="file-thumb" src={href} alt="" loading="lazy" /> : <span className="attach-ext">{i.kind === 'link' ? 'LINK' : ext(i.name)}</span>}
                    <span className="grow">
                      <a href={href} target="_blank" rel="noopener noreferrer"><strong>{i.name}</strong></a>
                      <small><Meta parts={[i.kind === 'todo' ? 'To-do' : i.kind === 'link' ? 'Shared by Embed' : 'Added by ' + i.by, i.kind === 'todo' && 'from ' + i.by, i.at && day(i.at), i.size > 0 && size(i.size)]} /></small>
                      {i.kind === 'todo' && <small><Link href={'/todos/?id=' + i.todoId}>{i.note}</Link></small>}
                      {i.kind === 'link' && i.note && <small>{i.note}</small>}
                      {i.tags.length > 0 && <span className="file-tags">{i.tags.map(t => <button key={t} type="button" onClick={() => setKind('tag:' + t)}>{t}</button>)}</span>}
                    </span>
                    {i.upload && i.upload.authorId === profile?.id && <button type="button" className="link" disabled={busy} onClick={() => remove(i)}>Remove</button>}
                    <a className="btn btn-sm btn-quiet" href={href} target="_blank" rel="noopener noreferrer">Open</a>
                  </div>
                );
              })}
            </div>
          )
          ) : <div className="empty" style={{ padding: 24 }}><Tag tag="no-match">Nothing matches that</Tag></div>}
          <p className="hint">Images, PDFs, Word, Excel, PowerPoint, CSV and text files, up to 15 MB each. Drop files anywhere on this page to add them. For anything larger, share a link in a to-do or a message.</p>
        </div>
      ) : (
        <Empty title="No files yet">Add a brief, brand assets or anything the team should have. Files attached to to-dos show up here too.</Empty>
      )}
    </div>
  );
}
