export function SeatOverflow({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="font-bold tabular-nums">
      <span aria-hidden="true">+{count}</span>
      <span className="sr-only">{count} more {count === 1 ? 'person' : 'people'}</span>
    </span>
  );
}
