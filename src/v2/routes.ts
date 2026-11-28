/**
 * V2 Phase 1 routes, mounted only when ROGER_V2=1.
 *  /api/v2/*   staff (the Studio password applies): the simulator's texts and conversation, runs, draft previews,
 *              staff approval of one exact version, and publication (refused: not part of Phase 1)
 *  /v2/p/:token  the customer's private preview link (open only with the token; noindex, no-store, no referrer)
 * Four states of a version stay distinct: draft (staff only) → customer-review (at the link; every later version that
 * passes its checks is delivered too) → staff-approved (a person approved that exact version) → published (not here).
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import { bindConversation, inviteOfConversation, isStaff, type BetaInvite } from '../beta.js';
import { advanceV2Research } from './research.js';
import { handleV2Text } from './conversation.js';
import { buildVersion, customerVersion, flushStaffNotices, getRun, getV2Conversation, runForToken, updateRun } from './builds.js';
import { v2Blocking } from './design-check.js';
import { serveDesign, withRibbon } from './compile.js';
import { formatFor, ImageError, IMAGE_WIDTHS, sizedImage } from '../splash/images.js';
import { PREVIEW_TOKEN } from './config.js';
import { photoReviewId, type V2PhotoReview } from './brief.js';
import { studioDocs } from '../store.js';
import type { V2Run, V2Version } from './types.js';

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const staffOnly = (req: Request, res: Response, next: NextFunction) => (isStaff(req) ? next() : res.status(403).json({ error: 'Staff only.' }));
const PRIVATE = { 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };

/** what staff see of a run (no page HTML, no token) */
export const runSummary = (r: V2Run) => ({
  id: r.id, stage: r.stage, createdAt: r.createdAt, updatedAt: r.updatedAt, business: r.candidate?.name ?? null, confirmedAt: r.confirmedAt ?? null,
  asked: r.asked ?? null, ownerFacts: Object.keys(r.ownerFacts), hasPrivateLink: !!r.tokenHash, costs: r.costs,
  versions: r.versions.map((v) => ({ n: v.n, at: v.at, trigger: v.trigger, state: v.state, build: v.build, error: v.error ?? null, ms: v.ms ?? null, design: v.design ? { model: v.design.model, attempts: v.design.attempts, costUsd: v.design.costUsd, reusedFrom: v.design.reusedFrom ?? null, repairs: v.design.repairs } : null, blocking: v.check ? v2Blocking(v.check) : null, notes: v.check?.notes ?? [], approvedBy: v.approvedBy ?? null, approvedAt: v.approvedAt ?? null, preview: `/api/v2/runs/${r.id}/versions/${v.n}/preview` })),
});
const ribbon = (v: V2Version, who: 'staff' | 'customer') => who === 'staff'
  ? `Staff view · version ${v.n} · ${v.state}${v.check && v2Blocking(v.check).length ? ' · held by its checks' : ''}`
  : v.state === 'staff-approved' ? `Draft preview · version ${v.n} · approved by Roger, not yet published` : `Draft preview · version ${v.n} · for your review, not published`;

/** a cleared website photo of a run, sized by Roger (the page's only image source besides Google's compliant path) */
const RUN_ID = /^v2_[a-f0-9]{16}$/;

