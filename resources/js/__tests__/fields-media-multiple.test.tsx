import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DetailField, FormField, IndexField } from '../fields/registry';
import type { FieldSchema } from '../fields/types';
import { formChanged } from '../records/useRecordForm';
import { pickFile, renderPage } from './support';

function schema(overrides: Partial<FieldSchema> = {}): FieldSchema {
  return {
    key: 'photos',
    attribute: 'photos',
    label: 'Photos',
    component: 'image-field',
    sortable: false,
    computed: false,
    nullable: false,
    stacked: false,
    fullWidth: false,
    columnSpan: null,
    indexWidth: 32,
    borderless: false,
    compact: false,
    textAlign: 'left',
    placeholder: null,
    help: null,
    helpWidth: null,
    wrapping: false,
    section: null,
    autocomplete: null,
    meta: {},
    maxSize: 5,
    acceptedTypes: ['image/png', 'image/jpeg'],
    maxWidth: null,
    deletable: true,
    detailWidth: 200,
    multiple: true,
    maxFiles: 5,
    ...overrides,
  };
}

function photo(name: string) {
  return { path: `photos/${name}`, name, size: 120, preview: `/storage/photos/${name}`, thumbnail: `/storage/photos/thumb-${name}`, downloadable: true };
}

const three = [photo('a.png'), photo('b.png'), photo('c.png')];

function sized(name: string): File {
  return new File([new Uint8Array(10)], name, { type: 'image/png', lastModified: 1_700_000_000_000 });
}

/** A fake upload server that gives each upload of the page its own id: up-1, up-2, up-3. */
function server() {
  const calls: { method: string; url: string }[] = [];
  let started = 0;

  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    calls.push({ method, url });

    if (/\/chunks\/\d+$/.test(url)) {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    if (method === 'POST' && url.endsWith('/complete')) {
      return Promise.resolve(new Response('{}'));
    }

    if (method === 'POST') {
      started += 1;

      return Promise.resolve(new Response(JSON.stringify({ upload_id: `up-${String(started)}`, chunk_size: 1024 * 1024 }), { status: 201 }));
    }

    return Promise.resolve(new Response(JSON.stringify({ size: 0, received: [] })));
  });

  return { starts: () => calls.filter((call) => call.method === 'POST' && !call.url.endsWith('/complete')), completes: () => calls.filter((call) => call.url.endsWith('/complete')) };
}

function Harness({ field, initial, onChange }: { field: FieldSchema; initial: unknown; onChange: (value: unknown) => void }) {
  const [value, setValue] = useState(initial);

  return (
    <>
      <label htmlFor="photos">Photos</label>
      <FormField
        field={{ ...field, value }}
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
        id="photos"
        describedBy={undefined}
        invalid={false}
        disabled={false}
      />
    </>
  );
}

function renderForm(initial: unknown, onChange: (value: unknown) => void = () => undefined, field: FieldSchema = schema()) {
  return render(<Harness field={field} initial={initial} onChange={onChange} />);
}

function sources(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelectorAll('img'), (image) => image.getAttribute('src'));
}

