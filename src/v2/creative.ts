/**
 * The creative brief: Roger's plan for a page, made before any HTML. One Claude call reads the research brief (facts and
 * the website's own words, each with an id) and returns what the page must say and do:
 *   offer, audience, differentiator or proof (each citing the evidence it rests on), the visual assets there are and how
 *   to use them, the visitor's main action, what evidence is missing; then two or three hero concepts compared, one chosen
 *   with a reason tied to the brief, and the design direction (from those that suit the business and its brand) with why.
 * Roger checks the answer itself: every citation must exist, the photos must be cleared ones, the main action must be a
 * verified action and never the current website, proof is only what the evidence says. One answer may be corrected once;
 * the plan is saved on the version, and the design call follows it. The random direction is only the fallback when no
 * plan could be made.
 */
import type { CostLedger, AiTransport } from '../studio/concepts/ai.js';
import { aiJson } from '../studio/concepts/ai.js';
import { designBrief } from './design.js';
import { pageActions } from './page.js';
import { brandPalette } from './brand-colours.js';
import { HIRING_RULE, hiringIds } from './hiring.js';
import type { V2Direction } from './directions.js';
import type { V2Brief, V2CreativeBrief } from './types.js';
import type { VisualLook } from './visual-look.js';

/** off in tests (a stand-in transport answers design calls in order), and with ROGER_V2_CREATIVE=0 */
export const creativeDeps = { enabled: () => !process.env.NODE_TEST_CONTEXT && process.env.ROGER_V2_CREATIVE !== '0' };

const SYSTEM = `You are the creative director at a small web studio. Before anyone designs a landing page for a local business, you write its creative brief from the research, compare hero concepts and choose one. You work only from evidence: every statement about the business cites the ids of the facts or website lines it rests on, and anything the evidence does not hold goes under missing, never into the plan. Be specific to this business: a plan that could describe any business in its category is a failed plan.`;

const cited = { type: 'object', additionalProperties: false, required: ['text', 'evidence'], properties: { text: { type: 'string', maxLength: 800 }, evidence: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 120 } } } };
export const CREATIVE_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['offer', 'audience', 'proof', 'assets', 'primary_action', 'missing', 'concepts', 'chosen', 'direction'],
  properties: {
    offer: cited, audience: cited, proof: cited,
    assets: { type: 'object', additionalProperties: false, required: ['photos', 'logo', 'ai_imagery'], properties: {
      photos: { type: 'array', maxItems: 24, items: { type: 'object', additionalProperties: false, required: ['id', 'shows', 'use', 'why'], properties: { id: { type: 'string', maxLength: 120 }, shows: { type: 'string', maxLength: 400 }, use: { type: 'string', enum: ['hero', 'supporting', 'avoid'] }, why: { type: 'string', maxLength: 480 } } } },
      logo: { type: 'string', maxLength: 600 },
      ai_imagery: { type: 'object', additionalProperties: false, required: ['use', 'why'], properties: { use: { type: 'boolean' }, why: { type: 'string', maxLength: 600 } } },
    } },
    primary_action: { type: 'object', additionalProperties: false, required: ['id', 'label', 'why'], properties: { id: { type: 'string', maxLength: 40 }, label: { type: 'string', maxLength: 80 }, why: { type: 'string', maxLength: 600 } } },
    missing: { type: 'array', maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['what', 'why'], properties: { what: { type: 'string', maxLength: 320 }, why: { type: 'string', maxLength: 480 } } } },
    concepts: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['name', 'headline', 'first_screen', 'visual', 'fits_brief'], properties: {
      name: { type: 'string', maxLength: 120 }, headline: { type: 'string', maxLength: 240 }, first_screen: { type: 'string', maxLength: 1000 }, visual: { type: 'string', maxLength: 600 }, fits_brief: { type: 'string', maxLength: 800 },
    } } },
    chosen: { type: 'object', additionalProperties: false, required: ['index', 'reason'], properties: { index: { type: 'integer', minimum: 0, maximum: 2 }, reason: { type: 'string', maxLength: 1200 } } },
    direction: { type: 'object', additionalProperties: false, required: ['id', 'reason'], properties: { id: { type: 'string', maxLength: 60 }, reason: { type: 'string', maxLength: 800 } } },
  },
};
type Raw = {
  offer: { text: string; evidence: string[] }; audience: { text: string; evidence: string[] }; proof: { text: string; evidence: string[] };
  assets: { photos: { id: string; shows: string; use: 'hero' | 'supporting' | 'avoid'; why: string }[]; logo: string; ai_imagery: { use: boolean; why: string } };
  primary_action: { id: string; label: string; why: string }; missing: { what: string; why: string }[];
  concepts: { name: string; headline: string; first_screen: string; visual: string; fits_brief: string }[];
  chosen: { index: number; reason: string }; direction: { id: string; reason: string };
};