export const v2Routes = express.Router();
// an invited customer (a private invite link, checked by the server before this router) texts Roger and reads their own
// conversation; every other V2 route is staff only
const invited = (res: Response) => res.locals.invite as BetaInvite | undefined;
v2Routes.use((req, res, next) => {
  const customerPath = (req.method === 'POST' && req.path === '/inbound') || (req.method === 'GET' && /^\/conversations\/[^/]+$/.test(req.path));
  if (customerPath && invited(res)) return next();
  return staffOnly(req, res, next);
});
v2Routes.post('/inbound', wrap(async (req, res) => {
  const from = String(req.body?.from || '').slice(0, 80), text = String(req.body?.text || '').trim();
  if (!/^[A-Za-z0-9_.-]{3,80}$/.test(from) || !text) return res.status(400).json({ error: 'Send from (a conversation id) and text.' });
  // an invite's conversation is bound to it (its limits apply); one bound to another invite is refused
  const inv = invited(res);
  if (inv && !(await bindConversation(inv, from))) return res.status(403).json({ error: 'This conversation belongs to another invite.' });
  const inviteId = inv?.id ?? (await inviteOfConversation(from))?.id;
  res.json(await handleV2Text(from, text, { inviteId }));
}));
v2Routes.get('/conversations/:from', wrap(async (req, res) => {
  // a staff notice that is due goes out, and a finished research starts the design, before the conversation is read
  // (the simulator polls this)
  const before = await getV2Conversation(String(req.params.from));
  if (before?.runId) { await advanceV2Research({ runId: before.runId }).catch((e) => console.warn('[v2] research advance failed', e)); await flushStaffNotices({ runId: before.runId }); }
  const c = await getV2Conversation(String(req.params.from));
  if (!c) return res.status(404).json({ error: 'No such conversation.' });
  res.set('cache-control', 'no-store').json(c);
}));
v2Routes.get('/runs/:id', wrap(async (req, res) => {
  const r = await getRun(String(req.params.id));
  return r ? res.json(runSummary(r)) : res.status(404).json({ error: 'No such run.' });
}));
v2Routes.get('/runs/:id/versions/:n/preview', wrap(async (req, res) => {
  const r = await getRun(String(req.params.id));
  const v = r?.versions.find((x) => x.n === Number(req.params.n));
  if (!r || !v?.html) return res.status(404).type('text/plain').send('No such version.');
  res.set(PRIVATE).type('html').send(withRibbon(await serveDesign(v.html, v.brief!, { page: `V2 staff preview ${r.id}` }), ribbon(v, 'staff')));
}));
v2Routes.get('/runs/:id/versions/:n/brief', wrap(async (req, res) => {
  const v = (await getRun(String(req.params.id)))?.versions.find((x) => x.n === Number(req.params.n));
  return v?.brief ? res.json(v.brief) : res.status(404).json({ error: 'No brief for that version.' });
}));
/** staff approval: one exact version, only one the customer can see and nothing blocks; later versions stay unapproved */
v2Routes.post('/runs/:id/versions/:n/approve', wrap(async (req, res) => {
  const reviewer = String(req.body?.reviewer || '').trim().slice(0, 80);
  if (!reviewer) return res.status(400).json({ error: 'Say who approves it (reviewer).' });
  let error = '';
  const r = await updateRun(String(req.params.id), (run) => {
    const v = run.versions.find((x) => x.n === Number(req.params.n));
    if (!v) { error = 'No such version.'; return; }
    if (v.state !== 'customer-review') { error = `Version ${v.n} is ${v.state}: only a version at the customer link can be approved.`; return; }
    if (v2Blocking(v.check).length) { error = 'This version is held by its checks.'; return; }
    v.state = 'staff-approved'; v.approvedBy = reviewer; v.approvedAt = new Date().toISOString();
  }).catch((e) => { error = (e as Error).message; return undefined; });
  if (error || !r) return res.status(409).json({ error: error || 'No such run.' });
  res.json(runSummary(r));
}));
/** staff: the checks again on a version as designed (after a Roger fix), no AI call; a held version that now passes reaches the customer */
v2Routes.post('/runs/:id/versions/:n/recheck', wrap(async (req, res) => {
  const r = await getRun(String(req.params.id));
  const v = r?.versions.find((x) => x.n === Number(req.params.n));
  if (!r || !v?.code) return res.status(404).json({ error: 'No such version with a saved design.' });
  if (v.state !== 'draft') return res.status(409).json({ error: `Version ${v.n} is ${v.state}: only a held draft is checked again.` });
  await buildVersion(r.id, v.n, { recheck: true });
  res.json(runSummary((await getRun(r.id))!));
}));
/** staff: done with a series of changes: tell the customer now (one text, for the newest passing version) */
v2Routes.post('/runs/:id/notify', wrap(async (req, res) => {
  const r = await getRun(String(req.params.id));
  if (!r) return res.status(404).json({ error: 'No such run.' });
  if (!r.staffNotice) return res.status(409).json({ error: 'No staff change is waiting to be told.' });
  const sent = await flushStaffNotices({ runId: r.id, force: true });
  res.json({ sent: sent.length === 1 });
}));
/** staff: the one genuine design repair a held version never got (refused when a repair already completed) */
v2Routes.post('/runs/:id/versions/:n/repair', wrap(async (req, res) => {
  const r = await getRun(String(req.params.id));
  const v = r?.versions.find((x) => x.n === Number(req.params.n));
  if (!r || !v?.code) return res.status(404).json({ error: 'No such version with a saved design.' });
  if (v.state !== 'draft') return res.status(409).json({ error: `Version ${v.n} is ${v.state}: only a held draft is repaired.` });
  if (v.design?.calls.some((c) => c.stage === 'v2:design-repair' && c.outputTokens > 0)) return res.status(409).json({ error: `version ${v.n} already had its one design repair` });
  try { await buildVersion(r.id, v.n, { repair: true }); } catch (e) { return res.status(409).json({ error: (e as Error).message }); }
  res.json(runSummary((await getRun(r.id))!));
}));
/** staff: what a look at a photo itself found (a person the saved label missed withholds it from the next versions) */
v2Routes.post('/photo-reviews', wrap(async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = typeof b.runId === 'string' ? await getRun(b.runId) : undefined;
  const photoId = String(b.photoId ?? ''), finding = String(b.finding ?? ''), note = String(b.note ?? '').trim().slice(0, 400), reviewer = String(b.reviewer ?? '').trim().slice(0, 80);
  if (!r?.candidate || !/^[A-Za-z0-9_.-]{1,80}$/.test(photoId) || !['person', 'other', 'ok'].includes(finding) || !note || !reviewer) return res.status(400).json({ error: 'Send runId, photoId, finding (person, other or ok), note and reviewer.' });
  const review: V2PhotoReview = { businessKey: r.candidate.businessKey, photoId, finding: finding as V2PhotoReview['finding'], note, reviewer, at: new Date().toISOString() };
  await studioDocs.put('v2-photo-reviews', photoReviewId(review.businessKey, photoId), review);
  res.status(201).json({ photoId, finding, note, reviewer, at: review.at, effect: finding === 'ok' ? 'the photo is marked as inspected' : 'the photo is withheld from new versions of this business' });
}));
/** publication is a separate step after staff approval, and not part of Phase 1 */
v2Routes.post('/runs/:id/versions/:n/publish', wrap(async (req, res) => {
  const v = (await getRun(String(req.params.id)))?.versions.find((x) => x.n === Number(req.params.n));
  if (!v) return res.status(404).json({ error: 'No such version.' });
  if (v.state !== 'staff-approved') return res.status(409).json({ error: `Version ${v.n} is ${v.state}: publication needs a staff-approved version.` });
  res.status(409).json({ error: 'Publication is not part of V2 Phase 1: nothing was published.' });
}));

