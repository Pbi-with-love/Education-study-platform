export function getTimeZone(): string | undefined {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz ? tz : undefined;
  } catch {
    return undefined;
  }
}
