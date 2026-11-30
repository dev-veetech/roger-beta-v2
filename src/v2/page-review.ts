/**
 * A reviewer's look at the rendered page: the whole page at 1440px and at 390px, as screenshots, judged against the
 * creative brief. Technical checks pass pages that say nothing; this holds them. A page is held when:
 *   - its headline is generic (it could fit any business in the category),
 *   - its hero shows a picture unrelated to this business,
 *   - a section is empty (a heading with nothing under it), or its contact section has no way to get in touch,
 *   - its main action sends visitors to the old website.
 * Other findings (a weak section, an unclear label) are notes for staff. One Claude vision call per check; off in tests.
 */
import sharp from 'sharp';
import { claudeVisionJson } from '../content/claude.js';
import { load } from 'cheerio';
import type { V2Brief, V2CreativeBrief, V2PageReview } from './types.js';
import { isHiringEvidence } from './hiring.js';

export const reviewDeps = { vision: claudeVisionJson, enabled: () => !process.env.NODE_TEST_CONTEXT && process.env.ROGER_V2_REVIEW !== '0' };

/** a full-page screenshot small enough to send (long edge under 7800px, at most 900px wide), as JPEG */
export async function reviewShot(png: Buffer): Promise<Buffer> {
  const m = await sharp(png).metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  const scale = Math.min(1, 900 / w, 7800 / h);
  return sharp(png).resize({ width: Math.max(1, Math.round(w * scale)) }).jpeg({ quality: 72 }).toBuffer();
}

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'hero', 'sections', 'contact', 'action', 'composition'],
  properties: {
    headline: { type: 'object', additionalProperties: false, required: ['text', 'specific', 'why'], properties: { text: { type: 'string', maxLength: 200 }, specific: { type: 'boolean' }, why: { type: 'string', maxLength: 300 } } },
    hero: { type: 'object', additionalProperties: false, required: ['image', 'relevant', 'why'], properties: { image: { type: 'boolean' }, relevant: { type: 'boolean' }, why: { type: 'string', maxLength: 300 } } },
    sections: { type: 'array', maxItems: 14, items: { type: 'object', additionalProperties: false, required: ['heading', 'empty', 'useful', 'why'], properties: { heading: { type: 'string', maxLength: 100 }, empty: { type: 'boolean' }, useful: { type: 'boolean' }, why: { type: 'string', maxLength: 240 } } } },
    contact: { type: 'object', additionalProperties: false, required: ['present', 'has_details', 'why'], properties: { present: { type: 'boolean' }, has_details: { type: 'boolean' }, why: { type: 'string', maxLength: 240 } } },
    action: { type: 'object', additionalProperties: false, required: ['label', 'clear', 'old_website', 'why'], properties: { label: { type: 'string', maxLength: 80 }, clear: { type: 'boolean' }, old_website: { type: 'boolean' }, why: { type: 'string', maxLength: 240 } } },
    composition: { type: 'object', additionalProperties: false, required: ['severe', 'why', 'fix'], properties: { severe: { type: 'boolean' }, why: { type: 'string', maxLength: 400 }, fix: { type: 'string', maxLength: 300 } } },
  },
};
type Raw = { headline: { text: string; specific: boolean; why: string }; hero: { image: boolean; relevant: boolean; why: string }; sections: { heading: string; empty: boolean; useful: boolean; why: string }[]; contact: { present: boolean; has_details: boolean; why: string }; action: { label: string; clear: boolean; old_website: boolean; why: string }; composition?: { severe: boolean; why: string; fix: string } };

/** the hero's headline and the line directly attached to it (the first element right after the h1 that holds text, before
 *  any action): a positioning headline is read together with the subline that names the offer */
