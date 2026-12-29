import { expect, it } from 'vitest';
import { drawClassic } from './classic';
import { SAMPLE } from './sample';

it('draws the sample diagram', async () => {
  const { svg, width, height } = await drawClassic(SAMPLE);
  expect(svg).toMatch(/^<svg/);
  expect(svg).toContain('Stock cache');
  expect(width).toBeGreaterThan(height);
});

it('honours Mermaid styling that the interactive view leaves out', async () => {
  const { svg } = await drawClassic('flowchart LR\n a((x)):::hot\n classDef hot fill:#ff0000');
  expect(svg).toMatch(/#ff0000|#f00/);
});

it('neutralises scripts', async () => {
  const { svg } = await drawClassic(
    'flowchart LR\n a["<img src=x onerror=alert(1)><script>x</script>"]\n click a "javascript:alert(1)"',
  );
  expect(svg).not.toMatch(/<script|<img|href="javascript/i);
});

it('fails on a syntax error', async () => {
  await expect(drawClassic('flowchart LR\n a -->')).rejects.toThrow(/line 2/);
});
