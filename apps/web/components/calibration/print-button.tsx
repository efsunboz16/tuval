'use client';

import { Button } from '@/components/ui/button';

/** Opens the browser's print dialog; the page prints only its cards (globals.css). */
export function PrintButton({ label }: { label: string }) {
  return (
    <Button type="button" onClick={() => window.print()} className="justify-self-start">
      {label}
    </Button>
  );
}
