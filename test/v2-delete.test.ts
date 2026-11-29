// Staff delete a V2 conversation for good: the run, chat, link, hero images, Claude's answers and cost records go; the
// business's research goes once no other conversation uses it (or with scope "business", all of them go); a page copy
// another business's research still points at stays; a conversation still building or researching is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roger-v2-del-'));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), OUT_DIR: path.join(tmp, 'out'), ROGER_NO_LISTEN: '1', REMOTE_STORAGE: '0' });
const { studioDocs } = await import('../src/store.js');
const { convoId } = await import('../src/v2/builds.js');
const { logoKeyOf } = await import('../src/v2/logo.js');
const { deleteV2Conversation } = await import('../src/v2/delete.js');

const KEY = 'place-ChIJmurkez', PLACE = 'ChIJmurkez', OTHER = 'place-ChIJother';
const H = (c: string) => c.repeat(64);
const run = (id: string, from: string, key = KEY, extra: object = {}) => ({ id, from, createdAt: 'x', updatedAt: 'x', stage: 'review', candidate: { placeId: key === KEY ? PLACE : 'ChIJother', businessKey: key, name: 'Murkez' }, ownerFacts: {}, costs: {},
  tokenHash: `${id}hash`.padEnd(48, '0'), heroImages: [{ id: `gen_${id}` }],
  versions: [{ n: 1, build: 'done', brief: { photos: [{ id: 'img_1', url: 'https://murkez.com/a.webp' }] } }], research: { jobId: `sj_${id}`, startedAt: 'x', finishedAt: 'x' }, ...extra });

async function seed() {
  const put = (c: Parameters<typeof studioDocs.put>[0], id: string, d: unknown) => studioDocs.put(c, id, d);
  for (const [id, from] of [['v2_aaaaaaaaaaaaaaaa', 'imsg-a'], ['v2_bbbbbbbbbbbbbbbb', 'imsg-b']] as const) {
    await put('v2-runs', id, run(id, from));
    await put('v2-conversations', convoId(from), { from, runId: id, messages: [] });
    await put('v2-links', `${id}hash`.padEnd(48, '0'), { runId: id });
    await put('v2-generated', `gen_${id}`, { id: `gen_${id}` });
    await put('studio-ai-usage', `u_${id}_v1_01`, { setId: `${id}_v1`, model: 'm', at: `t-${id}` });
    await put('studio-ai', `cpt_${id}`, { model: 'm', at: `t-${id}`, data: {} });
  }
  await put('v2-runs', 'v2_cccccccccccccccc', run('v2_cccccccccccccccc', 'imsg-c', OTHER));
  await put('studio-index', KEY, { businessKey: KEY, latest: 1, revisions: [{ revision: 1, snapshotId: 'snap_m', jobId: 'sj_research' }] });
  await put('studio-briefs', `${KEY}--r1`, { brand: { logo: { value: { url: 'https://murkez.com/logo.svg' } } }, identity: { website: { value: 'https://www.murkez.com/' } }, summary: { inputHash: H('9') } });
  for (const c of ['studio-inventories', 'studio-manifests', 'studio-picture-notes'] as const) await put(c, `${KEY}--r1`, {});
  await put('studio-jobs', 'sj_research', { id: 'sj_research', status: 'done', businessKey: KEY, snapshotId: 'snap_m' });
  await put('studio-work', 'sj_research', { pages: { a: { bodyHash: H('a') } } });
  await put('studio-snapshots', 'snap_m', { id: 'snap_m', pages: [{ bodyHash: H('a') }, { bodyHash: H('b') }] });
  await put('studio-snapshots', 'snap_other', { id: 'snap_other', pages: [{ bodyHash: H('b') }] });
  for (const h of ['a', 'b']) await put('studio-bodies', H(h), { hash: H(h) });
  await put('studio-ai', `sum_${H('9').slice(0, 40)}`, {});
  await put('v2-photo-labels', `look-${KEY}`, {});
  await put('v2-photo-reviews', `${KEY}--img_1`, { businessKey: KEY, photoId: 'img_1' });
  await put('v2-logos', logoKeyOf('https://murkez.com/logo.svg'), {});
  await put('v2-research-refreshed', KEY, {});
  await put('splash-images', 'img1-1200.avif', { src: 'https://murkez.com/a.webp' });
  await put('splash-images', 'other-1200.avif', { src: 'https://elsewhere.test/x.jpg' });
  await put('studio-photo-omissions', `${PLACE}-1`, { placeId: PLACE, n: 1 });
}
const has = (c: Parameters<typeof studioDocs.get>[0], id: string) => studioDocs.get(c, id).then((x) => x !== undefined);