export function heroLines(html: string): { headline: string; subline: string } | undefined {
  const $ = load(html);
  const h1 = $('h1').first();
  if (!h1.length) return undefined;
  const clean = (t: string) => t.replace(/\s+/g, ' ').trim();
  let subline = '';
  for (let el = h1.next(); el.length; el = el.next()) {
    if (el.is('a, button, ul, ol, form, nav, img, picture, figure') || el.find('a[data-primary], [data-action]').length) break;
    const t = clean(el.text());
    if (t) { subline = t; break; }
  }
  return { headline: clean(h1.text()).slice(0, 200), subline: subline.slice(0, 300) };
}

const norm = (t: string) => ` ${t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** what the business offers, as short names the evidence gives (the plan's cited offer lines that are names, not
 *  sentences, never job adverts) and the verified services or dishes */
export function offerTerms(b: Pick<V2Brief, 'evidence' | 'facts'>, creative?: Pick<V2CreativeBrief, 'offer'>): string[] {
  const out: string[] = [];
  const cited = new Set(creative?.offer.evidence ?? []);
  for (const e of b.evidence) if (cited.has(e.id) && !isHiringEvidence(e) && e.text.length <= 60) out.push(e.text);
  for (const k of ['services', 'dishes']) { const f = b.facts[k]; if (f?.usable && Array.isArray(f.value)) out.push(...(f.value as string[])); }
  return [...new Set(out.map((t) => t.trim()).filter((t) => norm(t).trim().length >= 4))];
}
/** the offer names a headline and its attached subline carry between them */
export const namedOffer = (hero: { headline: string; subline: string }, terms: string[]) => {
  const text = norm(`${hero.headline} ${hero.subline}`);
  return terms.filter((t) => text.includes(norm(t)));
};

/** what holds a page, from a review (the rules are Roger's, applied to what the reviewer saw). A headline the reviewer
 *  finds generic is not held when, with its directly attached subline, the hero names the offer as the evidence gives it */
export function reviewVerdict(r: Raw, o: { hero?: { headline: string; subline: string }; offer?: string[] } = {}): { blocking: string[]; notes: string[] } {
  const blocking: string[] = [], notes: string[] = [];
  const named = !r.headline.specific && o.hero && o.offer?.length ? namedOffer(o.hero, o.offer) : [];
  if (!r.headline.specific && named.length) notes.push(`review: the headline alone reads as positioning (${r.headline.why}), but with its attached subline ("${o.hero!.subline.slice(0, 120)}") the hero names the offer (${named.slice(0, 5).join(', ')})`);
  else if (!r.headline.specific) blocking.push(`Review: the headline "${r.headline.text.slice(0, 100)}" is generic (${r.headline.why}). Say specifically what this business offers and to whom, from the creative brief.`);
  if (r.hero.image && !r.hero.relevant) blocking.push(`Review: the hero shows a picture unrelated to this business (${r.hero.why}). Use a photo of its own work from the brief, or a typographic first screen.`);
  for (const s of r.sections) {
    if (s.empty) blocking.push(`Review: the section "${s.heading.slice(0, 60)}" is empty (${s.why}). Fill it from the brief or remove it.`);
    else if (!s.useful) notes.push(`review: the section "${s.heading.slice(0, 60)}" adds little (${s.why})`);
  }
  if (r.contact.present && !r.contact.has_details) blocking.push(`Review: the contact section has no way to get in touch (${r.contact.why}). Bind the verified phone, email, address or booking link, or remove the section.`);
  if (r.action.old_website) blocking.push(`Review: the main action "${r.action.label}" sends visitors to the old website (${r.action.why}). Make the main action the brief's (call, email, book, order or directions).`);
  else if (!r.action.clear) notes.push(`review: the main action "${r.action.label}" is unclear (${r.action.why})`);
  if (r.composition?.severe) blocking.push(`Review: the first-screen composition fails (${r.composition.why}). ${r.composition.fix}`);
  return { blocking, notes };
}

