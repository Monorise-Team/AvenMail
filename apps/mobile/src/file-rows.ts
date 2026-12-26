import type { DateGroup, FilesLayout, LibraryFile } from "@aven/client/display";

/** Najmniejsza szerokość kafelka w siatce i odstępy, w punktach. */
export const GRID_TILE_MIN_WIDTH = 150;
export const GRID_GAP = 10;
export const GRID_PADDING = 12;

export type FileListRow =
  | { readonly kind: "header"; readonly key: string; readonly title: string }
  | { readonly kind: "grid"; readonly key: string; readonly items: readonly LibraryFile[] }
  | { readonly kind: "item"; readonly key: string; readonly item: LibraryFile; readonly first: boolean };

/** Liczba kolumn siatki: co najmniej dwie, a więcej, gdy mieści się kafelek o szerokości co najmniej 150 punktów. */
export function gridColumns(width: number): number {
  const usable = width - GRID_PADDING * 2;
  if (usable <= 0) return 2;
  return Math.max(2, Math.floor((usable + GRID_GAP) / (GRID_TILE_MIN_WIDTH + GRID_GAP)));
}

/** Zamienia grupy dat na płaskie wiersze dla `FlatList`; każda nowa grupa zaczyna nowy wiersz siatki. */
export function buildFileRows(
  groups: readonly DateGroup<LibraryFile>[],
  layout: FilesLayout,
  columns: number,
): FileListRow[] {
  const perRow = Math.max(2, Math.floor(columns));
  const rows: FileListRow[] = [];
  for (const group of groups) {
    rows.push({ kind: "header", key: `h:${group.id}`, title: group.title });
    if (layout === "list") {
      group.items.forEach((item, index) => {
        rows.push({ kind: "item", key: `i:${item.file.key}`, item, first: index === 0 });
      });
    } else {
      for (let start = 0; start < group.items.length; start += perRow) {
        const items = group.items.slice(start, start + perRow);
        rows.push({ kind: "grid", key: `g:${group.id}:${items[0]!.file.key}`, items });
      }
    }
  }
  return rows;
}
