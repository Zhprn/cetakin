import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { FileText } from 'lucide-react';
import { fetchPreview } from '../lib/api';
import type { DocumentInfo } from '../types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const docCache = new Map<string, Promise<pdfjs.PDFDocumentProxy>>();

function loadPdf(docId: string) {
  let p = docCache.get(docId);
  if (!p) {
    // File diambil dengan header kunci perangkat, bukan URL publik
    p = fetchPreview(docId).then(async (b) => pdfjs.getDocument({ data: new Uint8Array(await b.arrayBuffer()) }).promise);
    p.catch(() => docCache.delete(docId));
    docCache.set(docId, p);
  }
  return p;
}

interface Props {
  doc: DocumentInfo;
  page: number;
  grayscale?: boolean;
  className?: string;
}

/** Thumbnail satu halaman dokumen: PDF dirender pdf.js, gambar ditampilkan langsung, DOCX tanpa pratinjau memakai placeholder. */
export function PageThumb({ doc, page, grayscale, className = '' }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const isPdf = doc.hasPreview && doc.kind !== 'image';

  useEffect(() => {
    if (!isPdf) return;
    let cancelled = false;
    let task: pdfjs.RenderTask | null = null;
    loadPdf(doc.id)
      .then(async (pdf) => {
        const pg = await pdf.getPage(page);
        if (cancelled || !canvas.current) return;
        const base = pg.getViewport({ scale: 1 });
        const scale = 240 / base.width;
        const vp = pg.getViewport({ scale });
        const c = canvas.current;
        c.width = vp.width;
        c.height = vp.height;
        task = pg.render({ canvasContext: c.getContext('2d')!, viewport: vp });
        await task.promise;
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc.id, page, isPdf]);

  const filter = grayscale ? 'grayscale(1) contrast(1.05)' : undefined;
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  useEffect(() => {
    if (doc.kind !== 'image' || !doc.hasPreview) return;
    let url: string | null = null;
    let cancelled = false;
    fetchPreview(doc.id)
      .then((b) => {
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setImgUrl(url);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.id, doc.kind, doc.hasPreview]);

  if (doc.kind === 'image' && doc.hasPreview && imgUrl) {
    return (
      <img
        src={imgUrl}
        alt={`${doc.name} halaman ${page}`}
        className={`h-full w-full bg-white object-contain ${className}`}
        style={{ filter }}
        draggable={false}
      />
    );
  }
  if (isPdf && !failed) {
    return <canvas ref={canvas} className={`h-full w-full bg-white object-contain ${className}`} style={{ filter }} />;
  }
  return (
    <div className={`flex h-full w-full flex-col items-center justify-center gap-1 bg-white text-slate-400 ${className}`}>
      <FileText className="h-7 w-7" />
      <span className="text-[10px] font-semibold">Hal {page}</span>
    </div>
  );
}
