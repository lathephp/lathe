import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IMPORT_POLL_MS, ImportModal } from '../actions/ImportModal';
import type { ActionMeta } from '../actions/types';
import type { SelectionDescriptor } from '../index/useRowSelection';
import { choose, pickFile } from './support';

const action: ActionMeta = {
  uriKey: 'import',
  name: 'Import',
  icon: null,
  description: null,
  group: null,
  destructive: false,
  standalone: true,
  sole: false,
  pinned: false,
  withoutConfirmation: false,
  confirmText: null,
  confirmButtonText: 'Run Action',
  cancelButtonText: 'Cancel',
  size: '2xl',
  style: 'window',
  asBlob: false,
  showOnIndex: true,
  showOnDetail: false,
  showOnTableRow: false,
};

const selection: SelectionDescriptor = { mode: 'ids', ids: [], exclusions: [], q: '', filters: {}, tab: null, saved_tab: null, trashed: null, lens: null, via: null };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const message = (text: string) => ({ message: text, level: 'success', effect: null });

const counts = { total_rows: 3, processed_rows: 3, created_rows: 2, updated_rows: 1, skipped_rows: 0, failed_rows: 0, errors_url: null, exception: null, first_errors: [] };

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** The import endpoints: the chunked upload, the three steps of POST /action and the status poll. */
function server(poll?: () => Promise<Response>, dryRun?: () => Promise<Response>) {
  const calls: Call[] = [];
  let polls = 0;

  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body;
    calls.push({ method, url, body });

    if (url === '/lathe/api/resources/products/actions/import/uploads/file') {
      return Promise.resolve(json({ upload_id: '01UPLOAD', chunk_size: 5242880 }, 201));
    }

    if (url === '/lathe/api/uploads/01UPLOAD/chunks/0') {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    if (url === '/lathe/api/uploads/01UPLOAD/complete') {
      return Promise.resolve(json({ upload_id: '01UPLOAD', name: 'products.csv', size: 98 }));
    }

    if (url === '/lathe/api/imports/7' && poll !== undefined) {
      return poll();
    }

    if (url === '/lathe/api/imports/7') {
      polls++;

      return Promise.resolve(json({ id: 7, mode: 'dry_run', ...counts, status: polls === 1 ? 'processing' : 'completed' }));
    }

    const step = (body as { fields?: { import_step?: string } } | undefined)?.fields?.import_step;

    if (step === 'upload') {
      return Promise.resolve(
        json({
          result: {
            message: null,
            level: 'success',
            effect: {
              type: 'emit',
              event: 'import:headers-detected',
              data: {
                import_id: 7,
                original_name: 'products.csv',
                total_rows: 2400,
                headers: ['Name', 'SKU', 'Price'],
                preview: [
                  ['Trail Mug', 'SKU-90001', '12.50'],
                  ['Camp Kettle', 'SKU-90002', '34.00'],
                  ['Updated Product One', 'SKU-00001', '19.99'],
                ],
                columns: [
                  { name: 'name', label: 'Name', required: true },
                  { name: 'sku', label: 'SKU', required: true },
                  { name: 'price', label: 'Price', required: true },
                ],
                auto_mapping: ['name', 'sku', 'price'],
              },
            },
          },
          permitted: 0,
          skipped: 0,
          failed: 0,
          errors: [],
        }),
      );
    }

    if (step === 'dry_run' && dryRun !== undefined) {
      return dryRun();
    }

    const text = step === 'dry_run' ? 'Validation started.' : 'Import started.';

    return Promise.resolve(json({ result: message(text), permitted: 0, skipped: 0, failed: 0, errors: [], import_run: { id: 7 } }));
  });

  return { calls, step: (name: string) => calls.find((call) => (call.body as { fields?: { import_step?: string } } | undefined)?.fields?.import_step === name) };
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the import dialog's status poll", () => {
  /** Opens the dialog and runs a dry run up to its first poll. */
  async function checking(poll: () => Promise<Response>) {
    const { calls } = server(poll);
    const view = render(<ImportModal base="/lathe/api/resources/products" action={action} selection={selection} onClose={() => undefined} />);
    pickFile(screen.getByLabelText('File'), new File(['Name,SKU,Price\n'], 'products.csv', { type: 'text/csv' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    fireEvent.click(screen.getByRole('button', { name: 'Check 2,400 rows' }));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IMPORT_POLL_MS);
    });
    const polls = () => calls.filter((call) => call.url === '/lathe/api/imports/7').length;
    expect(polls()).toBe(1);

    return { view, polls };
  }

  it('sends no further request once the dialog closed while a poll was out', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { view, polls } = await checking(() => new Promise<Response>((resolve) => (answer = resolve)));

    view.unmount();
    answer(json({ id: 7, mode: 'dry_run', ...counts, status: 'processing' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IMPORT_POLL_MS * 5);
    });

    expect(polls()).toBe(1);
  });

  it('sends no poll once the dialog closed while the dry run was being started', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { calls } = server(undefined, () => new Promise<Response>((resolve) => (answer = resolve)));
    const view = render(<ImportModal base="/lathe/api/resources/products" action={action} selection={selection} onClose={() => undefined} />);
    pickFile(screen.getByLabelText('File'), new File(['Name,SKU,Price\n'], 'products.csv', { type: 'text/csv' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    fireEvent.click(screen.getByRole('button', { name: 'Check 2,400 rows' }));
    await flush();

    view.unmount();
    answer(json({ result: message('Validation started.'), permitted: 0, skipped: 0, failed: 0, errors: [], import_run: { id: 7 } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IMPORT_POLL_MS * 5);
    });

    expect(calls.filter((call) => call.url === '/lathe/api/imports/7')).toEqual([]);
  });

  it.each([404, 401, 403])('stops on a %i and says why', async (status) => {
    const { polls } = await checking(() => Promise.resolve(json({ message: 'This import is not yours.' }, status)));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(IMPORT_POLL_MS * 5);
    });

    expect(polls()).toBe(1);
    expect(screen.getByRole('alert').textContent).toBe('This import is not yours.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Check 2,400 rows' }).disabled).toBe(false);
  });
});

