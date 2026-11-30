'use client';

import { useEffect, useRef, useState } from 'react';
import { isImage } from '@/lib/data';
import { canPreview, drawDocx, filePreview, type FilePrev } from '@/lib/filepreview';

/* The picture of a file, taken from the file itself (lib/filepreview.ts): the
   image, a PDF's first page, a Word document from its top, the thumbnail
   saved inside a PowerPoint or Excel file, the first lines of a text file.
   Made only once it is near the screen. A file that gives nothing shows its
   type (`label`). Used on the Files grid and on to-do comments. */
export function FilePreview({ path, url, name, mime, size, label }: { path: string | null; url?: string | null; name: string; mime: string; size: number; label: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const doc = useRef<HTMLSpanElement>(null);
  const [prev, setPrev] = useState<FilePrev>(null);
  const [drawn, setDrawn] = useState(false);
  const image = !!path && isImage(mime);
  const lazy = !!path && !image && canPreview(name, mime);
  useEffect(() => {
    if (!lazy || !url || !box.current) return;
    let on = true;
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      filePreview({ path: path!, url, name, mime, size }).then(v => { if (on) setPrev(v); });
    }, { rootMargin: '200px' });
    io.observe(box.current);
    return () => { on = false; io.disconnect(); };
  }, [lazy, !!url, path]);
  useEffect(() => {
    if (prev?.kind !== 'docx' || !doc.current || !box.current) return;
    let off: (() => void) | undefined, on = true;
    drawDocx(prev.blob, doc.current, box.current).then(f => { if (on) { off = f; setDrawn(true); } else f(); }).catch(() => { if (on) setPrev(null); });
    return () => { on = false; off?.(); };
  }, [prev]);
  return (
    <span ref={box} className={'file-prev' + (prev ? ' is-doc' : '')}>
      {image && url ? <img src={url} alt="" loading="lazy" />
        : prev?.kind === 'img' ? <img src={prev.src} alt="" />
        : prev?.kind === 'text' ? <span className="file-text">{prev.text}</span>
        : prev?.kind === 'docx' ? <><span ref={doc} className="file-docx" aria-hidden="true" />{!drawn && <span className="file-type">{label}</span>}</>
        : <span className="file-type">{label}</span>}
    </span>
  );
}
