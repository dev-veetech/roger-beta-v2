/**
 * A small look at the actual, cleared website pictures before the creative brief is written. Photo labels describe
 * subjects, but cannot tell the designer whether a picture is a cutout illustration, a close crop, or a usable scene.
 * This only supplies composition cues; the facts, subjects and rights still come from the research brief.
 */
import sharp from 'sharp';
import { claudeVisionJson } from '../content/claude.js';
import { sizedImage } from '../splash/images.js';
import type { V2Brief } from './types.js';

export interface VisualLook { ids: string[]; observation: string; by: 'Claude vision' }
export const visualLookDeps = {
  vision: claudeVisionJson,
  image: async (url: string) => (await sizedImage(url, 480, 'jpeg')).body,
  enabled: () => !process.env.NODE_TEST_CONTEXT && process.env.ROGER_V2_VISUAL_LOOK !== '0',
};

/** Website photos only: Google listing bytes must not be kept in a visual brief. Failed pictures are simply omitted. */
export async function visualLook(b: V2Brief, excluded: ReadonlySet<string> = new Set()): Promise<VisualLook | undefined> {
  if (!visualLookDeps.enabled()) return undefined;
  const candidates = b.photos.filter((p) => p.source === 'website' && p.shown && p.cleared && p.url && !excluded.has(p.id))
    .sort((a, z) => (z.width ?? 0) * (z.height ?? 0) - (a.width ?? 0) * (a.height ?? 0)).slice(0, 4);
  const loaded: { id: string; label: string; image: Buffer }[] = [];
  for (const p of candidates) {
    try {
      const raw = await visualLookDeps.image(p.url!);
      const image = await sharp(raw).rotate().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
      loaded.push({ id: p.id, label: p.label ?? 'subject not confirmed', image });
    } catch { /* the website may no longer serve it: never invent a visual description */ }
  }
  if (!loaded.length) return undefined;
  const result = await visualLookDeps.vision<{ observation: string }>({
    system: 'You are a web art director looking at a real business’s cleared website pictures. Describe visual form and layout opportunities, not facts about the business.',
    prompt: `The images in order are ${loaded.map((p, i) => `image ${i}: ${p.id} (saved subject label: ${p.label})`).join('; ')}. The subject labels and the research brief are the authority. In at most 450 characters, describe what you can actually SEE that matters for composition: photographic scene versus cutout or drawing, crop, dominant shapes and colours, useful negative space, and whether one picture or a group deserves hero scale. Mention the image ids you refer to. Do not infer a location, service, ingredient, result or right to use the picture. If none can carry a hero, say so.`,
    images: loaded.map((p) => p.image), toolName: 'visual_look', toolDescription: 'Visual composition cues from the business website pictures',
    schema: { type: 'object', additionalProperties: false, required: ['observation'], properties: { observation: { type: 'string', maxLength: 450 } } },
    maxTokens: 350, timeoutMs: 60_000,
  }).catch(() => null);
  if (!result?.data.observation?.trim()) return undefined;
  return { ids: loaded.map((p) => p.id), observation: result.data.observation.trim().slice(0, 450), by: 'Claude vision' };
}
