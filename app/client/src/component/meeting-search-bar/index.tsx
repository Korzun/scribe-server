import { Chip, Space, Text, type ChipTone } from '@korzun/design/component';
import { Combobox, type ComboboxOption } from '@korzun/design/control';
import { SearchIcon, XIcon } from '@korzun/design/icon/outline';
import { useTheme } from '@korzun/design/theme';

import { tierOf, type TagListFile } from '~/lib/artifacts';
import type { ReprocessState } from '~/lib/dashboard';
import type { MeetingListEntry } from '~/lib/library';
import {
  isFiltering,
  NO_FILTER,
  REPROCESS_FILTER_LABEL,
  suggestions,
  TIER_LABEL,
  type MeetingFilter,
  type Suggestion,
} from '~/lib/meeting-search';

import { tagTone } from '../tag-chips';

export type MeetingSearchBarProps = {
  /** Every meeting, for the suggestions; empty while the list loads. */
  meetings: MeetingListEntry[];
  tagList: TagListFile;
  /** Each meeting's reprocessing state, by id: the meetings in none are absent. */
  reprocessing: ReadonlyMap<string, ReprocessState>;
  filter: MeetingFilter;
  onChange: (filter: MeetingFilter) => void;
  /** Called when the search takes focus: the list reads what the search needs. */
  onFocus?: () => void;
};

/** A reprocessing state reports a state, so it takes a status tone. */
const REPROCESS_TONE: Record<ReprocessState, ChipTone> = {
  waiting: 'neutral',
  running: 'info',
  failed: 'danger',
};

const plural = (n: number) => (n === 1 ? '1 meeting' : `${n} meetings`);

/** How a suggestion, or the chip it becomes, reads. */
const describe = (s: Suggestion, tagList: TagListFile) => {
  switch (s.kind) {
    case 'tag':
      return {
        key: `tag:${s.tag.id}`,
        group: TIER_LABEL[s.tier],
        label: s.tag.name,
        tone: tagTone(s.tag, tagList),
      };
    case 'attendee':
      return {
        key: `attendee:${s.name}`,
        group: 'Attendee',
        label: s.name,
        tone: 'attendee' as ChipTone,
        meta: plural(s.meetings),
      };
    case 'reprocess':
      return {
        key: `reprocess:${s.state}`,
        group: 'Reprocessing',
        label: REPROCESS_FILTER_LABEL[s.state],
        tone: REPROCESS_TONE[s.state],
        meta: plural(s.meetings),
      };
  }
};

const add = (filter: MeetingFilter, s: Suggestion): MeetingFilter => {
  const next = { ...filter, query: '' };
  switch (s.kind) {
    case 'tag':
      return { ...next, tags: [...filter.tags, s.tag.id] };
    case 'attendee':
      return { ...next, attendees: [...filter.attendees, s.name] };
    case 'reprocess':
      return { ...next, reprocess: [...filter.reprocess, s.state] };
  }
};

const remove = (filter: MeetingFilter, s: Suggestion): MeetingFilter => {
  switch (s.kind) {
    case 'tag':
      return { ...filter, tags: filter.tags.filter((id) => id !== s.tag.id) };
    case 'attendee':
      return { ...filter, attendees: filter.attendees.filter((n) => n !== s.name) };
    case 'reprocess':
      return { ...filter, reprocess: filter.reprocess.filter((r) => r !== s.state) };
  }
};

/**
 * The Meetings search, as Bookplate's library has it: typed words narrow the
 * list as you type, and the suggestions (tags by tier, reprocessing states,
 * then attendees) add a filter chip each, shown above the field and removed
 * with its ×. The clear button empties both.
 */
export const MeetingSearchBar = ({
  meetings,
  tagList,
  reprocessing,
  filter,
  onChange,
  onFocus,
}: MeetingSearchBarProps) => {
  const theme = useTheme();
  const byId = new Map(tagList.tags.map((t) => [t.id, t]));
  const picked: Suggestion[] = [
    ...filter.tags.flatMap((id) => {
      const tag = byId.get(id);
      return tag === undefined ? [] : [{ kind: 'tag' as const, tier: tierOf(tag), tag }];
    }),
    ...filter.reprocess.map((state) => ({ kind: 'reprocess' as const, state, meetings: 0 })),
    ...filter.attendees.map((name) => ({ kind: 'attendee' as const, name, meetings: 0 })),
  ];

  const options = suggestions(meetings, tagList, filter.query, filter, reprocessing).map(
    (s): ComboboxOption<Suggestion> => {
      const { key, group, label, tone, meta } = describe(s, tagList);
      return {
        value: key,
        label,
        group,
        lead: (
          <Chip size="xs" tone={tone}>
            {group}
          </Chip>
        ),
        ...(meta === undefined ? {} : { meta }),
        data: s,
      };
    }
  );

  return (
    <Space direction="vertical" gap="md">
      {picked.length > 0 && (
        <Space wrap gap="xs">
          {picked.map((s) => {
            const { key, group, label, tone } = describe(s, tagList);
            return (
              <Chip
                key={key}
                tone={tone}
                removeLabel={`Remove the ${group} ${label} filter`}
                onRemove={() => onChange(remove(filter, s))}
              >
                <Text weight="bold">{group}</Text> {label}
              </Chip>
            );
          })}
        </Space>
      )}
      <form onSubmit={(event) => event.preventDefault()} onFocus={onFocus}>
        <Combobox
          name="q"
          fullWidth
          size="sm"
          maxHeight={`calc(${theme.layout.controlHeight} * 9)`}
          ariaLabel="Search meetings"
          prefix={SearchIcon}
          placeholder={
            picked.length > 0 ? 'Search these meetings' : 'Search by title, tag or attendee'
          }
          value={filter.query}
          options={options}
          openOnFocus
          autoActivate={filter.query.trim() !== ''}
          action={
            isFiltering(filter)
              ? { icon: XIcon, ariaLabel: 'Clear search', action: () => onChange(NO_FILTER) }
              : undefined
          }
          onChange={(text) => onChange({ ...filter, query: text })}
          onSelect={(option) => {
            if (option.data) onChange(add(filter, option.data));
          }}
        />
      </form>
    </Space>
  );
};
