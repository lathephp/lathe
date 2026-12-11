import { useShortcut, useTranslation } from '@lathephp/core';
import { Button } from '@lathephp/ui';
import { Bell } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Badge } from '../components/ui/Badge';
import { useNotifications } from './useNotifications';

// The panel loads on first open, so every page's first load carries only the bell.
const NotificationPanel = lazy(() => import('./NotificationPanel').then((module) => ({ default: module.NotificationPanel })));

interface Props {
  basePath: string;
  pollingInterval: number;
  showUnreadCount: boolean;
}

/** The header bell with its unread dot or count, and the panel it opens; `n` toggles the panel. */
export function NotificationCenter({ basePath, pollingInterval, showUnreadCount }: Props) {
  const { __ } = useTranslation();
  const [open, setOpen] = useState(false);
  const state = useNotifications(basePath, pollingInterval, open);

  useShortcut('n', () => {
    setOpen((was) => !was);
  });

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        aria-label={__('Notifications')}
        aria-keyshortcuts="N"
        aria-expanded={open}
        onClick={() => {
          setOpen((was) => !was);
        }}
      >
        <Bell aria-hidden="true" className="size-4" />
        {state.unread > 0 &&
          (showUnreadCount ? (
            // The primary pair is set here too, since nova's default badge is subtle and sera's has no ground.
            <Badge className="absolute -end-1 -top-1 min-w-4 bg-primary px-1 text-primary-foreground">{state.unread > 99 ? '99+' : state.unread}</Badge>
          ) : (
            <span data-testid="unread-dot" className="absolute end-1.5 top-1.5 size-2 rounded-full bg-brand" />
          ))}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <NotificationPanel
            state={state}
            onClose={() => {
              setOpen(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
