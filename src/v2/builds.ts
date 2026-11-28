/**
 * V2 runs, conversations and preview builds, on Roger's existing storage (studioDocs, shared locks) and worker pattern
 * (ROGER_WORKER=daemon hands a build to the worker, which claims it once through job-claims; otherwise it runs here).
 * A build: the saved brief → the V2 brief → the design (the first version: one capped Claude call, at most one repair;
 * later versions reuse it with the facts as they are now) → sanitize and fill → the page as served (Google photos and
 * reviews through the existing compliant path) → the design checks → the version's state, and the conversation's next
 * messages. No Higgsfield or other image-generation call.
 */
import { createHash, randomBytes } from 'node:crypto';
import { studioDocs, withSharedLock } from '../store.js';
import { getBrief } from '../studio/jobs.js';
import { CostCapExceeded, CostLedger } from '../studio/concepts/ai.js';
import { buildV2Brief } from './brief.js';
import { resolveLogo } from './logo.js';
import { checkDesign, designProblems, v2Blocking } from './design-check.js';
import { compileDesign, serveDesign } from './compile.js';
import { designPage, v2CapUsd, v2Transport } from './design.js';
import { v2Origin } from './config.js';
import type { V2Brief, V2Check, V2Code, V2Conversation, V2Design, V2Message, V2Run, V2Version } from './types.js';

const now = () => new Date().toISOString();
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const getRun = (id: string) => studioDocs.get<V2Run>('v2-runs', id);
export const getV2Conversation = (from: string) => studioDocs.get<V2Conversation>('v2-conversations', convoId(from));
const convoId = (from: string) => `c_${sha(from).slice(0, 32)}`;

/** a change to a run, made by one process at a time */
export async function updateRun(id: string, fn: (r: V2Run) => void | Promise<void>): Promise<V2Run> {
  return withSharedLock(`v2-run-${id}`, async () => {
    const r = await getRun(id);
    if (!r) throw new Error(`no V2 run ${id}`);
    await fn(r);
    r.updatedAt = now();
    await studioDocs.put('v2-runs', id, r);
    return r;
  });
}
export async function newRun(from: string, inviteId?: string): Promise<V2Run> {
  const at = now();
  const r: V2Run = { id: `v2_${randomBytes(8).toString('hex')}`, from, createdAt: at, updatedAt: at, stage: 'start', ownerFacts: {}, versions: [], costs: { aiUsd: 0, imageUsd: 0, googleCalls: 0 }, ...(inviteId ? { inviteId } : {}) };
  await studioDocs.put('v2-runs', r.id, r);
  return r;
}
/** a change to a conversation, made by one process at a time */
export async function updateConversation(from: string, fn: (c: V2Conversation) => void | Promise<void>): Promise<V2Conversation> {
  return withSharedLock(`v2-convo-${convoId(from)}`, async () => {
    const c = (await getV2Conversation(from)) ?? { from, startedAt: now(), messages: [] };
    await fn(c);
    await studioDocs.put('v2-conversations', convoId(from), c);
    return c;
  });
}

// ── the private preview link: one token per run, kept on the run; looked up by its hash ──
export const previewUrl = (token: string) => `${v2Origin()}/v2/p/${token}`;
export async function ensureToken(r: V2Run & { token?: string }): Promise<string> {
  if (r.token && r.tokenHash) return r.token;
  const token = randomBytes(16).toString('hex');
  r.token = token; r.tokenHash = sha(token);
  await studioDocs.put('v2-links', r.tokenHash.slice(0, 48), { runId: r.id, createdAt: now() });
  return token;
}
export async function runForToken(token: string): Promise<V2Run | undefined> {
  const link = await studioDocs.get<{ runId: string; revokedAt?: string }>('v2-links', sha(token).slice(0, 48));
  if (!link || link.revokedAt) return undefined;
  const r = await getRun(link.runId);
  return r?.tokenHash === sha(token) ? r : undefined;
}
/** the version the customer link shows: the newest shared one (a later draft held by its checks never replaces it) */
export const customerVersion = (r: V2Run, n?: number): V2Version | undefined => {
  const shared = r.versions.filter((v) => v.state !== 'draft' && v.html);
  return n ? shared.find((v) => v.n === n) : shared.at(-1);
};

