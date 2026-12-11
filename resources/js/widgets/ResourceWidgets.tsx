import { useLathe } from '@lathephp/core';
import type { WidgetDescriptor } from './types';
import { WidgetGrid } from './WidgetGrid';

interface ResourceWidgetsProps {
  /** The page's widgets prop: the cards this user may see here. */
  widgets: WidgetDescriptor[];
  /** resources/{r} or resources/{r}/lenses/{l}, under the API path. */
  path: string;
  /** Given on a detail page. */
  resourceId?: string;
  /** Given on a Resource index: the list's tab and search, which the cards follow as well as its filters. */
  list?: Record<string, string>;
}

/**
 * The cards of a Resource index, detail page or lens. The page lists them and loads this
 * module only when the list is not empty; each card fetches its own value.
 */
export function ResourceWidgets({ widgets, path, resourceId, list }: ResourceWidgetsProps) {
  const { apiPath } = useLathe();

  if (widgets.length === 0) {
    return null;
  }

  const params = resourceId === undefined ? list : { resourceId };

  return <WidgetGrid widgets={widgets} valueUrl={`${apiPath}/${path}/widgets`} params={params === undefined || Object.keys(params).length === 0 ? undefined : params} />;
}
