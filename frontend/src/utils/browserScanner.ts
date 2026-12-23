import JSZip from 'jszip';

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.csv', '.json', '.log', '.ts', '.tsx', '.js', '.jsx',
  '.py', '.html', '.htm', '.css', '.scss', '.xml', '.yaml', '.yml', '.sql', '.ini', '.sh',
]);

const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp',
]);

export interface BrowserScanProgress {
  processed: number;
  total: number;
  currentFile: string;
}

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

async function computeSha256Browser(file: File): Promise<string | null> {
  if (file.size > 64 * 1024 * 1024 || !window.crypto?.subtle) return null;
  try {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(hashBuffer);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return null;
  }
}

async function computeImageDHashBrowser(file: File): Promise<string | null> {
  if (file.size > 20 * 1024 * 1024) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, 9, 8);
    bitmap.close();

    const data = ctx.getImageData(0, 0, 9, 8).data;
    const gray: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      gray.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }

    let bits = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const left = gray[y * 9 + x];
        const right = gray[y * 9 + x + 1];
        bits += left > right ? '1' : '0';
      }
    }

    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return null;
  }
}

async function extractTextBrowser(file: File, ext: string): Promise<string | null> {
  if (file.size === 0 || file.size > 12 * 1024 * 1024) return null;
  try {
    if (TEXT_EXTENSIONS.has(ext)) {
      const slice = file.slice(0, 8192);
      const txt = await slice.text();
      return txt.replace(/\0/g, '').trim().slice(0, 2500) || null;
    }
    if (ext === '.docx') {
      const buf = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buf);
      const xml = await zip.file('word/document.xml')?.async('string');
      if (!xml) return null;
      return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2500) || null;
    }
    if (ext === '.pdf') {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = '';
      const buf = new Uint8Array(await file.arrayBuffer());
      const doc = await pdfjs.getDocument({ data: buf, verbosity: 0 }).promise;
      const pages = Math.min(doc.numPages, 4);
      const parts: string[] = [];
      for (let p = 1; p <= pages; p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        parts.push(
          content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
        );
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 2500) || null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function scanBrowserFilesAndUpload(params: {
  fileList: FileList | File[];
  excludeHidden: boolean;
  signal?: AbortSignal;
  onProgress: (p: BrowserScanProgress) => void;
}): Promise<number> {
  const rawFiles = Array.from(params.fileList).filter((f) => {
    if (!params.excludeHidden) return true;
    const rel = f.webkitRelativePath || f.name;
    return !rel.split('/').some((seg) => seg.startsWith('.'));
  });

  if (rawFiles.length === 0) {
    throw new Error('The selected folder contains no readable files.');
  }

  const firstRel = rawFiles[0].webkitRelativePath || rawFiles[0].name;
  const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Selected Computer Folder';

  const startRes = await fetch('/api/scan/browser/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rootName, totalFiles: rawFiles.length }),
  });
  if (!startRes.ok) {
    const err = await startRes.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to start scan session');
  }
  const { scan } = await startRes.json();
  const scanId = scan.id as number;

  const batchSize = 20;
  for (let i = 0; i < rawFiles.length; i += batchSize) {
    if (params.signal?.aborted) {
      throw new Error('Scan cancelled by user.');
    }

    const slice = rawFiles.slice(i, i + batchSize);
    const payload = [];

    for (let j = 0; j < slice.length; j++) {
      const f = slice[j];
      const ext = getExtension(f.name);
      const relPath = f.webkitRelativePath || f.name;
      params.onProgress({
        processed: i + j,
        total: rawFiles.length,
        currentFile: relPath,
      });

      const [sha256Hash, perceptualHash, textSnippet] = await Promise.all([
        computeSha256Browser(f),
        IMAGE_EXTENSIONS.has(ext) ? computeImageDHashBrowser(f) : Promise.resolve(null),
        extractTextBrowser(f, ext),
      ]);

      payload.push({
        name: f.name,
        relativePath: relPath,
        sizeBytes: f.size,
        mimeType: f.type || '',
        modifiedAt: new Date(f.lastModified || Date.now()).toISOString(),
        sha256Hash,
        perceptualHash,
        textSnippet,
      });
    }

    const batchRes = await fetch(`/api/scan/browser/${scanId}/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: payload }),
    });
    if (!batchRes.ok) {
      const err = await batchRes.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to upload analyzed file batch');
    }

    params.onProgress({
      processed: Math.min(i + slice.length, rawFiles.length),
      total: rawFiles.length,
      currentFile: slice[slice.length - 1]?.name || '',
    });
  }

  const finRes = await fetch(`/api/scan/browser/${scanId}/finalize`, {
    method: 'POST',
  });
  if (!finRes.ok) {
    const err = await finRes.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to finalize scan');
  }

  return scanId;
}
