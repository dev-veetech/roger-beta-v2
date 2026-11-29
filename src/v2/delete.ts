/**
 * Staff delete a V2 conversation for good: its run (versions, designs, checks, costs), its chat, its private preview link,
 * its AI hero images and its build claims. The business's research goes with it (research jobs and their working state,
 * snapshots, briefs, inventories, manifests, picture notes, photo labels and staff photo reviews, the checked logo, the
 * stored page copies no other research uses) once no remaining conversation uses that business; with scope "business",
 * every conversation for the business goes too, so its research always does. Nothing is kept in a bin: it cannot be undone.
 * A conversation that is still researching or building is refused (a running job would write its records back).
 */
import { studioDocs, type StudioCollection } from '../store.js';
import { convoId, getRun, getV2Conversation } from './builds.js';
import { logoKeyOf } from './logo.js';
import { photoReviewId } from './brief.js';
import type { V2Run } from './types.js';

export interface V2DeleteReport { runs: string[]; conversations: number; research: 'deleted' | 'kept' | 'none'; keptFor?: string[]; records: number }

type Job = { id: string; status: string; businessKey?: string; snapshotId?: string; input?: { google?: string } };
type Index = { revisions: { revision: number; snapshotId: string; jobId: string; alsoFrom?: string[] }[] };

/** what stops a delete now: research or a build still running for any of these conversations */
async function busy(runs: V2Run[]): Promise<string | undefined> {
  for (const r of runs) {
    if (r.versions.some((v) => v.build === 'building' || v.build === 'queued')) return `"${r.candidate?.name ?? r.id}" is still building a version: delete it when the build has finished`;
    if (r.research && !r.research.finishedAt && !r.research.failed) {
      const job = await studioDocs.get<Job>('studio-jobs', r.research.jobId);
      if (job && (job.status === 'running' || job.status === 'queued')) return `"${r.candidate?.name ?? r.id}" is still being researched: delete it when the research has finished`;
    }
  }
  return undefined;
}

