export function access(self: boolean, shares: boolean, removed: boolean) {
  const visible = shares && !removed;
  return { canFollow: !self && visible, showCounts: self || visible };
}

export type Before = { at: string; id: string } | null;
export function mergePage<T extends NonNullable<Before>>(lists: T[][], size: number) {
  const rows = lists.flat().sort((a, b) => {
    if (a.at !== b.at) return a.at > b.at ? -1 : 1;
    return a.id === b.id ? 0 : a.id > b.id ? -1 : 1;
  });
  const items = rows.slice(0, size);
  const last = items.at(-1);
  return { items, nextCursor: last && rows.length > size ? last.at + '_' + last.id : null };
}
