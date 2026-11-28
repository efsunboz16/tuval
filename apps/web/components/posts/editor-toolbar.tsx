'use client';

import { isSafePostLink, POST_IMAGE_ALT_MAX } from '@tuval/shared';
import { useEditorState, type Editor } from '@tiptap/react';
import {
  BoldIcon,
  Heading2Icon,
  Heading3Icon,
  ImagePlusIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  Redo2Icon,
  Undo2Icon,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type FormEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { POST_IMAGE_ACCEPT, uploadPostImage, type PostUploadError } from '@/lib/post-upload';
import { cn } from '@/lib/utils';

/**
 * The editor's tools (ARCHITECTURE.md §8.5): headings, emphasis, lists, quotes, links and
 * images, nothing more; the API accepts no other content. A link is typed in a small form
 * under the bar; an image is uploaded, then described before it goes in (alt text is
 * required, CLAUDE.md).
 */

function ToolButton({
  icon: Icon,
  label,
  active,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={onClick}
      // Keep the selection in the text while pressing a tool.
      onMouseDown={(event) => event.preventDefault()}
      className={cn(
        'grid size-9 place-items-center rounded-control text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:bg-muted hover:text-foreground focus-visible:focus-ring disabled:pointer-events-none disabled:opacity-40',
        active && 'bg-foreground text-background hover:bg-foreground hover:text-background',
      )}
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}

/** "ornek.org/sayfa" means https://ornek.org/sayfa; an address is checked before use. */
function normaliseHref(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const href = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isSafePostLink(href) ? href : null;
}

type Panel = { kind: 'link' } | { kind: 'image'; url: string } | null;

export function EditorToolbar({ editor, postId }: { editor: Editor; postId: string }) {
  const t = useTranslations('clubs.postEditor.toolbar');
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [href, setHref] = useState('');
  const [alt, setAlt] = useState('');
  const [linkError, setLinkError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<PostUploadError | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      h2: current.isActive('heading', { level: 2 }),
      h3: current.isActive('heading', { level: 3 }),
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      bullet: current.isActive('bulletList'),
      ordered: current.isActive('orderedList'),
      quote: current.isActive('blockquote'),
      link: current.isActive('link'),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();

  function openLink() {
    setHref((editor.getAttributes('link').href as string | undefined) ?? '');
    setLinkError(false);
    setPanel({ kind: 'link' });
  }

  function applyLink(event: FormEvent) {
    event.preventDefault();
    const value = normaliseHref(href);
    if (!value) return setLinkError(true);
    chain().extendMarkRange('link').setLink({ href: value }).run();
    setPanel(null);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    const result = await uploadPostImage(postId, 'image', file);
    setUploading(false);
    if ('error' in result) return setUploadError(result.error);
    setAlt('');
    setPanel({ kind: 'image', url: result.url });
  }

  function insertImage(event: FormEvent) {
    event.preventDefault();
    if (panel?.kind !== 'image' || alt.trim() === '') return;
    chain().setImage({ src: panel.url, alt: alt.trim() }).run();
    setPanel(null);
  }

  return (
    <div className="sticky top-0 z-10 grid gap-3 border-b border-cetvel bg-background py-2">
      <div role="toolbar" aria-label={t('label')} className="flex flex-wrap items-center gap-1">
        <ToolButton
          icon={Heading2Icon}
          label={t('h2')}
          active={state.h2}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        />
        <ToolButton
          icon={Heading3Icon}
          label={t('h3')}
          active={state.h3}
          onClick={() => chain().toggleHeading({ level: 3 }).run()}
        />
        <span aria-hidden className="mx-1 h-5 w-px bg-cetvel" />
        <ToolButton
          icon={BoldIcon}
          label={t('bold')}
          active={state.bold}
          onClick={() => chain().toggleBold().run()}
        />
        <ToolButton
          icon={ItalicIcon}
          label={t('italic')}
          active={state.italic}
          onClick={() => chain().toggleItalic().run()}
        />
        <ToolButton icon={LinkIcon} label={t('link')} active={state.link} onClick={openLink} />
        <span aria-hidden className="mx-1 h-5 w-px bg-cetvel" />
        <ToolButton
          icon={ListIcon}
          label={t('bulletList')}
          active={state.bullet}
          onClick={() => chain().toggleBulletList().run()}
        />
        <ToolButton
          icon={ListOrderedIcon}
          label={t('orderedList')}
          active={state.ordered}
          onClick={() => chain().toggleOrderedList().run()}
        />
        <ToolButton
          icon={QuoteIcon}
          label={t('quote')}
          active={state.quote}
          onClick={() => chain().toggleBlockquote().run()}
        />
        <ToolButton
          icon={ImagePlusIcon}
          label={uploading ? t('uploading') : t('image')}
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
        />
        <span aria-hidden className="mx-1 h-5 w-px bg-cetvel" />
        <ToolButton
          icon={Undo2Icon}
          label={t('undo')}
          disabled={!state.canUndo}
          onClick={() => chain().undo().run()}
        />
        <ToolButton
          icon={Redo2Icon}
          label={t('redo')}
          disabled={!state.canRedo}
          onClick={() => chain().redo().run()}
        />
        <input
          ref={fileRef}
          type="file"
          accept={POST_IMAGE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void onFile(file);
          }}
        />
      </div>

      {uploadError ? (
        <FormMessage tone="error">{t(`uploadErrors.${uploadError}`)}</FormMessage>
      ) : null}

      {panel?.kind === 'link' ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={applyLink}
          aria-label={t('linkForm')}
        >
          <div className="grid min-w-60 flex-1 gap-1.5">
            <Label htmlFor={`${id}-href`}>{t('linkAddress')}</Label>
            <Input
              id={`${id}-href`}
              value={href}
              inputMode="url"
              autoComplete="off"
              autoFocus
              aria-invalid={linkError || undefined}
              aria-describedby={linkError ? `${id}-href-error` : undefined}
              onChange={(event) => setHref(event.target.value)}
            />
          </div>
          <Button type="submit" size="sm">
            {t('linkApply')}
          </Button>
          {state.link ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                chain().extendMarkRange('link').unsetLink().run();
                setPanel(null);
              }}
            >
              {t('linkRemove')}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={() => setPanel(null)}>
            {t('cancel')}
          </Button>
          {linkError ? (
            <p id={`${id}-href-error`} className="w-full type-label-info text-destructive">
              {t('linkInvalid')}
            </p>
          ) : null}
        </form>
      ) : null}

      {panel?.kind === 'image' ? (
        <form
          className="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)] sm:items-start"
          onSubmit={insertImage}
          aria-label={t('imageForm')}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- the uploaded file, before it is placed */}
          <img
            src={panel.url}
            alt=""
            className="aspect-square w-24 border border-cetvel object-contain"
          />
          <div className="grid gap-2">
            <Label htmlFor={`${id}-alt`}>{t('alt')}</Label>
            <Input
              id={`${id}-alt`}
              value={alt}
              maxLength={POST_IMAGE_ALT_MAX}
              autoFocus
              required
              aria-describedby={`${id}-alt-hint`}
              onChange={(event) => setAlt(event.target.value)}
            />
            <p id={`${id}-alt-hint`} className="type-label-info text-muted-foreground">
              {t('altHint')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={alt.trim() === ''}>
                {t('imageInsert')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPanel(null)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
