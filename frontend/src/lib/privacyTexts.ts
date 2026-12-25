export function adminViewText(place: 'this room' | "the group's room"): string {
  return `Admins of Nexus can look into ${place} when needed, as a viewer without a name. Each time is logged with a reason.`;
}

export const groupMembersSeeText =
  "Members can see your name, when you study in the group's room, and your focus minutes there.";

export const lastSessionSeenText =
  'Members see who was in the last session and how long each one focused.';
