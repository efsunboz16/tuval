import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Slot } from 'radix-ui';

// DESIGN.md §2, §5.1, §9: 6px corners, no shadows, two-tone focus ring.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-transparent type-label whitespace-nowrap transition-colors duration-(--duration-quick) ease-standard outline-none select-none focus-visible:focus-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /** Payne fill: the one primary action on a screen. */
        default: 'bg-primary text-primary-foreground hover:bg-primary/88',
        /** Field-strength border, for secondary actions next to a primary one. */
        outline:
          'border-input bg-transparent text-foreground hover:bg-muted aria-expanded:bg-muted',
        /** Quiet gesso fill. */
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_6%)]',
        ghost: 'text-foreground hover:bg-muted aria-expanded:bg-muted',
        /** Delete and other irreversible actions. Alizarin with titanyum text in both themes. */
        destructive: 'bg-alizarin text-titanyum hover:bg-alizarin/88',
        link: 'h-auto px-0 text-foreground underline underline-offset-4 hover:decoration-2',
      },
      size: {
        default: 'h-10 px-4',
        sm: 'h-8 px-3',
        lg: 'h-12 px-5',
        icon: 'size-10',
        'icon-sm': 'size-8',
        'icon-lg': 'size-12',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
