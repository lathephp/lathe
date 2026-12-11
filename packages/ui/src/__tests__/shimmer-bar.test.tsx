// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ShimmerBar } from '../shimmer-bar';

afterEach(cleanup);

describe('ShimmerBar', () => {
  it('leaves its height and colour to the style, and flips its sweep under rtl', () => {
    render(<ShimmerBar data-testid="shimmer" />);
    const track = document.querySelector('[data-testid="shimmer"] > div');
    const bar = track?.firstElementChild;

    expect(track?.className).toContain('cn-shimmer-bar');
    expect(track?.className).not.toContain('h-[3px]');
    expect(bar?.className).toContain('rtl:[--lathe-dir:-1]');
    expect(bar?.className).not.toContain('bg-brand');
  });
});
