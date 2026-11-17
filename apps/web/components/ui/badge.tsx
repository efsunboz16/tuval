import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Slot } from 'radix-ui';

// Rozet: pill-shaped so it never reads as a button. Sentence case, never uppercased
// (DESIGN.md §3.2). Post types sit next to the date in lists, not above titles.
const badgeVariants = cva(
  'inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2.5 type-small whitespace-nowrap transition-colors focus-visible:focus-ring [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        /** Gesso fill: post type, technique, tag. */
        default: 'bg-secondary text-secondary-foreground [a]:hover:bg-muted',
        /** Outline for lighter lists. */
        outline: 'border-input text-foreground [a]:hover:bg-muted',
        /** Payne fill: club role, status. */
        strong: 'bg-primary text-primary-foreground',
        /** Kadmiyum: "Seçki" and near deadlines only. Payne text on the accent. */
        secki: 'bg-kadmiyum text-payne',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function Badge({
  className,
  variant = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'span';

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
