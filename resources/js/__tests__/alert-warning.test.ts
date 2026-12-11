import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = 'resources/css/styles/';
const styles = readdirSync(dir).filter((name) => /^style-.*\.css$/.test(name));

describe('the Alert warning variant', () => {
  it('has eight styles to check', () => {
    expect(styles).toHaveLength(8);
  });

  it.each(styles)('%s draws cn-alert-variant-warning with a warning fill', (name) => {
    const css = readFileSync(dir + name, 'utf8');
    const rule = /\.cn-alert-variant-warning \{\s*@apply ([^;]*);/.exec(css)?.[1] ?? '';

    expect(rule).toContain('bg-warning-subtle');
    expect(rule).toContain('text-warning-subtle-foreground');
  });
});
