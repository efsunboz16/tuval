'use client';

import { useRouter } from 'next/navigation';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface MediumSelectProps {
  label: string;
  /** "All techniques" first, then each technique; the value is the URL to go to. */
  options: { value: string; label: string; href: string }[];
  value: string;
}

/**
 * The technique filter (ROADMAP 5.4). Choosing one goes to the gallery with it in the URL,
 * replacing the history entry's scroll position the way a link would.
 */
export function MediumSelect({ label, options, value }: MediumSelectProps) {
  const router = useRouter();
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next);
        if (option) router.push(option.href);
      }}
    >
      <SelectTrigger aria-label={label} className="w-full sm:w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
