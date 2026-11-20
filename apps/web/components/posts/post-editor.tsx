'use client';

import {
  CLUB_POST_TYPES,
  POST_EVENT_LOCATION_MAX,
  POST_EXCERPT_MAX,
  POST_TITLE_MAX,
  type ClubPostType,
  type ManagedPost,
  type PostVisibility,
} from '@tuval/shared';
import Image from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { fieldClassName, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { clubPostPreviewPath, clubPostsManagePath } from '@/lib/club-paths';
import { istanbulInputToIso, isoToIstanbulInput } from '@/lib/istanbul-time';
import { createPostSaver, type SaveState } from '@/lib/post-saver';
import { cn } from '@/lib/utils';

import { EditorToolbar } from './editor-toolbar';
import { PostCover } from './post-cover';
import { PostPublishing } from './post-publishing';

/**
 * A post's editor (ROADMAP 6.5, ARCHITECTURE.md §8.5): title, excerpt, cover, the text in
 * Tiptap, event details and who may read it. Every change is saved five seconds after the
 * last one, and on leaving the page (lib/post-saver.ts).
 */

interface Fields {
  type: ClubPostType;
  title: string;
  excerpt: string;
  visibility: PostVisibility;
  startsAt: string;
  endsAt: string;
  location: string;
}

function fieldsOf(post: ManagedPost): Fields {
  return {
    type: CLUB_POST_TYPES.find((type) => type === post.type) ?? 'news',
    title: post.title,
    excerpt: post.excerpt ?? '',
    visibility: post.visibility,
    startsAt: isoToIstanbulInput(post.event?.startsAt ?? null),
    endsAt: isoToIstanbulInput(post.event?.endsAt ?? null),
    location: post.event?.location ?? '',
  };
}

/**
 * The document as the API takes it: images only from this post's own uploads and with
 * their alt text. Pasted images are refused on the way in already; this is the last check.
 */
function cleanContent(node: JSONContent, postId: string): JSONContent | null {
  if (node.type === 'image') {
    const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
    const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt.trim() : '';
    const own = new RegExp(`/posts/${postId}/[0-9a-f]{8}\\.webp$`).test(src);
    return own && alt ? { type: 'image', attrs: { src, alt } } : null;
  }
  if (!node.content) return node;
  return {
    ...node,
    content: node.content.flatMap((child) => cleanContent(child, postId) ?? []),
  };
}

/** The event part of a save; `invalid` when it ends before it starts. */
function eventOf(fields: Fields) {
  if (fields.type !== 'event') return { event: null };
  const startsAt = istanbulInputToIso(fields.startsAt);
  if (!startsAt) return { event: null };
  const endsAt = istanbulInputToIso(fields.endsAt);
  if (endsAt && endsAt < startsAt) return 'invalid' as const;
  return { event: { startsAt, endsAt, location: fields.location.trim() || null } };
}

export function PostEditor({ initial, clubSlug }: { initial: ManagedPost; clubSlug: string }) {
  const t = useTranslations('clubs.postEditor');
  const tType = useTranslations('post.type');
  const id = useId();
  const router = useRouter();

  const [fields, setFields] = useState<Fields>(() => fieldsOf(initial));
  const [post, setPost] = useState(initial);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saver] = useState(() =>
    createPostSaver({
      postId: initial.id,
      version: initial.updatedAt,
      onState: setSaveState,
      onPost: setPost,
    }),
  );

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        strike: false,
        underline: false,
        link: {
          openOnClick: false,
          autolink: true,
          protocols: ['mailto'],
          HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null },
        },
      }),
      Image.configure({ allowBase64: false }),
      Placeholder.configure({ placeholder: t('placeholder') }),
    ],
    content: initial.content,
    editorProps: {
      attributes: {
        class: 'post-body min-h-80 py-6 focus-visible:outline-none',
        'aria-label': t('content'),
        'aria-multiline': 'true',
        role: 'textbox',
      },
      // Images come in through the upload button only, never pasted from elsewhere.
      transformPastedHTML: (html) => html.replace(/<img\b[^>]*>/gi, ''),
      handleDrop: (_view, event) => Boolean(event.dataTransfer?.files.length),
    },
    onUpdate: () => saver.markDirty(),
  });

  // What a save sends: the fields as they are now, and the document.
  useEffect(() => {
    saver.setBody(() => {
      const event = eventOf(fields);
      if (fields.title.trim() === '' || event === 'invalid') return null;
      const doc = editor?.getJSON();
      return {
        type: fields.type,
        title: fields.title.trim(),
        excerpt: fields.excerpt.trim() || null,
        visibility: fields.visibility,
        ...event,
        ...(doc ? { content: cleanContent(doc, initial.id) ?? { type: 'doc', content: [] } } : {}),
      };
    });
  }, [editor, fields, initial.id, saver]);

  // Leaving: within the app what is due is saved at once; closing the tab sends it with
  // `keepalive`, and the browser asks first while a save is due.
  useEffect(() => {
    const onPageHide = () => saver.sendBeacon();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (saver.hasUnsaved()) event.preventDefault();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      saver.dispose();
    };
  }, [saver]);

  function update<K extends keyof Fields>(key: K, value: Fields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
    saver.markDirty();
  }

  async function openPreview() {
    if (await saver.flush()) router.push(clubPostPreviewPath(clubSlug, initial.id));
  }

  const isEvent = fields.type === 'event';
  const eventInvalid = eventOf(fields) === 'invalid';

  return (
    <div className="grid gap-10">
      <div className="grid gap-4">
        <Link
          href={clubPostsManagePath(clubSlug)}
          className="inline-flex w-fit items-center gap-2 type-label-info text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="type-h2">{t('title')}</h1>
          <div className="flex flex-wrap items-center gap-3">
            <p
              role="status"
              data-slot="save-state"
              data-state={saveState}
              className={cn(
                'type-label-info',
                saveState === 'conflict' || saveState === 'error' || saveState === 'invalid'
                  ? 'text-destructive'
                  : 'text-muted-foreground',
              )}
            >
              {t(`save.${saveState}`)}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saveState === 'conflict'}
              onClick={() => void openPreview()}
            >
              {t('preview')}
            </Button>
          </div>
        </div>
        {saveState === 'conflict' ? (
          <div
            role="alert"
            className="grid gap-3 rounded-control border border-destructive px-4 py-3"
          >
            <p className="type-body">{t('conflict')}</p>
            <div>
              <Button type="button" size="sm" onClick={() => window.location.reload()}>
                {t('reload')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <section aria-label={t('details')} className="grid gap-6">
        <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <div className="grid content-start gap-2">
            <Label htmlFor={`${id}-type`}>{t('type')}</Label>
            <select
              id={`${id}-type`}
              value={fields.type}
              className={cn(fieldClassName, 'h-10')}
              onChange={(event) =>
                update(
                  'type',
                  CLUB_POST_TYPES.find((type) => type === event.target.value) ?? 'news',
                )
              }
            >
              {CLUB_POST_TYPES.map((type) => (
                <option key={type} value={type}>
                  {tType(type)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor={`${id}-title`}>{t('postTitle')}</Label>
            <Input
              id={`${id}-title`}
              value={fields.title}
              maxLength={POST_TITLE_MAX}
              autoComplete="off"
              aria-invalid={fields.title.trim() === '' || undefined}
              aria-describedby={fields.title.trim() === '' ? `${id}-title-error` : undefined}
              onChange={(event) => update('title', event.target.value)}
            />
            {fields.title.trim() === '' ? (
              <p id={`${id}-title-error`} className="type-label-info text-destructive">
                {t('titleRequired')}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid gap-2">
          <Label htmlFor={`${id}-excerpt`}>{t('excerpt')}</Label>
          <Textarea
            id={`${id}-excerpt`}
            value={fields.excerpt}
            rows={2}
            maxLength={POST_EXCERPT_MAX}
            aria-describedby={`${id}-excerpt-hint`}
            onChange={(event) => update('excerpt', event.target.value)}
          />
          <p id={`${id}-excerpt-hint`} className="type-label-info text-muted-foreground">
            {t('excerptHint', { count: fields.excerpt.length, max: POST_EXCERPT_MAX })}
          </p>
        </div>

        <PostCover
          postId={initial.id}
          url={post.coverUrl}
          saver={saver}
          onUploaded={(url) => setPost((current) => ({ ...current, coverUrl: url }))}
        />

        {isEvent ? (
          <fieldset className="grid gap-4">
            <legend className="mb-4 w-full border-t border-cetvel pt-6 type-h4">
              {t('event.title')}
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-2">
                <Label htmlFor={`${id}-starts`}>{t('event.startsAt')}</Label>
                <Input
                  id={`${id}-starts`}
                  type="datetime-local"
                  value={fields.startsAt}
                  aria-describedby={`${id}-starts-hint`}
                  onChange={(event) => update('startsAt', event.target.value)}
                />
                <p id={`${id}-starts-hint`} className="type-label-info text-muted-foreground">
                  {t('event.startsAtHint')}
                </p>
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor={`${id}-ends`}>{t('event.endsAt')}</Label>
                <Input
                  id={`${id}-ends`}
                  type="datetime-local"
                  value={fields.endsAt}
                  aria-invalid={eventInvalid || undefined}
                  aria-describedby={eventInvalid ? `${id}-ends-error` : undefined}
                  onChange={(event) => update('endsAt', event.target.value)}
                />
                {eventInvalid ? (
                  <p id={`${id}-ends-error`} className="type-label-info text-destructive">
                    {t('event.endsBeforeStart')}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-location`}>{t('event.location')}</Label>
              <Input
                id={`${id}-location`}
                value={fields.location}
                maxLength={POST_EVENT_LOCATION_MAX}
                onChange={(event) => update('location', event.target.value)}
              />
            </div>
          </fieldset>
        ) : null}

        <fieldset className="grid gap-2">
          <legend className="mb-2 type-label">{t('visibility.title')}</legend>
          <div className="grid rounded-control border border-input sm:grid-cols-2">
            {(['public', 'members'] as const).map((value, index) => (
              <label
                key={value}
                htmlFor={`${id}-visibility-${value}`}
                className={cn(
                  'flex cursor-pointer items-start gap-3 px-4 py-3 has-[:focus-visible]:focus-ring',
                  index > 0 && 'border-input max-sm:border-t sm:border-l',
                )}
              >
                <input
                  id={`${id}-visibility-${value}`}
                  type="radio"
                  name={`${id}-visibility`}
                  value={value}
                  checked={fields.visibility === value}
                  aria-describedby={`${id}-visibility-${value}-hint`}
                  className="mt-1 size-4 accent-payne"
                  onChange={() => update('visibility', value)}
                />
                <span className="grid gap-0.5">
                  <span className="type-label">{t(`visibility.${value}`)}</span>
                  <span
                    id={`${id}-visibility-${value}-hint`}
                    className="type-label-info text-muted-foreground"
                  >
                    {t(`visibility.${value}Hint`)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section aria-label={t('content')} className="grid border-t border-cetvel">
        {editor ? <EditorToolbar editor={editor} postId={initial.id} /> : null}
        <EditorContent editor={editor} data-slot="post-editor" />
      </section>

      <PostPublishing post={post} clubSlug={clubSlug} saver={saver} />
    </div>
  );
}
