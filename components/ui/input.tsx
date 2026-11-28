import * as React from 'react';

import { cn } from '@/lib/utils';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Renders the error styling and wires aria-invalid for screen readers. */
  invalid?: boolean;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, invalid, 'aria-invalid': ariaInvalid, ...props }, ref) => {
    const isInvalid = invalid ?? (ariaInvalid === true || ariaInvalid === 'true');
    return (
      <input
        type={type}
        aria-invalid={isInvalid || undefined}
        className={cn(
          'flex h-11 w-full rounded-xl border border-input bg-card px-3.5 py-2 text-sm ring-offset-background transition-[border-color,box-shadow] duration-150',
          'file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
          'placeholder:text-muted-foreground',
          'focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card',
          'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60',
          isInvalid && 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/25',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export { Input };
