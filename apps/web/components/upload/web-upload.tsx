'use client';

import {
  EMPTY_DRAFT,
  type DigitizeCorners,
  type DigitizeIssueCode,
  type DraftValues,
  type OwnArtwork,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { DigitizeStep } from '@/components/upload/digitize-step';
import { DoneStep } from '@/components/upload/done-step';
import { LabelStep } from '@/components/upload/label-step';
import { PhotoStep } from '@/components/upload/photo-step';
import type { LabelDraft } from '@/lib/artwork-upload';
import { releaseFrame, type PreparedImage } from '@/lib/event-photo';

/**
 * "Eser ekle" in the browser (ROADMAP 12.1), the app's flow (8.4, 9.4) for those without
 * it: a photo (chosen, dropped, or taken with the phone's camera) → the wall label → the
 * server digitizes it → the artist turns and accepts the result → the work is processed
 * into the portfolio (12.3: the review compares before and after, moves the corners, and
 * offers a retake with the server's reasons, keeping the label). The label comes before
 * digitizing, as in the app: the size and surface help the server get the shape right.
 */

type Step =
  /** `retake`: what the server noticed on the last photo, when it is being taken again. */
  | { kind: 'photo'; retake?: DigitizeIssueCode[] }
  | { kind: 'label'; frame: PreparedImage; suggested: Suggested }
  | { kind: 'digitize'; frame: PreparedImage; suggested: Suggested; label: LabelDraft }
  | { kind: 'done'; artwork: OwnArtwork };

/** The live camera's corners at the shot (ROADMAP 12.2), in the frame's pixels. */
type Suggested = DigitizeCorners | null;

const STEPS = ['photo', 'label', 'digitize'] as const;

export function WebUpload({ username }: { username: string }) {
  const t = useTranslations('webUpload');
  const [step, setStep] = useState<Step>({ kind: 'photo' });
  // Kept across steps: back from the review, the label is as it was typed.
  const [values, setValues] = useState<DraftValues>(EMPTY_DRAFT);
  const heading = useRef<HTMLHeadingElement>(null);
  const frame = step.kind === 'label' || step.kind === 'digitize' ? step.frame : null;

  useEffect(() => () => releaseFrame(frame), [frame]);

  // Each step's title takes the focus, so a screen reader hears where the flow went.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step.kind]);

  const restart = () => {
    setValues(EMPTY_DRAFT);
    setStep({ kind: 'photo' });
  };

  const current = step.kind === 'done' ? null : STEPS.indexOf(step.kind);

  return (
    <div data-slot="web-upload" className="grid min-w-0 gap-6">
      {current === null ? null : (
        <ol className="flex flex-wrap gap-x-5 gap-y-1 type-label-info" aria-label={t('stepsLabel')}>
          {STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === current ? 'step' : undefined}
              className={index === current ? 'text-foreground' : 'text-muted-foreground'}
            >
              <span className="tabular-nums">{index + 1}.</span> {t(`steps.${name}`)}
            </li>
          ))}
        </ol>
      )}

      <h2 ref={heading} tabIndex={-1} className="type-h3 outline-none">
        {t(`titles.${step.kind}`)}
      </h2>

      {step.kind === 'photo' ? (
        <PhotoStep
          retake={step.retake ?? null}
          onReady={(ready, suggested) => setStep({ kind: 'label', frame: ready, suggested })}
        />
      ) : step.kind === 'label' ? (
        <LabelStep
          frame={step.frame}
          values={values}
          onChange={setValues}
          onBack={restart}
          onReady={(label) =>
            setStep({ kind: 'digitize', frame: step.frame, suggested: step.suggested, label })
          }
        />
      ) : step.kind === 'digitize' ? (
        <DigitizeStep
          frame={step.frame}
          suggested={step.suggested}
          label={step.label}
          onBack={() => setStep({ kind: 'label', frame: step.frame, suggested: step.suggested })}
          onRestart={restart}
          onRetake={(issues) => setStep({ kind: 'photo', retake: issues })}
          onAdded={(artwork) => setStep({ kind: 'done', artwork })}
        />
      ) : (
        <DoneStep artwork={step.artwork} username={username} onAnother={restart} />
      )}
    </div>
  );
}
