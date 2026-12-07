import { Card, Space, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import classNames from 'classnames';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from 'react';

import {
  durationLabel,
  type Range,
  type SpeakerTimeline,
  type TimelineSegment,
} from '~/lib/timeline-rendering';

import { speakerFill, speakerText, useSpeakerColor } from '../speaker-color';
import { useStyle } from './style';

export type MeetingTimelineProps = {
  /** In draw order, shortest last painted over by longer: `segments()`. */
  segments: TimelineSegment[];
  lanes: SpeakerTimeline[];
  /** The meeting's length in seconds, for the header. */
  duration: number;
  /** The stretches of the meeting on screen. */
  windows: Range[];
  /** A click or drag at this fraction of the bar (0 to 1). */
  onScrub: (fraction: number) => void;
  /** The sticky wrapper, so the page can tell where the transcript shows from. */
  ref?: Ref<HTMLDivElement>;
};

const percent = (fraction: number) => `${fraction * 100}%`;

/** Keyboard steps through the meeting, as fractions of it. */
const STEP = 0.02;
const PAGE = 0.1;

/**
 * Pointer scrubbing for one bar: a press jumps, a drag keeps jumping. Every
 * bar (the main one and each lane) scrubs through the same whole-meeting
 * segments, so a position means the same moment straight down the stack.
 */
const useScrub = (onScrub: (fraction: number) => void) => {
  const dragging = useRef(false);
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) onScrub(Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1));
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      // A press would otherwise start a text selection, and the drag that
      // follows would sweep it over the transcript. Focus is kept by hand,
      // so the arrow keys still step from the new place.
      event.preventDefault();
      if (event.currentTarget.tabIndex >= 0) event.currentTarget.focus({ preventScroll: true });
      dragging.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      at(event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (dragging.current) at(event);
    },
    onPointerUp: () => {
      dragging.current = false;
    },
    onPointerCancel: () => {
      dragging.current = false;
    },
  };
};

const Segments = ({ segments }: { segments: TimelineSegment[] }) => {
  const styles = useStyle();
  const colors = useSpeakerColor();
  return segments.map((s) => (
    <span
      key={s.id}
      className={classNames(styles.segment, speakerFill(colors, s.speakerIndex))}
      style={{ left: percent(s.startFraction), width: percent(s.endFraction - s.startFraction) }}
    />
  ));
};

/** The gaps around the on-screen stretches, dimmed, and a cursor on each stretch. */
const Viewport = ({ windows }: { windows: Range[] }) => {
  const styles = useStyle();
  const gaps: Range[] = [];
  let from = 0;
  for (const w of windows) {
    gaps.push({ lower: from, upper: w.lower });
    from = w.upper;
  }
  gaps.push({ lower: from, upper: 1 });
  return gaps
    .filter((g) => g.upper > g.lower)
    .map((g) => (
      <span
        key={`gap-${g.lower}`}
        className={styles.dim}
        style={{ left: percent(g.lower), width: percent(g.upper - g.lower) }}
      />
    ));
};

/**
 * Who spoke when, as the Mac's library draws it: one bar, each utterance in
 * its speaker's colour and silence left bare, with the stretch of transcript
 * on screen bright and outlined and the rest dimmed. Click or drag to jump
 * the transcript; the arrow keys step through it. "Speakers" adds one lane
 * per speaker, most talk first, with their time and share.
 */
export const MeetingTimeline = ({
  segments,
  lanes,
  duration,
  windows,
  onScrub,
  ref,
}: MeetingTimelineProps) => {
  const styles = useStyle();
  const colors = useSpeakerColor();
  const [showLanes, setShowLanes] = useState(false);
  const [stuck, setStuck] = useState(false);
  const own = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => own.current as HTMLDivElement, []);

  // Stuck once it rests at its sticky offset rather than in the flow.
  useEffect(() => {
    const check = () => {
      const el = own.current;
      if (el === null) return;
      const offset = Number.parseFloat(getComputedStyle(el).top) || 0;
      setStuck(el.getBoundingClientRect().top <= offset + 0.5 && window.scrollY > 0);
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, []);
  const scrub = useScrub(onScrub);
  const position = windows[0]?.lower ?? 0;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const to = {
      ArrowRight: position + STEP,
      ArrowLeft: position - STEP,
      PageDown: position + PAGE,
      PageUp: position - PAGE,
      Home: 0,
      End: 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onScrub(Math.min(Math.max(to, 0), 1));
  };

  return (
    <div ref={own} className={styles.sticky} data-stuck={stuck || undefined}>
      <Card
        title="Timeline"
        subTitle={durationLabel(duration)}
        headerAction={
          <Button type="link" ariaExpanded={showLanes} onClick={() => setShowLanes((v) => !v)}>
            {showLanes ? 'Hide speakers' : 'Speakers'}
          </Button>
        }
      >
        <Space direction="vertical" gap="sm">
          <div
            className={styles.scrub}
            role="slider"
            tabIndex={0}
            aria-label="Position in the meeting"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(position * 100)}
            aria-valuetext={`${durationLabel(position * duration)} in`}
            onKeyDown={onKeyDown}
            {...scrub}
          >
            <div className={styles.bar}>
              <Segments segments={segments} />
              <Viewport windows={windows} />
            </div>
            {windows.map((w) => (
              <span
                key={`cursor-${w.lower}`}
                className={styles.cursor}
                style={{ left: percent(w.lower), width: percent(w.upper - w.lower) }}
              />
            ))}
          </div>
          {showLanes &&
            lanes.map((lane) => (
              <Space
                key={`${lane.ref.stream}/${lane.ref.cluster ?? ''}`}
                direction="vertical"
                gap="none"
              >
                <Space justify="between" align="baseline" gap="md">
                  <Text
                    size="xs"
                    weight="semibold"
                    truncate
                    className={speakerText(colors, lane.speakerIndex)}
                  >
                    {lane.name}
                  </Text>
                  <Text size="xs" tone="muted" className={styles.tally}>
                    {durationLabel(lane.talkSeconds)} · {Math.round(lane.talkShare * 100)}%
                  </Text>
                </Space>
                <div className={styles.laneScrub} aria-hidden {...scrub}>
                  <div className={styles.lane}>
                    {lane.segments.map((s) => (
                      <span
                        key={s.lower}
                        className={classNames(
                          styles.segment,
                          speakerFill(colors, lane.speakerIndex)
                        )}
                        style={{ left: percent(s.lower), width: percent(s.upper - s.lower) }}
                      />
                    ))}
                  </div>
                </div>
              </Space>
            ))}
        </Space>
      </Card>
    </div>
  );
};