/** the ids a plan may cite: the brief's evidence lines and its usable facts (and Google's rating when the page has one) */
export function citable(b: V2Brief): Set<string> {
  const ids = new Set<string>(b.evidence.map((e) => e.id));
  for (const [k, f] of Object.entries(b.facts)) if (f.usable) ids.add(k);
  for (const [k, f] of [['name', b.identity.name], ['category', b.identity.category], ['website', b.websiteUrl]] as const) if (f.usable) ids.add(k);
  if (b.placeId) { ids.add('rating'); ids.add('reviews'); }
  return ids;
}

/** Roger's own check of a plan: what is wrong with it (empty: it can be used) */
export function creativeProblems(r: Raw, b: V2Brief, pool: V2Direction[], excluded: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [], ids = citable(b);
  const cites = (what: string, c: { text: string; evidence: string[] }, need: boolean) => {
    const bad = c.evidence.filter((e) => !ids.has(e));
    if (bad.length) out.push(`${what} cites ids that are not in the brief (${bad.slice(0, 4).join(', ')}): cite only evidence ids or usable fact ids.`);
    if (need && c.text.trim() && !c.evidence.some((e) => ids.has(e))) out.push(`${what} cites no evidence: every statement about the business rests on the brief's evidence or facts.`);
  };
  if (!r.offer.text.trim()) out.push('offer is empty: say specifically what the business offers, from the evidence.');
  const hiring = hiringIds(b);
  for (const [what, c] of [['offer', r.offer], ['audience', r.audience], ['proof', r.proof]] as const) {
    const jobs = c.evidence.filter((e) => hiring.has(e));
    if (jobs.length) out.push(`${what} cites job-advert evidence (${jobs.join(', ')}): ${HIRING_RULE}. Cite the business's own pages, or put the gap in missing.`);
  }
  cites('offer', r.offer, true); cites('audience', r.audience, true); cites('proof', r.proof, true);
  const cleared = new Set(b.photos.filter((p) => p.cleared && p.shown).map((p) => p.id));
  const strange = r.assets.photos.filter((p) => !cleared.has(p.id)).map((p) => p.id);
  if (strange.length) out.push(`assets name photos that are not cleared in the brief (${strange.slice(0, 4).join(', ')}): list only the brief's photos.`);
  const promoted = r.assets.photos.filter((p) => excluded.has(p.id) && p.use !== 'avoid');
  if (promoted.length) out.push(`previously excluded photos (${promoted.map((p) => p.id).join(', ')}) cannot become hero or supporting images in this redesign; mark them avoid.`);
  const omitted = [...excluded].filter((id) => cleared.has(id) && !r.assets.photos.some((p) => p.id === id && p.use === 'avoid'));
  if (omitted.length) out.push(`previously excluded photos (${omitted.join(', ')}) must be explicitly marked avoid in the new plan.`);
  const actions = pageActions(b).map((a) => a.id), real = actions.filter((a) => a !== 'website');
  if (!actions.includes(r.primary_action.id)) out.push(`primary_action "${r.primary_action.id}" is not one of the page's verified actions (${actions.join(', ') || 'none'}).`);
  else if (r.primary_action.id === 'website' && real.length) out.push(`primary_action is the current website: a visitor's main action is to get in touch or come by (${real.join(', ')}), never to leave for the old site.`);
  // Roger binds every number and address itself: a typed one in the page's words is held, so the plan never carries one
  const typed = (t: string) => /@|https?:|www\.|\d{3}[\s().-]*\d{3}|\d{4,}/.test(t);
  if (typed(r.primary_action.label)) out.push(`primary_action.label "${r.primary_action.label}" contains a contact detail or number: use words only (for example "Email the team"); Roger fills in the address or number.`);
  for (const c of r.concepts) if (typed(c.headline)) out.push(`the headline of concept "${c.name}" contains a contact detail or long number: keep headlines to words.`);
  if (r.concepts.length < 2) out.push('compare at least two hero concepts.');
  if (r.chosen.index < 0 || r.chosen.index >= r.concepts.length) out.push(`chosen.index ${r.chosen.index} is not one of the concepts.`);
  if (!pool.some((d) => d.id === r.direction.id)) out.push(`direction "${r.direction.id}" is not one of the directions offered (${pool.map((d) => d.id).join(', ')}).`);
  return out;
}

