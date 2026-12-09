import { describe, expect, it } from 'vitest';

import type { Tag, TagListFile } from '~/lib/artifacts';

import { tagTone } from './index';

const tag = (id: string, tier: Tag['tier'], color?: Tag['color']): Tag => ({
  id,
  name: id,
  tier,
  description: '',
  ...(color ? { color } : {}),
});
const work = tag('work', 'context', 'orange');
const home = tag('home', 'context');
const grey = tag('grey', 'context', 'gray');
const list: TagListFile = {
  tags: [work, home, grey, tag('standup', 'type'), tag('hiring', 'topic')],
};

describe('tagTone', () => {
  it('a Context takes its own colour, or its place in the order when it has none', () => {
    expect(tagTone(work, list)).toBe('contextOrange');
    // The second Context with no colour of its own: the order's second, green.
    expect(tagTone(home, list)).toBe('contextGreen');
    expect(tagTone(grey, list)).toBe('neutral');
  });

  it('a Format (or an old "type") and a Topic each have a tone of their own', () => {
    expect(tagTone(list.tags[3]!, list)).toBe('tagFormat');
    expect(tagTone(list.tags[4]!, list)).toBe('tagTopic');
  });
});
