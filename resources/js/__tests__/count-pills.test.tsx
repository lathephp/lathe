/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A class string with a round muted ground and side padding is a hand-drawn count pill or chip.
// Round icons and meter tracks carry no px-, so they are not pills.
const pill = (classes: string) => /\brounded-full\b/.test(classes) && /\bbg-muted\b/.test(classes) && /\bpx-/.test(classes);

describe('the panel sources', () => {
  it('draw every count pill and chip as the Badge part', () => {
    const files = readdirSync('resources/js', { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.tsx?$/.test(file) && !file.startsWith(join('components', 'ui')) && !file.startsWith('__tests__'),
    );
    const offenders = files.filter((file) => [...readFileSync(join('resources/js', file), 'utf8').matchAll(/(["'`])((?:(?!\1)[^\n])*)\1/g)].some((match) => pill(match[2] ?? '')));

    expect(offenders).toEqual([]);
  });
});
