import { parseRanges, type PageRef } from './pages';
import { WorkspaceError } from './workspace-error';

export type ExportScope = 'all' | 'selected' | 'ranges';
export const PAGE_LIMIT = 600;

export function exportPageGroups(pages: PageRef[], selected: PageRef[], scope: ExportScope, ranges: string, zip: boolean) {
  if (scope !== 'ranges') {
    const chosen = scope === 'selected' ? selected : pages;
    return zip ? chosen.map((page) => [page]) : [chosen];
  }
  if (!zip) return [parseRanges(ranges, pages.length).map((index) => pages[index])];
  const chunks = ranges.split(/[;\n]/).filter((group) => group.trim());
  if (!chunks.length) throw new WorkspaceError('emptyGroups');
  if (chunks.length > 50) throw new WorkspaceError('tooManyGroups');
  const groups = chunks.map((group) => parseRanges(group, pages.length).map((index) => pages[index]));
  if (groups.reduce((count, group) => count + group.length, 0) > PAGE_LIMIT) {
    throw new WorkspaceError('tooManyExportPages');
  }
  return groups;
}