beforeEach(() => {
  __panel.sharedProps.set({ basePath: '/lathe', resource: { uriKey: 'products' }, mode: 'update', id: 7 });
  window.sessionStorage.clear();
  URL.createObjectURL = () => 'blob:local';
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a multiple image field on the form', () => {
  it('draws a thumbnail per photo in order and removes the one picked, leaving the others as they are', async () => {
    const onChange = vi.fn();
    const { container } = renderForm(three, onChange);

    expect((await screen.findAllByRole('button', { name: /^Remove / })).map((button) => button.getAttribute('aria-label'))).toEqual(['Remove a.png', 'Remove b.png', 'Remove c.png']);
    expect(sources(container)).toEqual(['/storage/photos/a.png', '/storage/photos/b.png', '/storage/photos/c.png']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove b.png' }));

    expect(onChange).toHaveBeenCalledWith([three[0], three[2]]);
    expect(sources(container)).toEqual(['/storage/photos/a.png', '/storage/photos/c.png']);
  });

  it('says No file for an empty list', async () => {
    renderForm([]);

    expect(await screen.findByText('No file')).toBeTruthy();
  });

  it('adds photos one by one and ends with the old ones and the upload ids in pick order', async () => {
    const { starts, completes } = server();
    const drawn: unknown[] = [];
    const bitmap = { width: 400, height: 300, close: vi.fn() };
    const decode = vi.fn<(picked: Blob) => Promise<typeof bitmap>>(() => Promise.resolve(bitmap));
    vi.stubGlobal('createImageBitmap', decode);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ({ drawImage: (image: unknown) => drawn.push(image) }) as unknown as CanvasRenderingContext2D,
    );
    const objectUrl = vi.spyOn(URL, 'createObjectURL');
    const onChange = vi.fn();
    const { container } = renderForm([three[0]], onChange);
    const picker = await screen.findByRole('button', { name: 'Photos' });

    for (const name of ['x.png', 'y.png', 'z.png']) {
      pickFile(picker, sized(name));
      await waitFor(() => {
        expect(onChange).toHaveBeenCalledTimes(['x.png', 'y.png', 'z.png'].indexOf(name) + 1);
      });
    }

    expect(starts()).toHaveLength(3);
    expect(completes().map((call) => call.url)).toEqual(['/lathe/api/uploads/up-1/complete', '/lathe/api/uploads/up-2/complete', '/lathe/api/uploads/up-3/complete']);
    expect(onChange).toHaveBeenLastCalledWith([three[0], 'up-1', 'up-2', 'up-3']);
    // A strict policy's img-src blocks blob: and data: URLs, so each pending photo is drawn on a
    // canvas named by its file and loads no URL at all.
    expect(sources(container)).toEqual(['/storage/photos/a.png']);
    expect(objectUrl).not.toHaveBeenCalled();
    expect(screen.getAllByRole('img').map((image) => image.getAttribute('alt') ?? image.getAttribute('aria-label'))).toEqual(['a.png', 'x.png', 'y.png', 'z.png']);
    expect(decode.mock.calls.map(([file]) => (file as File).name)).toEqual(['x.png', 'y.png', 'z.png']);
    await waitFor(() => {
      expect(drawn).toEqual([bitmap, bitmap, bitmap]);
    });
    expect(Array.from(container.querySelectorAll('canvas'), (canvas) => [canvas.width, canvas.height])).toEqual([
      [256, 192],
      [256, 192],
      [256, 192],
    ]);
    expect(bitmap.close).toHaveBeenCalledTimes(3);
  });

  it('draws the placeholder for a picked photo the browser cannot decode', async () => {
    server();
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('undecodable')));
    const onChange = vi.fn();
    const { container } = renderForm([], onChange);

    pickFile(await screen.findByRole('button', { name: 'Photos' }), sized('x.png'));

    await waitFor(() => {
      expect(container.querySelector('[data-placeholder]')).not.toBeNull();
    });
    expect(container.querySelector('canvas')).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(['up-1']);
  });

  it('keeps two photos picked together', async () => {
    server();
    const onChange = vi.fn();
    renderForm([], onChange);
    const picker = await screen.findByRole('button', { name: 'Photos' });

    pickFile(picker, sized('x.png'));
    pickFile(picker, sized('y.png'));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith(['up-1', 'up-2']);
    });
  });

  it('stops taking photos at the maximum', async () => {
    const { starts } = server();
    const five = ['a', 'b', 'c', 'd', 'e'].map((letter) => photo(`${letter}.png`));
    renderForm(five);
    const picker = await screen.findByRole<HTMLButtonElement>('button', { name: 'Photos' });

    expect(picker.disabled).toBe(true);
    expect(picker.title).toBe('Photos may hold at most 5 files');
    fireEvent.click(picker);
    expect(starts()).toHaveLength(0);
  });

  it('draws a remote photo from its url and a placeholder when it fails', async () => {
    const remote = { path: 'https://cdn.example.test/a.jpg', name: 'a.jpg', size: null, preview: 'https://cdn.example.test/a.jpg', thumbnail: 'https://cdn.example.test/a.jpg', downloadable: false };
    const { container } = renderForm([remote]);

    await screen.findByRole('button', { name: 'Remove a.jpg' });
    expect(sources(container)).toEqual(['https://cdn.example.test/a.jpg']);

    fireEvent.error(container.querySelector('img') as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[data-placeholder]')).not.toBeNull();
  });

  it('counts a photo added or taken off as a change and the list put back as none', () => {
    const fields = [{ ...schema(), value: three }];

    expect(formChanged({ photos: three }, fields)).toBe(false);
    expect(formChanged({ photos: [three[0], three[2]] }, fields)).toBe(true);
    expect(formChanged({ photos: [...three, 'up-1'] }, fields)).toBe(true);
    expect(formChanged({ photos: [three[2], three[1], three[0]] }, fields)).toBe(true);
    expect(formChanged({ photos: structuredClone(three) }, fields)).toBe(false);
  });
});