// ── builds ──
const handOff = () => process.env.ROGER_WORKER === 'daemon' && process.env.ROGER_ROLE !== 'worker';
const active = new Map<string, Promise<unknown>>();
export const runningV2Builds = () => active.size;
/** a new version on the run (call inside updateRun); start it with launchBuild once the run is saved */
export function queueVersion(r: V2Run, trigger: string): V2Version {
  const at = now();
  const v: V2Version = { n: r.versions.length + 1, at, trigger, state: 'draft', build: handOff() ? 'queued' : 'building', queuedAt: at };
  r.versions.push(v);
  return v;
}
export function launchBuild(runId: string, n: number): Promise<unknown> | undefined {
  if (handOff()) return undefined; // the worker claims it
  const key = `${runId}-${n}`;
  if (active.has(key)) return active.get(key);
  const p = buildVersion(runId, n).catch((e) => updateRun(runId, (r) => { const v = r.versions.find((x) => x.n === n); if (v) { v.build = 'failed'; v.error = (e as Error).message.slice(0, 300); } r.stage = 'held'; }).catch(() => undefined)).finally(() => active.delete(key));
  active.set(key, p);
  return p;
}
/** the worker's queue: each queued build claimed once (an atomic create), then built here */
export async function runQueuedV2Builds(owner: string): Promise<string[]> {
  const started: string[] = [];
  for (const r of await studioDocs.list<V2Run>('v2-runs')) for (const v of r.versions) {
    if (v.build !== 'queued' || active.has(`${r.id}-${v.n}`)) continue;
    if (!(await studioDocs.create('job-claims', `${r.id}-v${v.n}-q`, { by: owner, at: now() }))) continue;
    const key = `${r.id}-${v.n}`;
    active.set(key, buildVersion(r.id, v.n).catch(() => undefined).finally(() => active.delete(key)));
    started.push(key);
  }
  return started;
}

