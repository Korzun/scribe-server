import { createCymatics } from './cymatics';

/** The field's values over a coarse grid at one moment, to compare two fields by. */
const sample = (startedAt: number, time = 0) => {
  const noise = createCymatics(startedAt);
  const values: number[] = [];
  for (let x = -1; x <= 1; x += 0.25) {
    for (let y = -1; y <= 1; y += 0.25) values.push(noise(x, y, time));
  }
  return values;
};

describe('createCymatics', () => {
  it('opens on the same figure for the same start time', () => {
    expect(sample(1_765_000_000_000)).toEqual(sample(1_765_000_000_000));
  });

  it('opens on a different figure for a different start time', () => {
    expect(sample(1_765_000_000_000)).not.toEqual(sample(1_765_000_020_000));
  });

  it('stays between the palette ends', () => {
    for (const value of sample(Date.now(), 3.7)) {
      expect(value).toBeGreaterThanOrEqual(-1);
      expect(value).toBeLessThanOrEqual(1);
    }
  });
});
