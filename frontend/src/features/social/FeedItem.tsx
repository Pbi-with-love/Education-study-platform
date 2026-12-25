import { Badge, rarityVariant } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { PersonLink } from '../../components/ui/person-link';
import { PublicNoteCard, type TakeBackResult } from '../notes';
import { PersonAvatar } from '../groups';
import { formatRelativeTime } from '../notifications';
import { PostTeaser } from '../posts';
import type { FeedTextResult, SocialFeedItem } from './rules';

export function FeedItem({
  item,
  text,
  myUserId,
  onChanged,
}: {
  item: SocialFeedItem;
  text: FeedTextResult;
  myUserId: string;
  onChanged: (took: TakeBackResult) => Promise<void>;
}) {
  const { person, at } = item;
  const time = formatRelativeTime(at);
  const header = (
    <div className="flex items-start gap-3">
      <PersonAvatar person={person} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-fg [overflow-wrap:anywhere]">
          {/* Every headline starts with the name; the name is the link. */}
          <PersonLink userId={person.userId} name={person.displayName} />
          {text.headline.slice(person.displayName.length)}
        </p>
        <time dateTime={at} title={time.title} className="block text-xs text-fg-subtle tabular-nums">
          {time.label}
        </time>
      </div>
    </div>
  );

  if (text.kind === 'notes_note') {
    return (
      <PublicNoteCard note={text.note} myUserId={myUserId} header={header} onChanged={onChanged} />
    );
  }

  return (
    <Card>
      <article className="space-y-3">
        {header}
        {text.kind === 'sessions' && text.topicLine && (
          <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">{text.topicLine}</p>
        )}
        {text.kind === 'achievements' && <Badge variant={rarityVariant(text.rarity)}>{text.rarity}</Badge>}
        {text.kind === 'notes_post' && <PostTeaser post={text.post} />}
      </article>
    </Card>
  );
}
