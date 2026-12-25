const PREFIX = 'nexus.post-draft.';

export interface PostDraft {
  title: string;
  body: string;
  noteIds: string[];
}

export function readPostDraft(userId: string): PostDraft | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + userId);
    if (!raw) return null;
    const draft: Partial<PostDraft> | null = JSON.parse(raw);
    if (!draft || typeof draft.title !== 'string' || typeof draft.body !== 'string'
      || !Array.isArray(draft.noteIds) || !draft.noteIds.every((id) => typeof id === 'string')) return null;
    return { title: draft.title, body: draft.body, noteIds: [...new Set(draft.noteIds)].slice(0, 10) };
  } catch {
    return null;
  }
}

const publishedListeners = new Set<() => void>();

/** A form opened again during "Publish" must let go of the text that is published now. */
export function onDraftPublished(listener: () => void) {
  publishedListeners.add(listener);
  return () => { publishedListeners.delete(listener); };
}

export function clearPostDraft(userId: string, submitted?: PostDraft) {
  try {
    if (submitted && sessionStorage.getItem(PREFIX + userId) !== JSON.stringify(submitted)) return;
    sessionStorage.removeItem(PREFIX + userId);
    // Only the unchanged draft gets here, so no newer text is lost.
    if (submitted) publishedListeners.forEach((listener) => listener());
  } catch {
    // The form still works without browser storage.
  }
}

export function writePostDraft(userId: string, draft: PostDraft) {
  if (!draft.title && !draft.body && !draft.noteIds.length) {
    clearPostDraft(userId);
    return;
  }
  try {
    sessionStorage.setItem(PREFIX + userId, JSON.stringify(draft));
  } catch {
    // The form still works without browser storage.
  }
}

export function clearPostDraftsAfterLogout(userId: string | null) {
  if (userId) {
    clearPostDraft(userId);
    return;
  }
  try {
    // An initial refresh can be refused before the account is known.
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // The logout still completes without browser storage.
  }
}