/** the rendered check found the logo hard to see on the header at some width */
const logoNeedsPlate = (check: V2Check) => check.render.widths.some((w) => (w.metrics as { logo?: { needsPlate?: boolean } | null }).logo?.needsPlate);
/** a dark logo goes on a light plate, a light one on a dark plate */
function plateFor(b: V2Brief): 'light' | 'dark' {
  const t = b.logoCandidate.image?.tone ?? '#000000';
  const [r, g, bl] = [1, 3, 5].map((i) => parseInt(t.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl < 0.5 ? 'light' : 'dark';
}

/** opts.recheck: staff re-run the checks on a version as it was designed (its saved code, the facts as they are now), no AI.
 *  opts.repair: staff send the one genuine design repair a held version never got (its first repair failed in transit, or
 *  was held for a Roger fault since fixed): only when no repair call has completed, after the self-test, within the cap */
export async function buildVersion(runId: string, n: number, opts: { render?: false; recheck?: boolean; repair?: boolean } = {}): Promise<V2Version> {
  const run = await updateRun(runId, (r) => { const v = r.versions.find((x) => x.n === n); if (v) { v.build = 'building'; v.heartbeatAt = now(); } });
  if (!run.candidate) throw new Error('the run has no confirmed business');
  const { brief, inventory } = await getBrief(run.candidate.businessKey);
  if (!brief) throw new Error('no saved research for this business');
  const t0 = Date.now();
  const v2 = await buildV2Brief(brief, { ownerFacts: run.ownerFacts, confirmedAt: run.confirmedAt, inventory });
  // the logo is mandatory: a checked copy of the website logo when it passes, otherwise the page draws a mark
  v2.logoCandidate = await resolveLogo(v2.logoCandidate);
  // the brief is saved on the version before any check: Roger's image route serves only photos cleared in a saved brief,
  // so a check rendered before this would see the page's own photos as broken (and misjudge text over them)
  await updateRun(runId, (r) => { const v = r.versions.find((x) => x.n === n); if (v) v.brief = v2; });
  const base = v2Origin();
  let reusing = false;
  const compileCheck = async (c: V2Code, logoPlate?: 'light' | 'dark'): Promise<{ html: string; check: V2Check }> => {
    const comp = await compileDesign(c, v2, { base, runId, logoPlate });
    const served = await serveDesign(comp.html, v2, { page: `V2 check ${runId}` });
    const check = await checkDesign(c, served, v2, { reused: reusing, render: opts.render, cssProblems: comp.cssProblems, removed: comp.removed });
    // a logo that does not read on the header behind it goes on a plate (no AI call): compiled and checked once more
    if (!logoPlate && logoNeedsPlate(check)) return compileCheck(c, plateFor(v2));
    return { html: comp.html, check };
  };
  // a later version keeps the first version's design and fills the facts as they are now (no AI call); the first
  // version is one capped design call, with at most one repair (for the static checks, or for the rendered ones)
  const prev = [...run.versions].filter((x) => x.n < n && x.code).at(-1);
  let code: V2Code | undefined, design: V2Design, result: { html: string; check: V2Check } | undefined;
  const own = run.versions.find((x) => x.n === n);
  let spent = 0;
  reusing = !!opts.recheck || !!prev?.code;
  if (opts.recheck) {
    if (!own?.code || !own.design) throw new Error(`version ${n} has no saved design to check again`);
    code = own.code; design = own.design;
    result = await compileCheck(code);
  } else if (prev?.code) {
    code = prev.code;
    design = { model: prev.design?.model ?? '', via: prev.design?.via ?? '', attempts: 0, repairs: [], costUsd: 0, ms: 0, calls: [], reusedFrom: prev.design?.reusedFrom ?? prev.n };
    result = await compileCheck(code);
  } else {
    const transport = v2Transport();
    if (!transport) throw new Error('Claude is not available on this server: no design was made');
    const prior = opts.repair ? own : undefined;
    if (opts.repair) {
      if (!prior?.code || !prior.design) throw new Error(`version ${n} has no saved design to repair`);
      if (prior.design.calls.some((c) => c.stage === 'v2:design-repair' && c.outputTokens > 0)) throw new Error(`version ${n} already had its one design repair`);
    }
    // the cap covers the whole design: what the first call already spent counts against it
    const ledger = new CostLedger(Math.max(0, v2CapUsd() - (prior?.design?.costUsd ?? 0)), `v2_${runId.slice(3)}_v${n}${opts.repair ? 'r' : ''}`);
    const t = Date.now();
    const validate = (c: V2Code) => designProblems(c, v2).blocking;
    // the design call, with no automatic retry: every repair is decided here (a staff repair starts from the saved design)
    const first = prior?.code ? { data: prior.code, last: prior.code, errors: [] as string[] } : await designPage(v2, { transport, ledger, retries: 0, validate });
    const repairs: string[] = [...(prior?.design?.repairs ?? [])];
    code = first.data ?? first.last as V2Code | undefined;
    if (code) result = await compileCheck(code);
    const failing = !code ? [] : !first.data ? first.errors : result ? v2Blocking(result.check) : [];
    if (code && failing.length) {
      // before a repair is spent: a known-good page through the same compiler and checks. If that fails too, the fault is
      // Roger's own: no repair is sent, the fault is reported, and staff can check this version again for free after the fix
      const selfTest = (await compileCheck(knownGoodPage(v2))).check;
      // a cleared photo that does not load through Roger's own image path is Roger's fault too
      const selfFaults = [...v2Blocking(selfTest), ...selfTest.render.widths.filter((w) => Number((w.metrics as { brokenImages?: number }).brokenImages) > 0).map((w) => `at ${w.width}px: a cleared photo did not load through Roger's image path`)];
      if (selfFaults.length && result) {
        result.check.pipelineFault = { at: now(), problems: selfFaults };
        result.check.blocking.unshift(`Roger pipeline fault: a known-good page failed the same checks (${selfFaults.join('; ').slice(0, 300)}). No repair was sent; after the fix, staff can check this version again at no cost.`);
        repairs.push('repair held: Roger pipeline fault (a known-good page failed the same checks)');
      } else {
        // the one genuine design repair (sent only if the spend cap allows it)
        const fix = await designPage(v2, { transport, ledger, retries: 0, validate, feedback: failing.map((p) => `- ${p}`).join('\n') })
          .catch((e) => { if (!(e instanceof CostCapExceeded)) throw e; repairs.push(`repair not sent: ${e.message}`); return { data: null, last: undefined, errors: [] as string[] }; });
        repairs.push(...failing.map((p) => `repair asked for: ${p}`).slice(0, 10));
        const fixed = fix.data ?? (fix as { last?: V2Code }).last;
        if (fixed) {
          const again = await compileCheck(fixed);
          if (!result || v2Blocking(again.check).length <= v2Blocking(result.check).length) { code = fixed; result = again; }
        }
      }
    }
    spent = ledger.spentUsd;
    const calls = ledger.calls.map((c) => ({ stage: c.stage, attempt: c.attempt, inputTokens: c.inputTokens, outputTokens: c.outputTokens, costUsd: c.costUsd, cacheHit: !!c.cacheHit }));
    design = { model: transport.model, via: transport.via, attempts: (prior?.design?.calls.length ?? 0) + ledger.calls.length, repairs, costUsd: Math.round(((prior?.design?.costUsd ?? 0) + ledger.spentUsd) * 1e6) / 1e6, ms: (prior?.design?.ms ?? 0) + Date.now() - t,
      calls: [...(prior?.design?.calls ?? []), ...calls] };
  }
  const check: V2Check = result?.check ?? { at: now(), claims: [], sanitized: [], render: { ran: false, widths: [] }, blocking: ['no design was returned'], notes: [] };
  const blocking = v2Blocking(check);
  const out: V2Message[] = [];
  const done = await updateRun(runId, async (r) => {
    const v = r.versions.find((x) => x.n === n)!;
    Object.assign(v, { brief: v2, code, design, html: result?.html, check, build: 'done' as const, ms: Date.now() - t0 });
    r.costs.aiUsd = Math.round((r.costs.aiUsd + spent) * 1e6) / 1e6;
    const earlier = r.versions.some((x) => x.n < n && x.sharedAt);
    // held: the customer is told once (a staff recheck or repair that still fails does not text them again)
    // a staff version that fails while the customer already has a good link stays a staff draft: no text, no change to the
    // conversation (the customer keeps seeing the earlier version)
    if (blocking.length && earlier && v.trigger.startsWith('staff')) return;
    if (blocking.length) { const told = r.stage === 'held'; r.stage = 'held'; if (!told) out.push({ dir: 'out', at: now(), text: "I found a problem with this draft, so a person at Roger will check it before you see it. I'll text you here." }); return; }
    // shared with the customer: the link shows this version now (an update is always delivered: no one-time send rule)
    v.state = 'customer-review'; v.sharedAt = now();
    const token = await ensureToken(r as V2Run & { token?: string });
    const card = { url: previewUrl(token), title: `${String(v2.identity.name.value)} · preview`, subtitle: 'Private draft for your review' };
    // the sources named as they are: the listing, the website, or both
    const types = new Set([v2.identity.name, ...Object.values(v2.facts)].filter((f) => f.usable).flatMap((f) => f.sources.map((s) => s.type)));
    const fromWhat = types.has('website') && types.has('google') ? 'your website and Google listing' : types.has('website') ? 'your website' : 'your Google listing';
    if (!earlier) out.push({ dir: 'out', at: now(), text: `Here's a first preview, built from ${fromWhat}. It's private: only people with this link can see it.`, ...card });
    // a customer's own reply updates the link and texts them now (and covers any staff notice still waiting)
    else if (v.trigger.startsWith('customer answered')) { delete r.staffNotice; out.push({ dir: 'out', at: now(), text: `Updated with the ${r.asked?.field ?? 'details'} you sent. Same private link:`, ...card }); }
    // staff changes: the link shows the new version now, but the customer gets one text after the last of a quick series
    // (each staff version restarts the wait; flushStaffNotices sends it once the newest version passes and nothing is building)
    else r.staffNotice = { dueAt: new Date(Date.now() + staffNoticeMs()).toISOString(), n };
    const ask = !r.asked ? v2.missing.find((m) => m.ask) : undefined;
    if (ask) { r.asked = { field: ask.field, question: ask.ask!, at: now() }; r.stage = 'asking'; out.push({ dir: 'out', at: now(), text: ask.ask!, quickReplies: ['Skip for now'] }); }
    // a question the customer has not answered yet stays open (a staff version never moves the conversation on)
    else { if (!(r.asked && !r.asked.answeredAt && r.stage === 'asking')) r.stage = 'review'; if (!earlier) out.push({ dir: 'out', at: now(), text: 'Have a look, and reply here with anything to change.' }); }
  });
  if (out.length) await updateConversation(done.from, (c) => { c.messages.push(...out); c.pending = false; });
  return done.versions.find((x) => x.n === n)!;
}

/**
 * Roger's self-test page: the plainest page that must pass every check for this business (its name, category and
 * address bound, its main action under a neutral label, a self-hosted font, readable contrast, no overflow). When it
 * fails, Roger's compiler or checks are broken, not the design.
 */
export function knownGoodPage(b: V2Brief): V2Code {
  // one cleared photo (a website photo when there is one: Roger's own image path), so the photo path is tested too
  const photo = b.photos.find((p) => p.cleared && p.shown && p.source === 'website') ?? b.photos.find((p) => p.cleared && p.shown);
  return {
    idea: 'Roger self-test page', fonts: ['Source Sans 3'],
    css: "*{box-sizing:border-box}body{margin:0;font:17px/1.5 'Source Sans 3',system-ui,sans-serif;color:#111;background:#fff}header,section,footer{padding:16px 20px}h1{font-size:32px;line-height:1.15;margin:0 0 8px;overflow-wrap:anywhere}.go{display:inline-block;margin-top:12px;padding:14px 22px;border-radius:8px;background:#123a7a;color:#fff;text-decoration:none}img{display:block;max-width:100%;height:auto;margin-top:16px}",
    html: `<header><span data-fact="name">x</span></header><main><section><h1 data-fact="name">x</h1><p data-fact="category">x</p><a class="go" data-action="${b.desiredAction.id}" data-primary>Start here</a>${photo ? `<img data-photo="${photo.id}" alt="">` : ''}</section><section><p data-fact="address">x</p></section></main><footer><p>Preview</p></footer>`,
  };
}

/** how long staff changes settle before the customer is told (one text for a quick series of staff versions) */
export const staffNoticeMs = () => Number(process.env.ROGER_V2_STAFF_NOTICE_MS ?? 120_000);
/** send the waiting staff notices that are due (or one run's now, when staff say they are done): one text per series, only
 *  for a version that passed its checks and only when no newer version is still being made */
export async function flushStaffNotices(opts: { runId?: string; force?: boolean } = {}): Promise<string[]> {
  const sent: string[] = [];
  const runs = opts.runId ? [await getRun(opts.runId)].filter(Boolean) as V2Run[] : await studioDocs.list<V2Run>('v2-runs');
  for (const r0 of runs) {
    if (!r0.staffNotice || (!opts.force && Date.parse(r0.staffNotice.dueAt) > Date.now())) continue;
    let msg: V2Message | null = null;
    const r = await updateRun(r0.id, (r) => {
      if (!r.staffNotice) return;
      if (r.versions.some((v) => v.build === 'queued' || v.build === 'building')) { r.staffNotice.dueAt = new Date(Date.now() + staffNoticeMs()).toISOString(); return; }
      const latest = customerVersion(r);
      const token = (r as V2Run & { token?: string }).token;
      if (latest && token && latest.n >= r.staffNotice.n) msg = { dir: 'out', at: now(), text: "I've made a few improvements to your preview. Same private link:", url: previewUrl(token), title: `${String(latest.brief?.identity.name.value ?? 'Your business')} · preview`, subtitle: 'Private draft for your review' };
      delete r.staffNotice;
    });
    if (msg) { await updateConversation(r.from, (c) => { c.messages.push(msg!); }); sent.push(r.id); }
  }
  return sent;
}
