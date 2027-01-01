export interface DownloadableFile {
  path: string;
  content: string;
}

function mimeTypeForFile(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html;charset=utf-8';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'text/css;charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json;charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return 'application/javascript;charset=utf-8';
  }
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.jsx')) {
    return 'text/plain;charset=utf-8';
  }
  if (lower.endsWith('.py') || lower.endsWith('.md') || lower.endsWith('.txt')) {
    return 'text/plain;charset=utf-8';
  }
  if (lower.endsWith('.svg')) return 'image/svg+xml;charset=utf-8';
  return 'application/octet-stream';
}

function triggerBlobDownload(blob: Blob, filename: string): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

export function downloadSingleFile(filePath: string, content: string): boolean {
  const cleanName = filePath.split('/').pop() || 'dosya.txt';
  try {
    const win = window as Window & {
      AndroidWeb?: {
        downloadFile?: (filename: string, content: string) => boolean;
        saveFileToDownloads?: (filename: string, content: string) => boolean;
      };
    };
    if (win.AndroidWeb?.saveFileToDownloads?.(cleanName, content)) return true;
    if (win.AndroidWeb?.downloadFile?.(cleanName, content)) return true;
  } catch {
    // fall through to browser download
  }

  const blob = new Blob([content], { type: mimeTypeForFile(cleanName) });
  return triggerBlobDownload(blob, cleanName);
}

// Precompute CRC32 table for pure-TS offline ZIP archive creation
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Packages multiple virtual files into a standard PKZIP (Store / UTF-8) archive
 * without external dependencies so it works 100% offline on mobile and desktop.
 */
export function buildZipBlob(files: DownloadableFile[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const seenPaths = new Set<string>();
  let entryCount = 0;

  for (const file of files) {
    const rawNorm = file.path.replace(/\\/g, '/').replace(/^\/+/, '') || `dosya-${entryCount + 1}.txt`;
    if (seenPaths.has(rawNorm)) continue;
    seenPaths.add(rawNorm);

    const nameBytes = encoder.encode(rawNorm);
    const dataBytes = encoder.encode(file.content ?? '');
    const fileCrc = crc32(dataBytes);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed to extract
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression: 0 (store)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, fileCrc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Compression: store
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, fileCrc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
    entryCount += 1;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entryCount, true);
  ev.setUint16(10, entryCount, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const combinedParts: Array<Uint8Array<ArrayBuffer>> = [
    ...localParts.map((p) => new Uint8Array(p)),
    ...centralParts.map((p) => new Uint8Array(p)),
    new Uint8Array(eocd),
  ];
  return new Blob(combinedParts, { type: 'application/zip' });
}

export function downloadFilesAsZip(zipFilename: string, files: DownloadableFile[]): boolean {
  if (files.length === 0) return false;
  const safeZip = zipFilename.toLowerCase().endsWith('.zip') ? zipFilename : `${zipFilename}.zip`;
  const blob = buildZipBlob(files);
  return triggerBlobDownload(blob, safeZip);
}
