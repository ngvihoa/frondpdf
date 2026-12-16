import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { PageRef, SourceFile } from './pages';
import type { PdfPreview } from './pdf-preview';
import { WorkspaceError } from './workspace-error';

export type TextFormat = 'txt' | 'md';
type Run = { text: string; x: number; y: number; width: number; size: number; rtl: boolean };
type Line = { text: string; y: number; size: number };

function joinRuns(runs: Run[]): Line {
  const rtl = runs.every((run) => run.rtl);
  const ordered = rtl ? runs.toReversed() : runs;
  let text = '';
  let size = 0;
  let previous: Run | undefined;
  for (const run of ordered) {
    const gap = previous ? rtl ? previous.x - run.x - run.width : run.x - previous.x - previous.width : 0;
    if (gap > run.size * .16 && text && !/\s$/.test(text) && !/^\s/.test(run.text)) text += ' ';
    text += run.text;
    size = Math.max(size, run.size);
    previous = run;
  }
  return { text: text.trim(), y: runs[0].y, size };
}

function readingOrder(rows: Run[][]): Line[] {
  const result: Line[] = [];
  const splitRows = rows.map((row) => {
    const gaps = row.slice(1).map((run, index) => {
      const previous = row[index];
      return { after: index + 1, left: previous.x + previous.width, right: run.x };
    }).filter(({ left, right }) => right - left >= Math.max(24, row[0].size * 2.5));
    return gaps.length === 1 && row.every((run) => !run.rtl) ? gaps[0] : undefined;
  });

  for (let index = 0; index < rows.length;) {
    const first = splitRows[index];
    let end = index + 1;
    if (first) {
      let left = first.left;
      let right = first.right;
      while (end < rows.length) {
        const split = splitRows[end];
        if (!split) break;
        left = Math.max(left, split.left);
        right = Math.min(right, split.right);
        if (right - left < 12) break;
        end++;
      }
    }
    if (end - index >= 3) {
      // Reorder a contiguous block only when at least three rows share a gutter.
      for (const side of ['left', 'right'] as const) {
        for (let row = index; row < end; row++) {
          const middle = splitRows[row]!.after;
          result.push(joinRuns(side === 'left' ? rows[row].slice(0, middle) : rows[row].slice(middle)));
        }
      }
      index = end;
    } else {
      result.push(joinRuns(rows[index++]));
    }
  }
  return result;
}

function pageLines(items: TextItem[]) {
  const runs: Run[] = [];
  for (const item of items) {
    // PDF.js may emit a synthetic space spanning the entire gutter.
    if (!item.str.trim() || !item.transform.every(Number.isFinite)) continue;
    const [xScale, xSkew, ySkew, yScale, x, y] = item.transform;
    if (Math.abs(xSkew) > Math.abs(xScale) * .1 || Math.abs(ySkew) > Math.abs(yScale) * .1 || item.dir === 'ttb') {
      // Preserve PDF.js stream order for mixed orientations instead of fitting them to a horizontal grid.
      return items.map(({ str, height }, index) => ({ text: str.trim(), size: height, y: -index })).filter((line) => line.text);
    }
    runs.push({ text: item.str, x, y, width: item.width, size: Math.max(1, Math.abs(yScale)), rtl: item.dir === 'rtl' });
  }
  runs.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Run[][] = [];
  for (const run of runs) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y - run.y) <= Math.max(2, Math.min(row[0].size, run.size) * .3)) row.push(run);
    else rows.push([run]);
  }
  return readingOrder(rows.map((row) => row.sort((a, b) => a.x - b.x))).filter((line) => line.text);
}

function markdown(lines: Line[]) {
  const sizes = lines.map(({ size }) => size).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor((sizes.length - 1) / 2)];
  const escape = (text: string) => text.replace(/[\\`*_{}\[\]<>#|~]/g, '\\$&')
    .replace(/^([+-]|\d+[.)])(?=\s)/, '\\$&');
  const output: string[] = [];
  let previous: Line | undefined;
  for (const line of lines) {
    const bullet = /^[•▪◦]\s*(.+)$/.exec(line.text);
    const heading = lines.length > 1 && line.size >= bodySize * 1.4 && line.text.length <= 100;
    if (previous && (heading || line.y > previous.y || previous.y - line.y > bodySize * 1.7)) output.push('');
    output.push(heading ? `## ${escape(line.text)}\n` : bullet ? `- ${escape(bullet[1])}` : escape(line.text));
    previous = line;
  }
  return output.join('\n').trim();
}

export async function exportPageText(
  pages: PageRef[], sources: ReadonlyMap<string, SourceFile>, renderer: PdfPreview,
  format: TextFormat, signal: AbortSignal, progress: (completed: number, total: number) => void,
) {
  const content: string[] = [];
  let skipped = 0;
  let characters = 0;
  for (const [index, page] of pages.entries()) {
    signal.throwIfAborted();
    const source = sources.get(page.sourceId);
    const lines = source?.kind === 'pdf' ? pageLines(await renderer.readText(source.id, page.index, signal)) : [];
    if (lines.length) {
      const text = format === 'md' ? markdown(lines) : lines.map((line) => line.text).join('\n');
      characters += text.length;
      if (characters > 8_000_000) throw new WorkspaceError('textExportLimit');
      content.push(text);
    } else {
      skipped++;
    }
    progress(index + 1, pages.length);
  }
  if (!content.length) throw new WorkspaceError('textExportEmpty');
  return { content: content.join(format === 'md' ? '\n\n---\n\n' : '\n\n') + '\n', skipped };
}
