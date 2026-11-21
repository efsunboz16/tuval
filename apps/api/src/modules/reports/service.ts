import type { CreateReportInput, ReportReceipt } from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import { viewableArtwork } from '../artworks/service';
import { visibleClub } from '../clubs/service';
import { viewablePost } from '../posts/service';
import { viewableProfile } from '../profiles/service';
import { insertReport } from './repository';

/**
 * Reporting (ROADMAP 6.9): a signed-in, active account flags something it can see. What
 * it cannot see is "not found", as everywhere; its own things cannot be reported.
 */

/** The target's id and whose it is. */
async function targetOf(
  db: Db,
  actor: Actor,
  input: CreateReportInput,
): Promise<{ id: string; own: boolean }> {
  switch (input.targetType) {
    case 'artwork': {
      const { artwork } = await viewableArtwork(db, actor, input.ref);
      return { id: artwork.id, own: artwork.ownerId === actor.userId };
    }
    case 'post': {
      const { post } = await viewablePost(db, actor, input.ref);
      return { id: post.id, own: post.authorId === actor.userId };
    }
    case 'user': {
      const { profile } = await viewableProfile(db, actor, input.ref);
      return { id: profile.userId, own: profile.userId === actor.userId };
    }
    case 'club': {
      const { club, resource } = await visibleClub(db, actor, input.ref);
      return { id: club.id, own: resource.viewerRole === 'owner' };
    }
  }
}

/** POST /reports */
export async function createReport(
  db: Db,
  actor: Actor,
  input: CreateReportInput,
): Promise<ReportReceipt> {
  assertCan(actor, 'report.create', { type: 'platform' });
  const target = await targetOf(db, actor, input);
  if (target.own) throw new AppError('REPORT_OWN_TARGET', 'One’s own content cannot be reported');
  const report = await insertReport(db, {
    reporterId: actor.userId,
    targetType: input.targetType,
    targetId: target.id,
    reason: input.reason,
    note: input.note ?? null,
  });
  return { id: report.id, status: report.status };
}
