import { Head } from '@inertiajs/react';
import { __panel, useTranslation } from '@lathephp/core';
import { createElement, lazy, Suspense, useEffect } from 'react';

// Only a SettingsPage draws the form, so other pages never load the field code.
const SettingsForm = lazy(() => import('./SettingsForm'));

interface PageRouteProps {
  pageKey: string;
  pagePath: string;
  path: string;
  title: string;
  settings?: boolean;
}

/**
 * Hosts the component a module registered with page(uriKey, component) at /lathe/pages/{uriKey}.
 * A key no module registered shows an in-shell notice and logs the key. The component gets the
 * page's own path as basePath. A SettingsPage (settings: true) draws its form instead.
 */
export default function Page({ pageKey, pagePath, path, title, settings = false }: PageRouteProps) {
  const { __ } = useTranslation();
  const page = settings ? undefined : __panel.pageComponent(pageKey);

  useEffect(() => {
    if (!settings && page === undefined) {
      console.error(`[lathe] no component is registered for the page "${pageKey}"`);
    }
  }, [page, pageKey, settings]);

  if (settings) {
    return (
      <Suspense fallback={<div aria-hidden="true" className="h-64" />}>
        <SettingsForm pageKey={pageKey} title={title} />
      </Suspense>
    );
  }

  return (
    <>
      <Head title={title} />
      {page === undefined ? (
        <p className="text-sm text-muted-foreground">{__('This page is not available.')}</p>
      ) : (
        <Suspense fallback={null}>{createElement(page, { pageKey, basePath: pagePath, path })}</Suspense>
      )}
    </>
  );
}
