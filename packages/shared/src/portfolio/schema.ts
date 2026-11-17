import { z } from 'zod';

/**
 * Portfolio block data. The shape is deliberately the same as Puck's `Data`
 * (`{ root, content }`), so the future drag-and-drop editor needs no migration.
 * Blocks reference data (profile, artworks); they never copy it.
 */

export const PORTFOLIO_SCHEMA_VERSION = 1;

/** Wall colours a portfolio owner can pick (DESIGN.md §2.3). Colour values live in @tuval/tokens. */
export const WALLS = [
  'gesso',
  'adacayi',
  'okr',
  'kursun',
  'viridyan',
  'prusya',
  'venedik',
] as const;
export const HANGINGS = ['salon', 'line', 'grid'] as const;
/** Wall label styles (DESIGN.md §4): full label, inventory card, title + artist only, none. */
export const LABEL_STYLES = ['kunye', 'fis', 'minimal', 'none'] as const;

export const wallSchema = z.enum(WALLS);
export const hangingSchema = z.enum(HANGINGS);
export const labelStyleSchema = z.enum(LABEL_STYLES);

export type Wall = z.infer<typeof wallSchema>;
export type Hanging = z.infer<typeof hangingSchema>;
export type LabelStyle = z.infer<typeof labelStyleSchema>;

/** Every block has a stable id and can be hidden without being removed. */
const baseProps = {
  id: z.string().min(1).max(64),
  hidden: z.boolean().optional(),
};

function block<Type extends string, Shape extends z.ZodRawShape>(type: Type, props: Shape) {
  return z.object({
    type: z.literal(type),
    props: z.object({ ...baseProps, ...props }),
  });
}

export const heroBlockSchema = block('Hero', {
  layout: z.enum(['portrait-left', 'portrait-right', 'centered']),
});
export const aboutBlockSchema = block('About', {});
export const galleryBlockSchema = block('Gallery', {
  source: z.enum(['all']),
  /** `inherit` follows the portfolio-wide hanging in `root.props`. */
  hanging: z.enum(['inherit', ...HANGINGS]),
});
export const featuredBlockSchema = block('Featured', {
  artworkId: z.uuid(),
});
export const textBlockSchema = block('Text', {
  body: z.string().max(2000),
});
export const contactBlockSchema = block('Contact', {
  showLinks: z.boolean(),
});
export const clubsBlockSchema = block('Clubs', {});

export const portfolioBlockSchema = z.discriminatedUnion('type', [
  heroBlockSchema,
  aboutBlockSchema,
  galleryBlockSchema,
  featuredBlockSchema,
  textBlockSchema,
  contactBlockSchema,
  clubsBlockSchema,
]);

export type PortfolioBlock = z.infer<typeof portfolioBlockSchema>;
export type PortfolioBlockType = PortfolioBlock['type'];

export const PORTFOLIO_MAX_BLOCKS = 30;

export const portfolioDataSchema = z.object({
  root: z.object({
    props: z.object({
      wall: wallSchema,
      hanging: hangingSchema,
      label: labelStyleSchema,
    }),
  }),
  content: z
    .array(portfolioBlockSchema)
    .max(PORTFOLIO_MAX_BLOCKS)
    .refine((blocks) => new Set(blocks.map((item) => item.props.id)).size === blocks.length, {
      message: 'Block ids must be unique',
    }),
});

export type PortfolioData = z.infer<typeof portfolioDataSchema>;
