type MessagePosition = { id: string; createdAt: string };
type ReadMarker = { createdAt: string; ids: ReadonlySet<string> };

export function isNewChatMessage(message: MessagePosition, seen: ReadMarker | undefined): boolean {
  return !seen || message.createdAt > seen.createdAt ||
    (message.createdAt === seen.createdAt && !seen.ids.has(message.id));
}

export function advanceChatReadMarker(
  seen: ReadMarker | undefined,
  messages: readonly MessagePosition[],
): ReadMarker | undefined {
  const latest = messages.at(-1);
  if (!latest || !isNewChatMessage(latest, seen)) return seen;

  // Messages sent in the same millisecond can share a timestamp.
  const ids = new Set(latest.createdAt === seen?.createdAt ? seen.ids : undefined);
  for (let i = messages.length - 1; i >= 0 && messages[i].createdAt === latest.createdAt; i -= 1) {
    ids.add(messages[i].id);
  }
  return { createdAt: latest.createdAt, ids };
}
