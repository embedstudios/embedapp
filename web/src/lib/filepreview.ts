/* What a file itself looks like, for the Files grid: no drawn stand-ins.
     image                 the image
     PDF                   its first page (pdf.js; the worker is the copy in
                           public/, which must match the installed pdfjs-dist)
     Word (.docx)          the document, laid out by docx-preview and shown
                           from the top of page one
     PowerPoint, Excel     the thumbnail the app saved inside the file, when
                           there is one
     text, CSV             the first lines
   Everything is made in the browser, only when a card is near the screen and
   one file at a time. A PDF's picture is kept in localStorage and other
   files' bytes in the Cache API, so a file is fetched once per browser. Any
   failure gives null and the card shows the plain file-type tile. */
export type FilePrev = { kind: 'img'; src: string } | { kind: 'docx'; blob: Blob } | { kind: 'text'; text: string } | null;
type Source = { path: string; url: string; name: string; mime: string; size: number };

const mem = new Map<string, Promise<FilePrev>>();
let chain: Promise<unknown> = Promise.resolve();
const ext = (name: string) => (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toLowerCase();

async function pdfPage(path: string, url: string): Promise<string | null> {
  try { const v = localStorage.getItem('pdfthumb:' + path); if (v) return v; } catch {}
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({ url, disableAutoFetch: true, disableStream: true });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 520 / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const out = canvas.toDataURL('image/webp', 0.72);
    try { localStorage.setItem('pdfthumb:' + path, out); } catch {}
    return out;
  } finally { task.destroy().catch(() => {}); }
}

async function bytes(path: string, url: string): Promise<Blob> {
  const key = '/_file-preview/' + path;
  let cache: Cache | null = null;
  try { cache = await caches.open('file-previews'); const hit = await cache.match(key); if (hit) return await hit.blob(); } catch {}
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const b = await r.blob();
  try { await cache?.put(key, new Response(b)); } catch {}
  return b;
}

async function make(f: Source): Promise<FilePrev> {
  const e = ext(f.name);
  if (f.mime === 'application/pdf' || e === 'pdf') { const src = await pdfPage(f.path, f.url); return src ? { kind: 'img', src } : null; }
  if (f.size > 12 * 1048576) return null;
  if (e === 'docx') return { kind: 'docx', blob: await bytes(f.path, f.url) };
  if (e === 'pptx' || e === 'xlsx') {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await bytes(f.path, f.url));
    const t = zip.file(/^docProps\/thumbnail\.(jpe?g|png)$/i)[0];
    return t ? { kind: 'img', src: URL.createObjectURL(await t.async('blob')) } : null;
  }
  if (e === 'txt' || e === 'csv' || f.mime.startsWith('text/')) return { kind: 'text', text: (await (await bytes(f.path, f.url)).slice(0, 4000).text()).slice(0, 1600) };
  return null;
}

export const canPreview = (name: string, mime: string) => mime === 'application/pdf' || mime.startsWith('text/') || ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'csv'].includes(ext(name));

export function filePreview(f: Source): Promise<FilePrev> {
  const hit = mem.get(f.path);
  if (hit) return hit;
  const next = chain.then(() => make(f)).catch(() => null);
  chain = next;
  mem.set(f.path, next);
  return next;
}

/** Lay a Word document out inside `el`, then scale it to the width of `box`. */
export async function drawDocx(blob: Blob, el: HTMLElement, box: HTMLElement) {
  const { renderAsync } = await import('docx-preview');
  await renderAsync(blob, el, undefined, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: true, renderFootnotes: false, renderEndnotes: false, useBase64URL: true });
  const page = el.querySelector('section') as HTMLElement | null;
  if (!page) throw new Error('empty');
  const fit = () => { const w = page.offsetWidth || 816; el.style.width = w + 'px'; el.style.transform = 'scale(' + box.clientWidth / w + ')'; };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(box);
  return () => ro.disconnect();
}
