import { __panel } from '@lathephp/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { choose, optionLabels, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function field(key: string, label: string, value: unknown, extra: Record<string, unknown> = {}) {
  return { key, attribute: key, label, component: 'text-field', sortable: false, computed: false, nullable: false, stacked: false, fullWidth: false, columnSpan: null, indexWidth: null, borderless: false, compact: false, textAlign: 'left', placeholder: null, help: null, helpWidth: null, wrapping: false, section: null, autocomplete: null, meta: {}, value, ...extra };
}

const options = (...values: string[]) => values.map((value) => ({ value, label: value }));

function renderCustomers(more: ReturnType<typeof field>[] = []) {
  return renderPage('Resources/Form', {
    resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', abilities: { create: true } },
    mode: 'create',
    id: null,
    title: 'Create Customer',
    breadcrumbs: [],
    form: {
      fields: [
        field('country', 'Country', 'US', { component: 'select-field', options: options('US', 'BD') }),
        field('state', 'State', '', { component: 'select-field', options: [], optionsFrom: { field: 'country', map: { US: options('NY', 'CA'), BD: options('Dhaka') } } }),
        field('type', 'Type', 'person'),
        field('company_name', 'Company name', '', { dependsOn: ['type'] }),
        field('code', 'Code', '', { dependsOn: ['type'] }),
        ...more,
      ],
      layout: [{ type: 'panel', attribute: 'details', name: 'Details', fields: ['country', 'state', 'type', 'company_name', 'code', ...more.map((each) => each.key)], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false }],
    },
    submitLabel: 'Create Customer',
  });
}

const optionTexts = (label: RegExp) => optionLabels(screen.getByLabelText(label));

describe('dependent fields', () => {
  it('takes the State options from the Country value in the browser', async () => {
    vi.spyOn(globalThis, 'fetch');
    renderCustomers();

    expect(await optionTexts(/State/)).toContain('NY');
    await choose(screen.getByLabelText(/Country/), 'BD');
    const states = await optionTexts(/State/);
    expect(states).toContain('Dhaka');
    expect(states).not.toContain('NY');
  });

  it('asks the server 300 ms after the last change, applies its patches and never overwrites a typed value', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ patches: { company_name: { visible: true, required: true }, code: {} }, changed: { company_name: 'Acme Ltd' } }), { status: 200 }),
    );
    renderCustomers();

    fireEvent.change(screen.getByLabelText(/Code/), { target: { value: 'typed' } });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'compan' } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'company' } });
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(fetch).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(typeof fetch.mock.calls[0]?.[1]?.body === 'string' ? fetch.mock.calls[0][1].body : '{}') as { fields: string[]; dirty: string[]; context: string; values: Record<string, unknown> };
    expect(body.fields).toEqual(['company_name', 'code']);
    expect(body.dirty).toEqual(['code', 'type']);
    expect(body.values.type).toBe('company');
    expect(screen.getByLabelText<HTMLInputElement>(/Company name/).value).toBe('Acme Ltd');
    expect(screen.getByLabelText<HTMLInputElement>(/Company name/).getAttribute('aria-required')).toBe('true');
    expect(screen.getByLabelText<HTMLInputElement>(/Code/).value).toBe('typed');
  });

  it('still asks about a Type change when another field is typed in the same wait', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ patches: { company_name: { visible: true } }, changed: { company_name: 'Acme Ltd' } }), { status: 200 }));
    renderCustomers();

    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'company' } });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.change(screen.getByLabelText(/Code/), { target: { value: 'typed' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(typeof fetch.mock.calls[0]?.[1]?.body === 'string' ? fetch.mock.calls[0][1].body : '{}') as { fields: string[] };
    expect(body.fields).toEqual(['company_name', 'code']);
    expect(screen.getByLabelText<HTMLInputElement>(/Company name/).value).toBe('Acme Ltd');
  });

  it("keeps the newer value's patches when the lookup for an older one answers last", async () => {
    vi.useFakeTimers();
    const answers: ((response: Response) => void)[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)));
    const lookup = (name: string) => new Response(JSON.stringify({ patches: { company_name: { visible: true, required: name === 'Beta' }, code: {} }, changed: { company_name: name } }), { status: 200 });
    renderCustomers();
    const settle = async (ms: number) => {
      await act(async () => {
        vi.advanceTimersByTime(ms);
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'agency' } });
    await settle(300);
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'company' } });
    await settle(300);
    expect(answers).toHaveLength(2);

    answers[1]?.(lookup('Beta'));
    await settle(0);
    answers[0]?.(lookup('Alpha'));
    await settle(0);

    expect(screen.getByLabelText<HTMLInputElement>(/Company name/).value).toBe('Beta');
    expect(screen.getByLabelText<HTMLInputElement>(/Company name/).getAttribute('aria-required')).toBe('true');
  });

  it('keeps every field as it was and toasts with Retry when the lookup fails', async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ message: 'boom' }), { status: 500 }));
    renderCustomers();

    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'company' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    // The failed response's body resolves a few tasks later on a loaded machine, so wait for the toast.
    await vi.waitFor(() => {
      expect(__panel.toasts.get()[0]?.action?.label).toBe('Retry');
    });
    expect(screen.getByLabelText<HTMLInputElement>(/Company name/).value).toBe('');
  });

  it('applies the min a patch sends to a date field, and lifts it on null', async () => {
    const replies = [{ min: '2026-12-10' }, { min: null }];
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ patches: { since: replies.shift() }, changed: {} }), { status: 200 })));
    renderCustomers([field('since', 'Since', '2026-12-15', { component: 'date-field', dependsOn: ['type'] })]);
    const days = () => [/December 9th, 2026/, /December 10th, 2026/].map((name) => screen.getByRole('button', { name }).hasAttribute('disabled'));

    fireEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    await waitFor(() => {
      expect(days()).toEqual([false, false]);
    });
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'company' } });
    await waitFor(() => {
      expect(days()).toEqual([true, false]);
    });

    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'person' } });
    await waitFor(() => {
      expect(days()).toEqual([false, false]);
    });
  });
});
