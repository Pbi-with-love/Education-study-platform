import React from 'react';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import type { TopicChoice } from './rules';

const ALL_TOPICS = '__all__';

interface BoardFiltersProps {
  topics: readonly TopicChoice[];
  topicId: string | undefined;
  unanswered: boolean;
  onTopicChange: (topicId: string | undefined) => void;
  onUnansweredChange: (unanswered: boolean) => void;
}

export const BoardFilters: React.FC<BoardFiltersProps> = ({
  topics,
  topicId,
  unanswered,
  onTopicChange,
  onUnansweredChange,
}) => (
  <div className="flex flex-wrap items-end gap-4">
    <div className="min-w-48 flex-1 sm:flex-none sm:w-64">
      <Label htmlFor="board-topic-filter" className="block mb-2">
        Topic
      </Label>
      <Select
        value={topicId ?? ALL_TOPICS}
        onValueChange={(value) => onTopicChange(value === ALL_TOPICS ? undefined : value)}
      >
        <SelectTrigger id="board-topic-filter" aria-label="Topic">
          <SelectValue placeholder="All topics" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_TOPICS}>All topics</SelectItem>
          {topics.map((topic) => (
            <SelectItem key={topic.id} value={topic.id}>
              {topic.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>

    <label className="inline-flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold text-fg hover:bg-surface-2">
      <input
        type="checkbox"
        checked={unanswered}
        onChange={(e) => onUnansweredChange(e.target.checked)}
        className="size-5 rounded accent-primary"
      />
      <span>Without an answer</span>
    </label>
  </div>
);
