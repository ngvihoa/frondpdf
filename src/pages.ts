import { WorkspaceError } from './workspace-error';

export type FileKind = 'pdf' | 'jpeg' | 'png' | 'webp' | 'avif';

export interface SourceFile {
  id: string;
  file: File;
  kind: FileKind;
}

export interface PageRef {
  id: string;
  sourceId: string;
  index: number;
  rotation: number;
}

export function fileKind(bytes: Uint8Array): FileKind | 'animated-image' | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return 'png';
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    return tag(12) === 'VP8X' && (bytes[20] & 0x02) !== 0 ? 'animated-image' : 'webp';
  }
  if (bytes.length >= 16 && tag(4) === 'ftyp') {
    const boxSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
    const brands = [tag(8)];
    for (let offset = 16; offset + 4 <= Math.min(boxSize, bytes.length); offset += 4) brands.push(tag(offset));
    if (brands.includes('avis')) return 'animated-image';
    if (brands.includes('avif')) return 'avif';
  }
  if (new TextDecoder().decode(bytes).includes('%PDF-')) return 'pdf';
}

export function parseRanges(value: string, pageCount: number): number[] {
  const pages = new Set<number>();
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) throw new WorkspaceError('invalidRange');
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (first < 1 || last < first || last > pageCount) {
      throw new WorkspaceError('rangeBounds');
    }
    for (let page = first; page <= last; page++) pages.add(page - 1);
  }
  return [...pages].sort((first, second) => first - second);
}

export function filenameStem(input: string): string {
  const plain = input.trim().replace(/\.(?:pdf|zip)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
  return plain.slice(0, 120).replace(/[. ]+$/, '') || 'frondpdf';
}