test('deleting one of two conversations for a business keeps its research; deleting the last takes the research too', async () => {
  await seed();
  const one = await deleteV2Conversation('v2_aaaaaaaaaaaaaaaa');
  assert.ok(one.ok && one.report.research === 'kept' && one.report.keptFor?.[0] === 'v2_bbbbbbbbbbbbbbbb');
  for (const [c, id] of [['v2-runs', 'v2_aaaaaaaaaaaaaaaa'], ['v2-conversations', convoId('imsg-a')], ['v2-generated', 'gen_v2_aaaaaaaaaaaaaaaa'], ['studio-ai-usage', 'u_v2_aaaaaaaaaaaaaaaa_v1_01'], ['studio-ai', 'cpt_v2_aaaaaaaaaaaaaaaa']] as const) assert.equal(await has(c, id), false, `${c}/${id}`);
  assert.equal(await has('studio-index', KEY), true, 'research kept for the other conversation');
  assert.equal(await has('v2-runs', 'v2_bbbbbbbbbbbbbbbb'), true);

  const last = await deleteV2Conversation('v2_bbbbbbbbbbbbbbbb');
  assert.ok(last.ok && last.report.research === 'deleted');
  for (const [c, id] of [['studio-index', KEY], ['studio-briefs', `${KEY}--r1`], ['studio-inventories', `${KEY}--r1`], ['studio-manifests', `${KEY}--r1`], ['studio-picture-notes', `${KEY}--r1`], ['studio-jobs', 'sj_research'], ['studio-work', 'sj_research'], ['studio-snapshots', 'snap_m'], ['studio-bodies', H('a')], ['studio-ai', `sum_${H('9').slice(0, 40)}`], ['v2-photo-labels', `look-${KEY}`], ['v2-photo-reviews', `${KEY}--img_1`], ['v2-logos', logoKeyOf('https://murkez.com/logo.svg')], ['v2-research-refreshed', KEY], ['splash-images', 'img1-1200.avif'], ['studio-photo-omissions', `${PLACE}-1`]] as const) assert.equal(await has(c, id), false, `${c}/${id}`);
  assert.equal(await has('studio-bodies', H('b')), true, 'a page copy another snapshot uses stays');
  assert.equal(await has('splash-images', 'other-1200.avif'), true, "another site's image stays");
  assert.equal(await has('v2-runs', 'v2_cccccccccccccccc'), true, "another business's conversation stays");
});

test('scope "business" deletes every conversation for the business and its research; a running build is refused', async () => {
  await seed();
  const all = await deleteV2Conversation('v2_aaaaaaaaaaaaaaaa', { scope: 'business' });
  assert.ok(all.ok && all.report.research === 'deleted' && all.report.runs.length === 2);
  assert.equal(await has('v2-runs', 'v2_bbbbbbbbbbbbbbbb'), false);
  await studioDocs.put('v2-runs', 'v2_dddddddddddddddd', run('v2_dddddddddddddddd', 'imsg-d', KEY, { versions: [{ n: 1, build: 'building' }] }));
  const busy = await deleteV2Conversation('v2_dddddddddddddddd');
  assert.ok(!busy.ok && busy.status === 409 && /still building/.test(busy.error));
  assert.equal(await has('v2-runs', 'v2_dddddddddddddddd'), true);
  const none = await deleteV2Conversation('v2_eeeeeeeeeeeeeeee');
  assert.ok(!none.ok && none.status === 404);
});
