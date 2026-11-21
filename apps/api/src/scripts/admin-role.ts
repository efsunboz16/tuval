import { PLATFORM_ROLES } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { user } from '../db/schema';
import { setPlatformRole } from '../modules/admin/repository';
import { createRuntime } from '../runtime';

/**
 * `pnpm --filter @tuval/api admin:role <email> <user|editor|admin>` (ROADMAP 6.9). Platform
 * roles change nowhere in the API (ARCHITECTURE.md §10): the first admin has to come from
 * somewhere, and this is it. The change goes to the audit log with no actor.
 */

const args = z
  .tuple([z.email(), z.enum(PLATFORM_ROLES)])
  .safeParse(process.argv.slice(2).filter((arg) => arg !== '--'));
if (!args.success) {
  console.error('usage: admin:role <email> <user|editor|admin>');
  process.exit(2);
}
const [email, role] = args.data;

const { logger, pool, db } = createRuntime();
try {
  const [found] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.toLowerCase()))
    .limit(1);
  if (!found) {
    logger.error('no account with that email');
    process.exitCode = 1;
  } else {
    await setPlatformRole(db, found.id, role, { via: 'cli' });
    logger.info({ userId: found.id, role }, 'platform role set');
  }
} catch (error) {
  logger.error({ err: error }, 'role change failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
