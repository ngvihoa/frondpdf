export type FileKind = 'pdf' | 'jpeg' | 'png';
export type PaperSize = 'original' | 'a4';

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

export function fileKind(bytes: Uint8Array): FileKind | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return 'png';
  if (new TextDecoder().decode(bytes).includes('%PDF-')) return 'pdf';
}

export function parseRanges(value: string, pageCount: number): number[] {
  const pages = new Set<number>();
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) throw new Error('Nhập số trang hoặc khoảng trang, ví dụ 1–3, 7.');
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (first < 1 || last < first || last > pageCount) {
      throw new Error(`Chọn các trang từ 1 đến ${pageCount}, theo thứ tự tăng dần trong mỗi khoảng.`);
    }
    for (let page = first; page <= last; page++) pages.add(page - 1);
  }
  return [...pages].sort((first, second) => first - second);
}

export function filenameStem(input: string): string {
  const plain = input.trim().replace(/\.(?:pdf|zip)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
  return plain.slice(0, 120).replace(/[. ]+$/, '') || 'tai-lieu';
}