export async function deleteV2Conversation(runId: string, opts: { scope?: 'conversation' | 'business' } = {}): Promise<{ ok: true; report: V2DeleteReport } | { ok: false; status: number; error: string }> {
  const run = await getRun(runId);
  if (!run) return { ok: false, status: 404, error: 'No such conversation.' };
  const key = run.candidate?.businessKey, placeId = run.candidate?.placeId;
  const all = await studioDocs.list<V2Run>('v2-runs');
  const sameBusiness = key ? all.filter((r) => r.id !== run.id && r.candidate?.businessKey === key) : [];
  const doomed = [run, ...(opts.scope === 'business' ? sameBusiness : [])];
  const stop = await busy(doomed);
  if (stop) return { ok: false, status: 409, error: stop };

  let records = 0;
  const del = async (col: StudioCollection, id: string | undefined) => { if (id && await studioDocs.get(col, id).catch(() => undefined) !== undefined) { await studioDocs.del(col, id); records++; } };
  const gone = new Set(doomed.map((r) => r.id));
  const remaining = all.filter((r) => !gone.has(r.id));

  // ── Claude's answers for these conversations: each call's cost record (setId "<run>_v<n>…"), and the cached answer
  //    saved with it (the same model and moment) ──
  const usage = (await studioDocs.entries<{ setId?: string; at?: string; model?: string }>('studio-ai-usage')).filter(([, u]) => doomed.some((r) => u.setId?.startsWith(`${r.id}_`)));
  const answered = new Set(usage.map(([, u]) => `${u.model}|${u.at}`));
  for (const [id] of usage) await del('studio-ai-usage', id);
  if (answered.size) for (const [id, a] of await studioDocs.entries<{ at?: string; model?: string }>('studio-ai')) if (id.startsWith('cpt_') && answered.has(`${a.model}|${a.at}`)) await del('studio-ai', id);

  // ── the conversations ──
  let conversations = 0;
  for (const r of doomed) {
    for (const v of r.versions) await del('job-claims', `${r.id}-v${v.n}-q`);
    for (const img of [r.heroImage, ...(r.heroImages ?? [])]) await del('v2-generated', img?.id);
    if (r.tokenHash) await del('v2-links', r.tokenHash.slice(0, 48));
    // the chat itself, unless another conversation that stays was started from the same number
    const convo = await getV2Conversation(r.from);
    if (convo && !remaining.some((x) => x.from === r.from)) { await del('v2-conversations', convoId(r.from)); conversations++; }
    await del('v2-runs', r.id);
  }

  // ── the business's research, once nothing left uses it ──
  if (!key) return { ok: true, report: { runs: [...gone], conversations, research: 'none', records } };
  const still = remaining.filter((r) => r.candidate?.businessKey === key);
  if (still.length) return { ok: true, report: { runs: [...gone], conversations, research: 'kept', keptFor: still.map((r) => r.id), records } };

  const index = await studioDocs.get<Index>('studio-index', key);
  const jobs = (await studioDocs.list<Job>('studio-jobs')).filter((j) => j.businessKey === key || (placeId && j.input?.google === placeId) || index?.revisions.some((x) => x.jobId === j.id) || doomed.some((r) => r.research?.jobId === j.id));
  const snapshots = new Set<string>([...(index?.revisions ?? []).flatMap((x) => [x.snapshotId, ...(x.alsoFrom ?? [])]), ...jobs.map((j) => j.snapshotId).filter((s): s is string => !!s)]);
  // stored page copies are shared by content: only those no other research points at are deleted
  const hashesIn = (doc: unknown) => new Set(JSON.stringify(doc ?? {}).match(/[0-9a-f]{64}/g) ?? []);
  const candidates = new Set<string>();
  for (const id of snapshots) for (const h of hashesIn(await studioDocs.get('studio-snapshots', id))) candidates.add(h);
  for (const j of jobs) for (const h of hashesIn(await studioDocs.get('studio-work', j.id))) candidates.add(h);
  const logos = new Set<string>(), photos = new Set<string>(), hosts = new Set<string>();
  for (const r of doomed) for (const v of r.versions) for (const p of v.brief?.photos ?? []) if (p.url) photos.add(p.url);
  const hostOf = (u: unknown) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return undefined; } };
  for (const x of index?.revisions ?? []) {
    const brief = await studioDocs.get<{ brand?: { logo?: { value?: { url?: string } } }; identity?: { website?: { value?: string } }; summary?: { inputHash?: string } }>('studio-briefs', `${key}--r${x.revision}`);
    if (brief?.brand?.logo?.value?.url) logos.add(brief.brand.logo.value.url);
    const host = hostOf(brief?.identity?.website?.value); if (host) hosts.add(host);
    if (brief?.summary?.inputHash) await del('studio-ai', `sum_${brief.summary.inputHash.slice(0, 40)}`);
    for (const col of ['studio-briefs', 'studio-inventories', 'studio-manifests', 'studio-picture-notes'] as const) await del(col, `${key}--r${x.revision}`);
  }
  for (const j of jobs) { await del('studio-jobs', j.id); await del('studio-work', j.id); }
  for (const id of snapshots) await del('studio-snapshots', id);
  if (candidates.size) {
    const keep = new Set<string>();
    const otherSnaps = (await studioDocs.list<{ id: string }>('studio-snapshots'));
    for (const s of otherSnaps) for (const h of hashesIn(s)) keep.add(h);
    for (const w of await studioDocs.list<unknown>('studio-work')) for (const h of hashesIn(w)) keep.add(h);
    for (const h of candidates) if (!keep.has(h)) await del('studio-bodies', h);
  }
  // resized copies of the business's own website photos Roger served on its pages
  if (photos.size || hosts.size) for (const [id, img] of await studioDocs.entries<{ src?: string }>('splash-images')) {
    const host = hostOf(img.src);
    if (img.src && (photos.has(img.src) || (host && hosts.has(host)))) await del('splash-images', id);
  }
  await del('studio-index', key);
  await del('v2-photo-labels', `look-${key}`.slice(0, 160));
  await del('v2-research-refreshed', key);
  for (const u of logos) await del('v2-logos', logoKeyOf(u));
  for (const r of await studioDocs.list<{ businessKey?: string; photoId?: string }>('v2-photo-reviews')) if (r.businessKey === key && r.photoId) await del('v2-photo-reviews', photoReviewId(key, r.photoId));
  // Google listing photos Roger left out for this business
  if (placeId) for (const o of await studioDocs.list<{ placeId?: string; n?: number }>('studio-photo-omissions')) if (o.placeId === placeId && o.n !== undefined) await del('studio-photo-omissions', `${placeId}-${o.n}`);
  return { ok: true, report: { runs: [...gone], conversations, research: 'deleted', records } };
}
