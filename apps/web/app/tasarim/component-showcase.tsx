'use client';

import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { toast } from 'sonner';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const TECHNIQUES = ['suluboya', 'yagliboya', 'gravur', 'karakalem'] as const;
const TABS = ['posts', 'gallery', 'competitions', 'members'] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-cetvel grid gap-6 border-t pt-4">
      <h2 className="type-h3">{title}</h2>
      {children}
    </section>
  );
}

export function ComponentShowcase() {
  const t = useTranslations('designPage');

  return (
    <TooltipProvider>
      <div id="bilesenler" className="grid scroll-mt-24 gap-12">
        <h2 className="border-t border-cetvel pt-4 type-h2">{t('sections.components')}</h2>
        <Section title={t('sections.buttons')}>
          <div className="flex flex-wrap items-center gap-3">
            <Button>{t('sample.publish')}</Button>
            <Button variant="outline">{t('sample.saveDraft')}</Button>
            <Button variant="secondary">{t('sample.edit')}</Button>
            <Button variant="ghost">{t('sample.cancel')}</Button>
            <Button variant="destructive">
              <Trash2Icon />
              {t('sample.delete')}
            </Button>
            <Button variant="link">{t('sample.more')}</Button>
            <Button disabled>{t('sample.disabled')}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm">{t('sample.publish')}</Button>
            <Button size="lg">{t('sample.publish')}</Button>
            <Button size="icon-sm" variant="outline" aria-label={t('sample.edit')}>
              <PencilIcon />
            </Button>
            <Button size="icon" variant="outline" aria-label={t('sample.edit')}>
              <PencilIcon />
            </Button>
            <Button size="icon-lg" aria-label={t('sample.edit')}>
              <PencilIcon />
            </Button>
          </div>
        </Section>

        <Section title={t('sections.fields')}>
          <div className="grid max-w-xl gap-6">
            <div className="grid gap-2">
              <Label htmlFor="demo-title">{t('sample.titleLabel')}</Label>
              <Input
                id="demo-title"
                placeholder={t('sample.titlePlaceholder')}
                aria-describedby="demo-title-hint"
              />
              <p id="demo-title-hint" className="text-muted-foreground type-label-info">
                {t('sample.titleHint')}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="demo-year">{t('sample.yearLabel')}</Label>
              <Input
                id="demo-year"
                defaultValue="26"
                aria-invalid
                aria-describedby="demo-year-error"
              />
              <p id="demo-year-error" className="text-destructive type-label-info">
                {t('sample.yearError')}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="demo-technique">{t('sample.techniqueLabel')}</Label>
              <Select>
                <SelectTrigger id="demo-technique">
                  <SelectValue placeholder={t('sample.techniquePlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {TECHNIQUES.map((key) => (
                    <SelectItem key={key} value={key}>
                      {t(`sample.techniques.${key}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="demo-description">{t('sample.descriptionLabel')}</Label>
              <Textarea id="demo-description" />
            </div>
          </div>
        </Section>

        <Section title={t('sections.choices')}>
          <div className="grid max-w-xl gap-4">
            <div className="flex items-start gap-3">
              <Checkbox id="demo-consent" defaultChecked />
              <Label htmlFor="demo-consent" className="type-label-info pt-px">
                {t('sample.consent')}
              </Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="demo-notify" defaultChecked />
              <Label htmlFor="demo-notify">{t('sample.notifications')}</Label>
            </div>
          </div>
        </Section>

        <Section title={t('sections.overlays')}>
          <div className="flex flex-wrap items-center gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">{t('sample.dialogOpen')}</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('sample.dialogTitle')}</DialogTitle>
                  <DialogDescription>{t('sample.dialogBody')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">{t('sample.cancel')}</Button>
                  </DialogClose>
                  <Button variant="destructive">{t('sample.delete')}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline">{t('sample.sheetOpen')}</Button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>{t('sample.sheetTitle')}</SheetTitle>
                  <SheetDescription>{t('sample.sheetBody')}</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <MoreHorizontalIcon />
                  {t('sample.menuOpen')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="min-w-48">
                <DropdownMenuLabel>{t('sample.menuLabel')}</DropdownMenuLabel>
                <DropdownMenuItem>
                  <PencilIcon />
                  {t('sample.edit')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">
                  <Trash2Icon />
                  {t('sample.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost">{t('sample.more')}</Button>
              </TooltipTrigger>
              <TooltipContent>{t('sample.tooltip')}</TooltipContent>
            </Tooltip>

            <Button variant="secondary" onClick={() => toast(t('sample.toast'))}>
              {t('sample.toastButton')}
            </Button>
          </div>
        </Section>

        <Section title={t('sections.tabs')}>
          <Tabs defaultValue="posts">
            <TabsList>
              {TABS.map((key) => (
                <TabsTrigger key={key} value={key}>
                  {t(`sample.tabs.${key}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            {TABS.map((key) => (
              <TabsContent key={key} value={key}>
                {t('sample.tabsBody', { tab: t(`sample.tabs.${key}`) })}
              </TabsContent>
            ))}
          </Tabs>
        </Section>

        <Section title={t('sections.badges')}>
          <div className="flex flex-wrap items-center gap-3">
            <Badge>{t('sample.badges.announcement')}</Badge>
            <Badge variant="outline">{t('sample.badges.news')}</Badge>
            <Badge variant="strong">{t('sample.badges.member')}</Badge>
            <Badge variant="secki">{t('sample.badges.secki')}</Badge>
            <Badge variant="outline">{t('sample.badges.technique')}</Badge>
            <Avatar size="sm">
              <AvatarFallback>EA</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>EA</AvatarFallback>
            </Avatar>
            <Avatar size="lg">
              <AvatarFallback>EA</AvatarFallback>
            </Avatar>
          </div>
        </Section>

        <Section title={t('sections.skeleton')}>
          <div className="grid grid-cols-2 items-end gap-6 sm:grid-cols-4">
            <Skeleton ratio={4 / 3} />
            <Skeleton ratio={3 / 4} />
            <Skeleton ratio={1} />
            <div className="grid gap-2">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
        </Section>

        <Section title={t('sections.empty')}>
          <EmptyState action={<Button>{t('sample.emptyAction')}</Button>}>
            {t('sample.empty')}
          </EmptyState>
        </Section>
      </div>
    </TooltipProvider>
  );
}
