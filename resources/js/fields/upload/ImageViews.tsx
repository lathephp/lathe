import { Suspense, useState } from 'react';
import { lazyNamed } from '../../lib/lazy';
import { cn } from '../../lib/cn';
import type { DetailFieldProps, FormFieldProps, IndexFieldProps } from '../registry';
import type { FieldSchema } from '../types';
import { asFile, asFiles, FileControl, ImagePlaceholder, type FileData } from './file';

// The multiple control loads with a form too, apart from the single file's.
const MultiImageControl = lazyNamed(() => import('./MultiImageControl').then((module) => module.MultiImageControl));

/** A multiple field's index cell draws this many thumbnails, then a count of the rest. */
const THUMBNAILS_ON_INDEX = 3;
/** The widest a thumbnail of a multiple field gets on the detail page and the form. */
const DETAIL_WIDTH_OF_MANY = 96;

function width(value: unknown, fallback: number): number {
  return typeof value === 'number' && value > 0 ? value : fallback;
}

function Picture({ field, file, size, source }: { field: FieldSchema; file: FileData; size: number; source: string | null }) {
  const [failed, setFailed] = useState(false);
  const rounded = field.rounded === true;

  if (source === null || failed) {
    return <ImagePlaceholder size={size} rounded={rounded} />;
  }

  return (
    <img
      src={source}
      alt={file.name}
      loading="lazy"
      style={{ width: size, aspectRatio: typeof field.aspect === 'string' ? field.aspect : '1 / 1' }}
      className={cn('shrink-0 object-cover', rounded ? 'rounded-full' : field.squared === true ? 'rounded-none' : 'rounded-md')}
      onError={() => {
        setFailed(true);
      }}
    />
  );
}

export function ImageIndex({ field, cell }: IndexFieldProps) {
  if (field.multiple === true) {
    const files = asFiles(cell.value);
    const size = width(field.indexWidth, 32);

    if (files.length > 0) {
      return (
        <span className="inline-flex items-center gap-1">
          {files.slice(0, THUMBNAILS_ON_INDEX).map((item, at) => (
            <Picture key={`${String(at)}-${item.path}`} field={field} file={item} size={size} source={item.thumbnail ?? item.preview} />
          ))}
          {files.length > THUMBNAILS_ON_INDEX && <span className="text-xs text-muted-foreground">{`+${String(files.length - THUMBNAILS_ON_INDEX)}`}</span>}
        </span>
      );
    }

    return cell.display === '' ? <ImagePlaceholder size={size} rounded={field.rounded === true} /> : cell.display;
  }

  const file = asFile(cell.value);

  if (file === null) {
    return cell.display === '' ? <ImagePlaceholder size={width(field.indexWidth, 32)} rounded={field.rounded === true} /> : cell.display;
  }

  return <Picture field={field} file={file} size={width(field.indexWidth, 32)} source={file.thumbnail ?? file.preview} />;
}

export function ImageDetail({ field }: DetailFieldProps) {
  if (field.multiple === true) {
    const files = asFiles(field.value);
    const size = Math.min(width(field.detailWidth, 128), DETAIL_WIDTH_OF_MANY);

    if (files.length > 0) {
      return (
        <div className="flex flex-wrap gap-2">
          {files.map((item, at) => (
            <Picture key={`${String(at)}-${item.path}`} field={field} file={item} size={size} source={item.preview ?? item.thumbnail} />
          ))}
        </div>
      );
    }

    return field.display === '' ? <span className="text-muted-foreground">—</span> : field.display;
  }

  const file = asFile(field.value);

  if (file === null) {
    return field.display === '' ? <span className="text-muted-foreground">—</span> : field.display;
  }

  return <Picture field={field} file={file} size={width(field.detailWidth, 128)} source={file.preview ?? file.thumbnail} />;
}

export function ImageForm(props: FormFieldProps) {
  if (props.field.multiple === true) {
    const size = Math.min(width(props.field.detailWidth, 128), DETAIL_WIDTH_OF_MANY);

    return (
      <Suspense fallback={<div className="h-9" aria-hidden="true" />}>
        <MultiImageControl {...props} media={(file) => <Picture field={props.field} file={file} size={size} source={file.preview ?? file.thumbnail} />} />
      </Suspense>
    );
  }

  return <FileControl {...props} media={(file) => <Picture field={props.field} file={file} size={width(props.field.detailWidth, 128)} source={file.preview ?? file.thumbnail} />} />;
}
