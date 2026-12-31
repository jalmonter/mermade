import { describe, expect, it } from 'vitest';
import { readArgs, UsageError } from './args';

const read = (line: string) => readArgs(line.split(' ').filter(Boolean));

describe('the command line', () => {
  it('reads each command', () => {
    expect(read('')).toEqual({ name: 'help' });
    expect(read('check a.md b.md --json')).toEqual({ name: 'check', files: ['a.md', 'b.md'], diagram: undefined, json: true });
    expect(read('render a.md -o x.PNG --page dark --diagram 2')).toEqual({
      name: 'render',
      place: { file: 'a.md', diagram: 2 },
      output: 'x.PNG',
      mode: 'dark',
      scale: undefined,
    });
    expect(read('tidy a.md one two')).toMatchObject({ name: 'tidy', cards: ['one', 'two'] });
    expect(read('place a.md db --right-of pipeline --gap 170')).toMatchObject({
      name: 'place',
      edit: { card: 'db', side: 'right', of: 'pipeline', gap: 170 },
    });
    expect(read('place a.md db --x -40 --y=-8.5')).toMatchObject({ edit: { card: 'db', x: -40, y: -8.5 } });
  });

  it.each([
    ['draw a.md', /no command "draw"/],
    ['constructor', /no command "constructor"/],
    ['check', /needs a Markdown file/],
    ['check a.md --gap 3', /"check" has no option --gap/],
    ['check a.md --diagram 0', /whole number from 1/],
    ['check a.md --nope', /nope/],
    ['render a.md', /needs -o/],
    ['render a.md -o x.jpg', /\.png or \.svg/],
    ['render a.md -o x.png --page blue', /light or dark/],
    ['render a.md -o x.png --scale big', /--scale must be a number/],
    ['tidy a.md --direction up', /LR, RL, TB or BT/],
    ['tidy a.md one --direction LR', /whole diagram/],
    ['place a.md', /one card/],
    ['place a.md b', /Say where/],
    ['place a.md b --above c --below d', /only one of/],
    ['place a.md b --above c --x 3', /use either/],
  ])('explains a mistake: %s', (line, message) => {
    expect(() => read(line)).toThrow(message);
    expect(() => read(line)).toThrow(UsageError);
  });
});