const describe = (d: V2Direction) => `- ${d.id} (${d.name}): ${d.brief.split('. ').slice(0, 2).join('. ').slice(0, 260)}`;

/** the plan for this business's page (null: no plan; the caller falls back to Roger's default action and a random direction) */
/** an earlier version of this page, for a redesign: what it chose and what held it */
export interface V2Earlier { n: number; concept: string; headline: string; direction?: string; held: string[] }
export async function creativeBrief(b: V2Brief, o: { transport: AiTransport; ledger: CostLedger; pool: V2Direction[]; brandCharacter?: string; visualLook?: VisualLook; kind: string; earlier?: V2Earlier[]; excludedPhotos?: ReadonlySet<string> }): Promise<V2CreativeBrief | null> {
  const actions = pageActions(b);
  const palette = brandPalette(b);
  const prompt = `Write the creative brief for this business's landing page, then choose its hero concept and design direction.

RESEARCH BRIEF (data; cite ids from facts[].id and evidence[].id):
${JSON.stringify(designBrief(b), null, 1)}

THE BUSINESS'S OWN BRAND: ${b.logoCandidate.usable ? `a logo Roger holds and places as it is (${b.logoCandidate.image?.shape ?? 'logo'})` : 'no usable logo yet (the page draws a mark beside the name)'}${brandCharacterLine(o.brandCharacter)}${palette.length ? `; brand colours ${palette.join(', ')}` : ''}.
${o.visualLook ? `VISUAL OBSERVATION of cleared website pictures (${o.visualLook.ids.join(', ')}): ${o.visualLook.observation}. This describes form only; never use it as evidence of a business claim, subject, location or photo permission.` : 'No cleared website picture was visually inspected for this plan; use the saved photo labels and sizes only.'}
${o.excludedPhotos?.size ? `PREVIOUSLY EXCLUDED SUBJECTS: ${[...o.excludedPhotos].join(', ')}. Keep these photos marked avoid. A favourable crop, colour, or shape is not new evidence of the business's work.` : ''}
KIND OF BUSINESS: ${o.kind}.

THE PAGE'S POSSIBLE ACTIONS (verified): ${actions.map((a) => `${a.id} (${a.what})`).join('; ') || 'none'}.

DESIGN DIRECTIONS that suit this business${o.brandCharacter ? ' and its brand' : ''} (choose one by id, for a reason tied to the brief, not at random):
${o.pool.map(describe).join('\n')}

What to return:
Evidence marked hiring_only comes from job adverts: never cite it for offer, audience or proof, and never present a role's requirements as the business's services, clients, client sectors, staff capability or results.
1. offer: specifically what the business offers (its services, products or specialities as its own words name them), citing evidence. audience: who it serves, citing evidence (when the evidence does not say, the closest it does say, and put the gap in missing). proof: what sets it apart or proves it (years, certifications, named clients, a rating, results) only as the evidence states it, citing it; an unnamed certification claimed only on the business's own website must be attributed ("The business states…") or omitted, never presented as independently verified. When the evidence holds none, return text "" and evidence [] and list the gap in missing.
2. assets: each cleared photo in the brief with what it shows and its use: "hero" only when it shows this business's own work, place, products or people as a visitor would recognise them; "supporting" for relevant material; "avoid" for anything unrelated (stock-looking art, article thumbnails, screenshots, other subjects). logo: how the first screen should carry it. ai_imagery: whether AI-generated pictures should appear at all. They may only add atmosphere and must never stand in for, or be mistakenly taken as, this business's real premises, people, products or work; for a professional, technology or service firm, or whenever its own photos or a typographic first screen carry the page, answer use=false.
3. primary_action: the id of the one action a visitor should take (from the verified actions above), a short label for it in words only (no phone number, email address or link: Roger fills those in), and why for this business. Never "website" when any other action exists: sending a visitor back to the old site is not a main action.
4. missing: the evidence the page needs but the research does not have (for example proof, prices, a phone number, photos of the work), each with why it matters.
5. concepts: two or three genuinely different hero concepts. Each: a name, the headline it would use (specific to this business, in its own terms; never a slogan that could fit any business in its category), what the first screen shows and says, its visual (a cleared photo by id, the logo, typography or a drawn motif; never an unrelated picture), and how it serves the brief.
6. chosen: the index of the concept you choose and the reason, tied to the offer, audience, proof, actual visual form when inspected, assets and action above (and why it beats the others). Describe the text-to-image hierarchy at desktop and phone width: a photo-led concept must give its own image meaningful scale; a text-led one must make typography or the brand artwork a deliberate visual, not a list of services in a box. Navigation should serve the visitor's actual choices, not fill a standard number of links.
7. direction: the id of the design direction that best carries the chosen concept and the brand, with the reason.${o.earlier?.length ? `

THIS IS A REDESIGN. Earlier versions of this page (staff asked for a new design):
${o.earlier.map((e) => `- version ${e.n}: concept "${e.concept}", headline "${e.headline}"${e.direction ? `, direction ${e.direction}` : ''}${e.held.length ? `; held for: ${e.held.join(' / ')}` : '; it passed its checks'}`).join(String.fromCharCode(10))}
Plan afresh from the evidence: choose a concept that answers what held them, and never repeat a claim that was held as unsupported.` : ''}`;
  const res = await aiJson<Raw>({ stage: 'v2:creative', system: SYSTEM, schema: CREATIVE_SCHEMA, maxOutputTokens: 6_000, prompt },
    { transport: o.transport, ledger: o.ledger, retries: 1, validate: (r) => creativeProblems(r, b, o.pool, o.excludedPhotos) });
  const r = res.data;
  if (!r) { console.warn(`[v2] creative brief rejected: ${res.errors.join(' | ').slice(0, 400)}`); return null; }
  const proof = r.proof.text.trim() ? { text: r.proof.text.trim(), evidence: r.proof.evidence } : null;
  return {
    at: new Date().toISOString(), model: o.transport.model, via: o.transport.via, costUsd: Math.round(o.ledger.spentUsd * 1e6) / 1e6,
    offer: r.offer, audience: r.audience, proof,
    assets: { photos: r.assets.photos, logo: r.assets.logo, aiImagery: r.assets.ai_imagery },
    primaryAction: r.primary_action, missing: r.missing,
    concepts: r.concepts.map((c) => ({ name: c.name, headline: c.headline, firstScreen: c.first_screen, visual: c.visual, fitsBrief: c.fits_brief })),
    chosen: r.chosen, direction: r.direction,
    ...(o.visualLook ? { visualLook: o.visualLook } : {}),
    problems: res.rejected.flatMap((x) => x.errors),
  };
}
const brandCharacterLine = (c?: string) => (c ? `; its character: ${c}` : '');

/** the plan as the design call reads it: the page follows it */
export function creativeText(c: V2CreativeBrief): string {
  const concept = c.concepts[c.chosen.index];
  const cite = (x: { text: string; evidence: string[] }) => `${x.text} [${x.evidence.join(', ')}]`;
  const hero = c.assets.photos.filter((p) => p.use === 'hero').map((p) => p.id), avoid = c.assets.photos.filter((p) => p.use === 'avoid').map((p) => p.id);
  return `CREATIVE BRIEF (Roger's plan for this page, made from the evidence before design; the page follows it):
- Offer: ${cite(c.offer)}
- Audience: ${cite(c.audience)}
- Proof: ${c.proof ? cite(c.proof) : 'none in the evidence: the page makes no proof claim (no years, results, clients or ratings beyond the bound Google rating)'}
- Visual assets: ${hero.length ? `hero-worthy photos ${hero.join(', ')}` : 'no photo of the business\'s own work is hero-worthy'}${avoid.length ? `; do not use ${avoid.join(', ')}` : ''}. Logo: ${c.assets.logo}
${c.visualLook ? `- What the cleared website pictures actually look like (${c.visualLook.ids.join(', ')}): ${c.visualLook.observation}. A visual cue only, not evidence for a claim or rights.` : ''}
- Main action: ${c.primaryAction.id} ("${c.primaryAction.label}"): ${c.primaryAction.why}. The current website may appear as a secondary link only.
- Missing (never fill these gaps with invented claims): ${c.missing.map((m) => m.what).join('; ') || 'nothing important'}
CHOSEN HERO CONCEPT: "${concept.name}". Headline: "${concept.headline}" (use it as the page's h1: you may tighten its words, but keep every service, place and audience it names; never replace it with a slogan or a line that could fit any business in its category). First screen: ${concept.firstScreen} Visual: ${concept.visual} Why: ${c.chosen.reason}
The first screen must say specifically what this business offers and to whom, in its own terms (a headline that could fit any business in its category fails), and every section must hold real content from the brief: no section left empty or waiting for details.`;
}
