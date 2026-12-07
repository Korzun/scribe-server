import { Chip, Space } from '@korzun/design/component';

import { tagColor, tierOf, type Tag, type TagListFile } from '~/lib/artifacts';

import { useStyle } from './style';

const ContextDot = ({ tag, list }: { tag: Tag; list: TagListFile }) => {
  const styles = useStyle({ color: tagColor(tag, list) });
  return <span className={styles.dot} aria-hidden />;
};

export type TagChipsProps = {
  /** Already in Context, Format, Topic order (`orderedTags`). */
  tags: Tag[];
  list: TagListFile;
};

/** A meeting's tags, read-only; a Context carries its colour as a dot, as on the Mac. */
export const TagChips = ({ tags, list }: TagChipsProps) =>
  tags.length === 0 ? null : (
    <Space gap="xs" wrap>
      {tags.map((tag) => (
        <Chip key={tag.id} tone="tag" size="sm">
          {tierOf(tag) === 'context' ? (
            <Space as="span" gap="xs" align="center">
              <ContextDot tag={tag} list={list} />
              {tag.name}
            </Space>
          ) : (
            tag.name
          )}
        </Chip>
      ))}
    </Space>
  );