describe('import modal', () => {
  it('uploads, maps, validates and imports a file', async () => {
    const { calls, step } = server();
    const onClose = vi.fn();
    const started = vi.fn();
    window.addEventListener('lathe:import-started', started);
    const { container } = render(<ImportModal base="/lathe/api/resources/products" action={action} selection={selection} onClose={onClose} />);

    // The steps name where the import is; the dialog is the large size.
    const current = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem').find((item) => item.getAttribute('aria-current') === 'step')?.textContent;
    expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['File', 'Map columns', 'Check', 'Import']);
    expect(current()).toBe('File');
    expect(screen.getByRole('dialog').className).toContain('max-w-[720px]');

    // 1. Choose the file: it uploads in chunks, then the upload step reads its headers.
    expect(container.querySelector('input[type="file"]')).toBeNull();
    const file = new File(['Name,SKU,Price\n'], 'products.csv', { type: 'text/csv' });
    const input = pickFile(screen.getByLabelText('File'), file);
    expect(input.accept).toBe('.csv,.xlsx');
    await waitFor(() => {
      expect(step('upload')).toBeDefined();
    });

    expect(calls.slice(0, 3).map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST /lathe/api/resources/products/actions/import/uploads/file',
      'PUT /lathe/api/uploads/01UPLOAD/chunks/0',
      'POST /lathe/api/uploads/01UPLOAD/complete',
    ]);
    expect(calls[0]?.body).toEqual({ name: 'products.csv', size: 15, mime: 'text/csv' });
    expect(step('upload')?.body).toEqual({ action: 'import', selection, fields: { import_step: 'upload', file: '01UPLOAD' } });

    // 2. The mapping comes prefilled; a column mapped by another row shows but cannot be
    // picked, and a required column set to Skip holds Continue back.
    expect((await screen.findByLabelText('Name')).textContent).toBe('Name');
    expect(current()).toBe('Map columns');
    expect(screen.getByLabelText('SKU').textContent).toBe('SKU');
    expect(screen.getByLabelText('Price').textContent).toBe('Price');
    expect(screen.getByText('Camp Kettle')).toBeTruthy();
    expect(container.querySelector('select')).toBeNull();
    fireEvent.mouseDown(screen.getByLabelText('Price'), { button: 0 });
    await screen.findByRole('listbox');
    expect(screen.getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-disabled') === 'true'])).toEqual([
      ['Skip', false],
      ['Name', true],
      ['SKU', true],
      ['Price', false],
    ]);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    await choose(screen.getByLabelText('Price'), 'Skip');
    expect(screen.getByLabelText('Price').textContent).toBe('Skip');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);
    await choose(screen.getByLabelText('Price'), 'Price');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // The status poll runs on timers, so the test drives them from here.
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });

    // 3. Check runs the dry run over every row and polls the import until it ends.
    expect(current()).toBe('Check');
    fireEvent.click(screen.getByRole('button', { name: 'Check 2,400 rows' }));
    await flush();
    expect(step('dry_run')?.body).toEqual({ action: 'import', selection, fields: { import_step: 'dry_run', import_id: 7, column_map: ['name', 'sku', 'price'] } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(IMPORT_POLL_MS);
    });
    expect(screen.queryByText('2 will be created, 1 will be updated, 0 failed')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(IMPORT_POLL_MS);
    });
    expect(IMPORT_POLL_MS).toBe(2000);
    expect(screen.getByText('2 will be created, 1 will be updated, 0 failed')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Download failed rows' })).toBeNull();

    // 4. Import runs the real import, hands it to the progress toast and closes.
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await flush();

    expect(step('import')?.body).toEqual({ action: 'import', selection, fields: { import_step: 'import', import_id: 7, column_map: ['name', 'sku', 'price'] } });
    expect(started).toHaveBeenCalledTimes(1);
    expect((started.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ id: 7 });
    expect(onClose).toHaveBeenCalled();
    window.removeEventListener('lathe:import-started', started);
  });

  it('names the file with its rows and columns, and maps each column beside its first row', async () => {
    server();
    render(<ImportModal base="/lathe/api/resources/products" action={action} selection={selection} onClose={vi.fn()} />);
    pickFile(screen.getByLabelText('File'), new File(['Name,SKU,Price\n'], 'products.csv', { type: 'text/csv' }));

    const map = (await screen.findByRole('columnheader', { name: 'First row' })).closest('table');
    expect(screen.getByText('2,400 rows · 3 columns')).toBeTruthy();
    expect(within(map as HTMLElement).getAllByRole('row').map((row) => within(row).queryAllByRole('cell').slice(0, 2).map((cell) => cell.textContent))).toEqual([
      [],
      ['Name', 'Trail Mug'],
      ['SKU', 'SKU-90001'],
      ['Price', '12.50'],
    ]);
  });

  /** Keep each Blob the dialog makes, and the anchor it clicks. */
  function captureDownloads() {
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      blobs.push(blob as Blob);

      return 'blob:sample';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    return { blobs, anchor: () => click.mock.contexts[0] as HTMLAnchorElement };
  }

  it('downloads a sample CSV built from the column examples', async () => {
    const sample = { file: 'products-sample.csv', columns: ['name', 'sku', 'price', 'released_on'], example: ['Desk lamp', 'LAMP-01', '24.99', '2026-03-08'] };
    const { blobs, anchor } = captureDownloads();
    render(<ImportModal base="/lathe/api/resources/products" action={{ ...action, sample }} selection={selection} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Download sample CSV' }));

    expect(anchor().download).toBe('products-sample.csv');
    expect(anchor().getAttribute('href')).toBe('blob:sample');
    expect(blobs).toHaveLength(1);
    expect(await blobs[0]?.text()).toBe('name,sku,price,released_on\nDesk lamp,LAMP-01,24.99,2026-03-08\n');
  });

  it('quotes a sample cell holding a comma, a quote or a newline', async () => {
    const sample = { file: 'import-sample.csv', columns: ['name', 'note'], example: ['Lamp, desk', 'Says "hi"\nthen'] };
    const { blobs } = captureDownloads();
    render(<ImportModal base="/lathe/api/resources/products" action={{ ...action, sample }} selection={selection} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Download sample CSV' }));

    expect(await blobs[0]?.text()).toBe('name,note\n"Lamp, desk","Says ""hi""\nthen"\n');
  });

  it('offers no sample CSV when the action has none', () => {
    render(<ImportModal base="/lathe/api/resources/products" action={action} selection={selection} onClose={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Download sample CSV' })).toBeNull();
  });

  it('names each required column left unmapped and holds Continue back', async () => {
    server();
    render(<ImportModal base="/lathe/api/resources/products" action={action} selection={selection} onClose={vi.fn()} />);
    pickFile(screen.getByLabelText('File'), new File(['Name,SKU,Price\n'], 'products.csv', { type: 'text/csv' }));
    await screen.findByLabelText('SKU');
    expect(screen.queryByText('Map a CSV column to SKU')).toBeNull();

    await choose(screen.getByLabelText('SKU'), 'Skip');
    await choose(screen.getByLabelText('Price'), 'Skip');

    expect(screen.getByText('Map a CSV column to SKU')).toBeTruthy();
    expect(screen.getByText('Map a CSV column to Price')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);
    // Drawn as a form's field error, with its icon: it is why Continue is held back.
    const line = screen.getByText('Map a CSV column to SKU').closest('[data-slot="field-error"]');
    expect(line).not.toBeNull();
    expect(line?.querySelector('svg')).not.toBeNull();
  });
});