export async function reviewPage(shots: { width: number; jpeg: Buffer }[], b: V2Brief, creative?: V2CreativeBrief, hero?: { headline: string; subline: string }): Promise<V2PageReview | null> {
  if (!reviewDeps.enabled() || shots.length < 2) return null;
  const plan = creative ? `\nThe page's creative brief: offer "${creative.offer.text}"; audience "${creative.audience.text}"; proof ${creative.proof ? `"${creative.proof.text}"` : 'none in the evidence'}; main action ${creative.primaryAction.id} ("${creative.primaryAction.label}"); chosen hero concept "${creative.concepts[creative.chosen.index]?.name}": ${creative.concepts[creative.chosen.index]?.firstScreen}. Visual: ${creative.concepts[creative.chosen.index]?.visual}. ${creative.visualLook ? `The inspected website photos: ${creative.visualLook.observation}.` : ''}` : '';
  const r = await reviewDeps.vision<Raw>({
    system: 'You review landing pages for small businesses before their owners see them. Judge substance and serious composition failures against the actual creative brief, not your stylistic preference. A restrained text hero can be excellent.',
    prompt: `These screenshots show the draft landing page for ${String(b.identity.name.value ?? 'a local business')} (${String(b.identity.category.value ?? 'a local business')}). ${shots.length >= 4 ? 'Images 1–2 are the desktop and phone FIRST SCREENS; images 3–4 are their full pages.' : 'Images 1–2 are full pages at desktop and phone widths.'} The website it was researched from: ${String(b.websiteUrl.value ?? 'none')}.${plan}
Judge:
1. headline: the main headline's text. Judge it TOGETHER with the line directly attached under it${hero ? ` (Roger read them from the page: headline "${hero.headline}"; attached subline "${hero.subline || 'none'}")` : ''}: specific=false only when the two together could fit any business in this category (a slogan or a vague promise) rather than naming what this one offers. A headline that states a differentiator is specific when its subline names the offer.
2. hero: image=true when the first screen shows a photograph or picture (not just type, the logo or abstract shapes); relevant=false when that picture has nothing to do with this business's work, products, place or field.
3. sections: each section below the first screen by its heading; empty=true when it has a heading with no real content under it (blank tiles or cards, a placeholder, nothing but a button); useful=false when it holds content a visitor gains nothing from.
4. contact: whether there is a contact section, and whether it shows a real way to get in touch (a phone number, an email, an address, a booking or contact link).
5. action: the main call to action's label; clear=false when a visitor cannot tell what it does; old_website=true when it sends visitors to the business's existing website rather than to contact, book, order or visit.
6. composition: severe=true ONLY for an obvious mismatch between the chosen concept and the first screens: its planned lead picture is tiny or below the first screen on desktop, huge text overwhelms it, or the navigation crowds out the message on phone. A deliberate type-led hero or a picture placed below the action on phone is not a failure. No creative plan means severity requires an unmistakable problem. Give a measurable visual reason and one concrete fix; do not request a different aesthetic merely from taste.`,
    images: shots.map((s) => s.jpeg), toolName: 'page_review', toolDescription: 'What the screenshots show', schema: SCHEMA, timeoutMs: 180_000, maxTokens: 6000,
  }).catch((e) => { console.warn(`[v2] page review failed: ${(e as Error).message}`); return null; });
  if (!r) return null;
  const v = reviewVerdict(r.data, { hero, offer: offerTerms(b, creative) });
  return {
    at: new Date().toISOString(), by: 'Claude vision', ...(hero ? { heroLines: hero } : {}),
    headline: r.data.headline, hero: r.data.hero, sections: r.data.sections,
    contact: { present: r.data.contact.present, hasDetails: r.data.contact.has_details, why: r.data.contact.why },
    ...(r.data.composition ? { composition: r.data.composition } : {}),
    action: { label: r.data.action.label, clear: r.data.action.clear, oldWebsite: r.data.action.old_website, why: r.data.action.why },
    ...v,
  };
}
