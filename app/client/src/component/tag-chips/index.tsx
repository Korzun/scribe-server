import { Chip, Space, type ChipTone } from '@korzun/design/component';

import { tagColor, tierOf, type Tag, type TagColor, type TagListFile } from '~/lib/artifacts';

const CONTEXT_TONE: Record<TagColor, ChipTone> = {
  red: 'contextRed',
  orange: 'contextOrange',
  brown: 'contextBrown',
  green: 'contextGreen',
  teal: 'contextTeal',
  blue: 'contextBlue',
  purple: 'contextPurple',
  gray: 'neutral',
};

/**
 * A tag's chip tone: a Context in its own colour, as the Mac marks it; a
 * Format and a Topic each in a tone of its own, so the three tiers read apart.
 */
export const tagTone = (tag: Tag, list: TagListFile): ChipTone => {
  switch (tierOf(tag)) {
    case 'context':
      return CONTEXT_TONE[tagColor(tag, list)];
    case 'format':
      return 'tagFormat';
    case 'topic':
      return 'tagTopic';
  }
};

export type TagChipsProps = {
  /** Already in Context, Format, Topic order (`orderedTags`). */
  tags: Tag[];
  list: TagListFile;
};

/** A meeting's tags, read-only, each in its tier's tone (a Context in its own colour). */
export const TagChips = ({ tags, list }: TagChipsProps) =>
  tags.length === 0 ? null : (
    <Space gap="xs" wrap>
      {tags.map((tag) => (
        <Chip key={tag.id} tone={tagTone(tag, list)} size="sm">
          {tag.name}
        </Chip>
      ))}
    </Space>
  );
