import type { ComponentProps } from 'react';

// The panel's own copy for first paint, for a form's error summary. The @lathephp/ui entry
// carries Base UI and every kit component, and a form page's first load leaves it out. The
// classes are the kit Alert's, so the active style's cn-alert rules draw it.
type AlertVariant = 'default' | 'destructive' | 'warning';

export function Alert({ variant = 'default', className, ...props }: ComponentProps<'div'> & { variant?: AlertVariant }) {
  return <div data-slot="alert" role="alert" className={['cn-alert group/alert relative w-full', `cn-alert-variant-${variant}`, className].join(' ')} {...props} />;
}

export function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-title" className={['cn-alert-title [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground', className].join(' ')} {...props} />;
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-description" className={['cn-alert-description [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground', className].join(' ')} {...props} />;
}