describe('a multiple image field on the detail page and the index', () => {
  it('draws every photo in order on the detail page, 96 px at most', () => {
    const { container } = render(<DetailField field={{ ...schema(), value: three, display: 'a.png, b.png, c.png' }} />);

    expect(sources(container)).toEqual(['/storage/photos/a.png', '/storage/photos/b.png', '/storage/photos/c.png']);
    expect(container.querySelector('img')?.style.width).toBe('96px');
  });

  it('draws the first three thumbnails on the index and counts the rest', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((letter) => photo(`${letter}.png`));
    const { container } = render(<IndexField field={schema()} cell={{ value: five, display: 'a.png, b.png' }} />);

    expect(sources(container)).toEqual(['/storage/photos/thumb-a.png', '/storage/photos/thumb-b.png', '/storage/photos/thumb-c.png']);
    expect(container.textContent).toBe('+2');
  });

  it('draws no count for three photos or fewer', () => {
    const { container } = render(<IndexField field={schema()} cell={{ value: three, display: 'a.png' }} />);

    expect(container.querySelectorAll('img')).toHaveLength(3);
    expect(container.textContent).toBe('');
  });

  it('keeps the placeholder for an empty list', () => {
    const { container } = render(<IndexField field={schema()} cell={{ value: [], display: '' }} />);

    expect(container.querySelector('[data-placeholder]')).not.toBeNull();
    expect(render(<DetailField field={{ ...schema(), value: [], display: '' }} />).container.textContent).toBe('—');
  });
});

describe('a single image field', () => {
  it('still draws and removes one file', async () => {
    const onChange = vi.fn();
    const single = schema({ multiple: undefined, maxFiles: undefined });
    const { container } = render(
      <FormField field={{ ...single, value: three[0] }} value={three[0]} onChange={onChange} id="photos" describedBy={undefined} invalid={false} disabled={false} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(container.querySelectorAll('img')).toHaveLength(1);
  });
});

describe('the Product pages', () => {
  const resource = { uriKey: 'products', label: 'Products', singularLabel: 'Product', abilities: { create: true } };
  const layout = [
    { type: 'panel' as const, attribute: 'details', name: 'Details', fields: ['photos'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false },
  ];

  it('shows the three saved photos as thumbnails in order on the record page', () => {
    renderPage('Resources/Detail', {
      resource,
      breadcrumbs: [],
      record: {
        id: 7,
        title: 'Desk',
        subtitle: '',
        avatar: null,
        fields: [{ ...schema(), value: three, display: 'a.png, b.png, c.png' }],
        layout,
        abilities: { view: true, update: true, delete: false, replicate: false, restore: false, forceDelete: false },
        trashed: false,
      },
    });

    expect(screen.getAllByRole('img').map((image) => image.getAttribute('alt'))).toEqual(['a.png', 'b.png', 'c.png']);
  });

  it('shows a photo just picked on the product form as a canvas thumbnail, loading no blob: or data: URL', async () => {
    server();
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 400, height: 300, close: () => undefined }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ drawImage: () => undefined }) as unknown as CanvasRenderingContext2D);
    renderPage('Resources/Form', {
      resource,
      mode: 'update',
      id: 7,
      title: 'Desk',
      breadcrumbs: [],
      form: { fields: [{ ...schema(), value: [three[0]] }], layout, updatedAt: '2026-10-14T09:00:00.000Z' },
      submitLabel: 'Update Product',
    });

    pickFile(await screen.findByRole('button', { name: 'Photos' }), sized('x.png'));

    expect((await screen.findByRole('img', { name: 'x.png' })).tagName).toBe('CANVAS');
    expect(screen.getAllByRole('img').map((image) => image.getAttribute('src') ?? image.tagName)).toEqual(['/storage/photos/a.png', 'CANVAS']);
  });

  it('shows the three photos on the form and sends them back unchanged when saved untouched', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id: 7, redirect: 'products/7' }), { status: 200 }));
    vi.spyOn(router, 'visit').mockImplementation(() => undefined);
    renderPage('Resources/Form', {
      resource,
      mode: 'update',
      id: 7,
      title: 'Desk',
      breadcrumbs: [],
      form: { fields: [{ ...schema(), value: three }], layout, updatedAt: '2026-10-14T09:00:00.000Z' },
      submitLabel: 'Update Product',
    });

    await screen.findByRole('button', { name: 'Remove b.png' });
    expect(screen.getAllByRole('img').map((image) => image.getAttribute('alt'))).toEqual(['a.png', 'b.png', 'c.png']);

    fireEvent.click(screen.getByRole('button', { name: 'Update Product' }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;

    expect([url, init?.method]).toEqual(['/lathe/api/resources/products/7', 'PUT']);
    expect(body.photos).toEqual(three);
    expect('photos_removed' in body).toBe(false);
  });
});
