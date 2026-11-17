'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { authClient } from '@/lib/auth-client';
import { portfolioPath } from '@/lib/paths';

interface UserMenuProps {
  name: string;
  username: string;
  initials: string;
  avatarUrl: string | null;
}

export function UserMenu({ name, username, initials, avatarUrl }: UserMenuProps) {
  const t = useTranslations('header');
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut();
    router.push('/');
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('menuLabel', { name })}
        className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Avatar>
          {/* Decorative: the trigger's aria-label already names the account. */}
          {avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null}
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuLabel className="grid">
          <span className="truncate font-medium">{name}</span>
          <span className="text-muted-foreground truncate text-sm font-normal">@{username}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={portfolioPath(username)}>{t('portfolio')}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/panel">{t('panel')}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={signingOut} onSelect={() => void signOut()}>
          {t('signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