/** the customer's private link: the newest version shared with them (or an earlier shared one, ?v=n) */
export const v2PublicRoutes = express.Router();
v2PublicRoutes.get('/p/:token', wrap(async (req, res) => {
  const token = String(req.params.token);
  const r = PREVIEW_TOKEN.test(token) ? await runForToken(token) : undefined;
  const v = r ? customerVersion(r, req.query.v ? Number(req.query.v) : undefined) : undefined;
  if (!r || !v?.html) return res.status(404).set(PRIVATE).type('text/plain').send('This preview link is not available.');
  res.set(PRIVATE).type('html').send(withRibbon(await serveDesign(v.html, v.brief!, { page: 'V2 customer preview' }), ribbon(v, 'customer')));
}));

/** website photos for a run's pages: only a photo cleared (and shown) in one of the run's versions, sized and cached by Roger */
v2PublicRoutes.get('/img/:run/:photo/:w', wrap(async (req, res) => {
  const runId = String(req.params.run), photoId = String(req.params.photo), w = Number(req.params.w);
  const r = RUN_ID.test(runId) && (IMAGE_WIDTHS as readonly number[]).includes(w) ? await getRun(runId) : undefined;
  const p = r?.versions.map((v) => v.brief?.photos.find((x) => x.id === photoId)).find((x) => x?.cleared && x.shown && x.source === 'website' && x.url);
  if (!p?.url) return res.status(404).type('text/plain').send('Not available.');
  try {
    const img = await sizedImage(p.url, w, formatFor(String(req.headers.accept ?? '')));
    res.set({ 'cache-control': 'private, max-age=3600', 'x-robots-tag': 'noindex', vary: 'Accept' }).type(img.type).send(img.body);
  } catch (e) { res.status(e instanceof ImageError ? e.status : 502).type('text/plain').send('Image not available.'); }
}));
