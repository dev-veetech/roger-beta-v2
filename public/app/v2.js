// Roger Studio · V2 conversations: each conversation's business, stage, research (live job steps), the researched data
// with its sources, every version (design choice, checks, cost) and the chat. Staff only (the Studio password).
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
const ago = (iso) => { if (!iso) return ''; const s = Math.round((Date.now() - Date.parse(iso)) / 1000); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
const dur = (a, b) => (a && b ? `${Math.round((Date.parse(b) - Date.parse(a)) / 1000)}s` : '');
const usd = (n) => (typeof n === 'number' ? `$${n.toFixed(3)}` : '—');
const STAGE = { start: 'started', choose: 'choosing the business', confirm: 'confirming the business', researching: 'researching', building: 'designing', asking: 'preview sent · question asked', review: 'preview sent', held: 'held for staff' };
let selected = new URLSearchParams(location.search).get('run') || '';
let afterDelete = false; // the 'deleted' note stays until staff choose another conversation

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function loadList() {
  try {
    const { runs } = await getJson('/api/v2/staff/runs');
    $('#status').textContent = runs.length ? `${runs.length} conversation(s) · updated ${new Date().toLocaleTimeString()}` : 'No V2 conversations yet. Start one in the simulator.';
    $('#runs').innerHTML = runs.map((r) => `<button type="button" class="run" data-id="${esc(r.id)}" aria-current="${r.id === selected}">
      <b>${esc(r.business?.name || '(no business chosen yet)')}</b>
      <span class="stage ${esc(r.stage)}">${esc(STAGE[r.stage] || r.stage)}</span>
      <span class="meta">${r.versions ? `${r.versions} version(s)` : 'no version yet'}${r.research ? ` · research ${esc(r.research)}` : ''} · AI ${usd(r.costs?.aiUsd)} · ${esc(ago(r.updatedAt))}${r.invite ? ` · invite: ${esc(r.invite)}` : ''}</span></button>`).join('');
    for (const b of document.querySelectorAll('.run')) b.addEventListener('click', () => { selected = b.dataset.id; history.replaceState(null, '', `?run=${selected}`); loadList(); loadDetail(); });
    if (!selected && runs[0] && !afterDelete) { selected = runs[0].id; loadDetail(); }
  } catch (e) { $('#status').textContent = `Could not load V2 conversations: ${e.message}`; }
}

function researchCard(d) {
  const r = d.research, b = d.brief;
  if (!r) return `<section class="card"><h2>Research</h2><p class="meta">${b ? `Roger had already researched this business (brief revision ${esc(b.revision)}, built ${esc(when(b.builtAt))}), so no new research ran.` : 'No research yet (the business is not confirmed).'}</p></section>`;
  const j = r.job;
  const state = r.failed ? `<span class="bad">failed: ${esc(r.failed)}</span>` : r.finishedAt ? `<span class="ok">done in ${dur(r.startedAt, r.finishedAt)}</span>` : `<span class="warn">running since ${esc(when(r.startedAt))} (${esc(ago(r.startedAt))})</span>`;
  const stale = j && !r.finishedAt && !r.failed && Date.now() - Date.parse(j.updatedAt) > 120000 ? `<p class="bad">No progress for ${esc(ago(j.updatedAt).replace(' ago', ''))}: the research job has stopped (on the hosted site this means the background worker is not running).</p>` : '';
  return `<section class="card"><h2>Research</h2><p>${state} · job <code>${esc(r.jobId)}</code>${j ? ` · ${esc(j.status)} · last progress ${esc(ago(j.updatedAt))}${j.resumes ? ` · resumed ${j.resumes}×` : ''}` : ''} · cost ${usd(r.costUsd)}</p>${stale}
  ${j ? `<p class="meta">Input: ${j.input.google ? `Google listing <code>${esc(j.input.google)}</code>` : ''}${j.input.website ? ` · website ${esc(j.input.website)}` : ''}</p>
  <ul class="steps">${j.stages.map((s) => `<li><b>${esc(s.name)}</b> · <span class="${s.status === 'done' ? 'ok' : s.status === 'failed' ? 'bad' : s.status === 'running' ? 'warn' : ''}">${esc(s.status)}</span>${s.startedAt ? ` · ${esc(dur(s.startedAt, s.finishedAt) || `since ${when(s.startedAt)}`)}` : ''}${s.progress ? ` · ${s.progress.done}/${s.progress.total}${s.progress.note ? ` ${esc(s.progress.note)}` : ''}` : ''}${s.error ? ` · <span class="bad">${esc(s.error)}</span>` : ''}${s.notes.length ? `<div class="meta">${s.notes.map(esc).join('<br>')}</div>` : ''}</li>`).join('')}</ul>` : '<p class="bad">The research job record is missing.</p>'}</section>`;
}

function dataCard(b) {
  if (!b) return '';
  return `<section class="card"><h2>What Roger knows about the business</h2>
  <table class="kv">
    <tr><th>Name</th><td>${esc(b.name)} <span class="meta">(${esc(b.category || 'no category')} · identity ${esc(b.identityStatus)})</span></td></tr>
    <tr><th>Google listing</th><td>${b.mapsUrl ? `<a href="${esc(b.mapsUrl)}" target="_blank" rel="noopener">open in Google Maps</a>` : '—'}</td></tr>
    <tr><th>Website</th><td>${b.website.value ? `<a href="${esc(b.website.value)}" target="_blank" rel="noopener">${esc(b.website.value)}</a> <span class="meta">(${esc(b.website.status)})</span>` : '<span class="meta">none found</span>'}</td></tr>
    <tr><th>Location</th><td>${esc(b.branch.address || '—')} <span class="meta">(${esc(b.branch.status)}: ${esc(b.branch.reason)})</span></td></tr>
    <tr><th>Main action</th><td>${esc(b.desiredAction.id)} <span class="meta">(${esc(b.desiredAction.why)})</span></td></tr>
    <tr><th>Logo</th><td>${b.logo.image ? `<img class="logo-img" src="${b.logo.image.dataUri}" alt="logo"> <span class="meta">${esc(b.logo.image.shape)} · ${esc(b.logo.image.size)}</span><br>` : ''}<span class="meta">${esc(b.logo.note)}</span></td></tr>
    <tr><th>Brand colours</th><td>${b.brandColours.length ? b.brandColours.map((c) => `<span style="display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:middle;background:${esc(c)};border:1px solid var(--line)"></span> ${esc(c)}`).join(' &nbsp; ') : '—'}</td></tr>
    <tr><th>Research record</th><td class="meta">${esc(b.businessKey)} · revision ${esc(b.revision)} · ${esc(b.from.brief)}</td></tr>
  </table>
  <h3>Facts (${b.facts.filter((f) => f.usable).length} usable of ${b.facts.length})</h3>
  <table class="kv"><tr><th>Fact</th><th>Value</th><th>Status</th><th>Source</th></tr>${b.facts.map((f) => `<tr><td>${esc(f.id)}</td><td>${esc(f.value ?? '—')}</td><td class="${f.usable ? 'ok' : 'meta'}">${esc(f.status)}${f.usable ? '' : ' · not used'}</td><td class="meta">${f.sources.map(esc).join('<br>') || '—'}</td></tr>`).join('')}</table>
  ${b.missing.length ? `<h3>Missing (${b.missing.length})</h3><ul>${b.missing.map((m) => `<li><b>${esc(m.field)}</b>: ${esc(m.why)}${m.ask ? ` <span class="meta">· asked by text: "${esc(m.ask)}"</span>` : ''}</li>`).join('')}</ul>` : ''}
  <h3>Photos (${b.photos.filter((p) => p.shown).length} usable of ${b.photos.length})</h3>
  <table class="kv"><tr><th>Photo</th><th>Shows</th><th>Used?</th></tr>${b.photos.slice(0, 60).map((p) => `<tr><td class="meta">${esc(p.source)}${p.size ? ` · ${esc(p.size)}` : ''}</td><td>${esc(p.label || '(no label)')}</td><td class="${p.shown ? 'ok' : 'meta'}">${p.shown ? 'offered to the design' : `held back: ${esc(p.why || '')}`}</td></tr>`).join('')}</table>
  <h3>The business's own words (${b.evidence.count})</h3>
  <ul>${b.evidence.sample.map((e) => `<li>${esc(e.text)} <span class="meta">· ${esc(e.from)}</span></li>`).join('')}</ul>
  </section>`;
}

// the creative brief a version was designed from, and what the screenshot review found
const cites = (x) => (x?.evidence?.length ? ` <span class="meta">[${esc(x.evidence.join(', '))}]</span>` : '');
function planRows(c) {
  const ch = c.concepts[c.chosen.index] || {};
  return `<tr><th>Plan</th><td><b>Offer:</b> ${esc(c.offer.text)}${cites(c.offer)}<br><b>Audience:</b> ${esc(c.audience.text)}${cites(c.audience)}<br><b>Proof:</b> ${c.proof ? esc(c.proof.text) + cites(c.proof) : '<span class="meta">none in the evidence</span>'}<br><b>Main action:</b> ${esc(c.primaryAction.id)} · “${esc(c.primaryAction.label)}” <span class="meta">${esc(c.primaryAction.why)}</span><br><b>AI pictures:</b> ${c.assets.aiImagery.use ? 'allowed' : 'none'} <span class="meta">${esc(c.assets.aiImagery.why)}</span>${c.missing.length ? `<br><b>Missing:</b> ${c.missing.map((m) => esc(m.what)).join('; ')}` : ''}</td></tr>
    <tr><th>Hero concept</th><td><b>${esc(ch.name)}</b>: “${esc(ch.headline)}”<div class="meta">${esc(c.chosen.reason)}</div><details><summary class="meta">${c.concepts.length} concepts compared · direction ${esc(c.direction.id)}</summary><ul>${c.concepts.map((x, i) => `<li${i === c.chosen.index ? ' class="ok"' : ''}><b>${esc(x.name)}</b>: “${esc(x.headline)}” · ${esc(x.firstScreen)} <span class="meta">${esc(x.fitsBrief)}</span></li>`).join('')}</ul><p class="meta">Direction: ${esc(c.direction.reason)}</p></details></td></tr>`;
}
const reviewRow = (r) => `<tr><th>Review</th><td>${r.blocking.length ? `<span class="bad">held: ${r.blocking.length} finding(s)</span>` : '<span class="ok">passed</span>'} · headline ${r.headline.specific ? 'specific' : '<span class="bad">generic</span>'} · hero ${r.hero.image ? (r.hero.relevant ? 'relevant' : '<span class="bad">unrelated</span>') : 'no picture'} · contact ${r.contact.present ? (r.contact.hasDetails ? 'has details' : '<span class="bad">empty</span>') : 'none'} · action “${esc(r.action.label)}”${r.action.oldWebsite ? ' <span class="bad">(old website)</span>' : ''}${r.notes.length ? `<div class="meta">${r.notes.map(esc).join('; ')}</div>` : ''}</td></tr>`;
async function redesign(id, btn) {
  if (!confirm('Make a new design for this conversation from a fresh creative brief? It becomes a new version; earlier versions stay as they are.')) return;
  btn.disabled = true; btn.textContent = 'Starting…';
  const r = await fetch(`/api/v2/staff/runs/${encodeURIComponent(id)}/redesign`, { method: 'POST' });
  const j = await r.json().catch(() => ({}));
  btn.textContent = r.ok ? `Version ${j.version} is being designed` : `Not started: ${j.error || r.status}`;
  if (r.ok) setTimeout(loadDetail, 1500); else btn.disabled = false;
}
async function recheck(id, n, btn) {
  btn.disabled = true; btn.textContent = 'Checking…';
  const r = await fetch(`/api/v2/runs/${encodeURIComponent(id)}/versions/${encodeURIComponent(n)}/recheck`, { method: 'POST' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { btn.disabled = false; btn.textContent = `Not rechecked: ${j.error || r.status}`; return; }
  loadDetail(); loadList();
}
function versionsCard(d) {
  if (!d.versions.length) return '';
  return `<section class="card"><h2>Versions</h2>${d.versions.slice().reverse().map((v) => `
    <h3>Version ${v.n} · ${esc(v.state)} · build ${esc(v.build)}${v.ms ? ` · ${Math.round(v.ms / 1000)}s` : ''} <span class="meta">· ${esc(when(v.at))} · ${esc(v.trigger)}</span></h3>
    ${v.error ? `<p class="bad">${esc(v.error)}</p>` : ''}
    <table class="kv">
      <tr><th>Design</th><td>${v.design ? (v.design.reusedFrom ? `reused version ${esc(v.design.reusedFrom)}'s design (no AI call)` : `${esc(v.design.model)} · ${v.design.attempts} call(s) · ${usd(v.design.costUsd)}${v.design.repairs.length ? `<div class="meta">${v.design.repairs.map(esc).join('<br>')}</div>` : ''}`) : '—'}</td></tr>
      ${v.headline ? `<tr><th>Headline</th><td>${esc(v.headline)}</td></tr>` : ''}
      ${v.composition ? `<tr><th>Hero</th><td>${esc(v.composition.hero)}<div class="meta">${esc(v.composition.reason)}</div></td></tr>` : ''}
      ${v.idea ? `<tr><th>Idea</th><td>${esc(v.idea)}</td></tr>` : ''}
      ${v.check ? `<tr><th>Checks</th><td>${v.check.blocking.length ? `<span class="bad">${v.check.blocking.length} blocking:</span><ul>${v.check.blocking.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<span class="ok">passed</span>'} · ${v.check.claims} claim(s) checked${v.check.unsupported.length ? `<div class="bad">${v.check.unsupported.map(esc).join('<br>')}</div>` : ''}
        <details><summary class="meta">${v.check.notes.length} note(s), ${v.check.fixes.length} fix(es)</summary><ul>${[...v.check.notes, ...v.check.fixes].map((x) => `<li class="meta">${esc(x)}</li>`).join('')}</ul></details></td></tr>` : ''}
      ${v.creative ? planRows(v.creative) : ''}
      ${v.review ? reviewRow(v.review) : ''}
      ${v.state === 'draft' && v.staffPreview && v.check?.blocking?.length ? `<tr><th>Held</th><td><button type="button" class="plain" data-recheck="${v.n}">Recheck version ${v.n}</button> <span class="meta">runs every check again on this saved design (no new design call); it reaches the customer if it now passes</span></td></tr>` : ''}
      <tr><th>Open</th><td>${v.staffPreview ? `<a href="${esc(v.staffPreview)}" target="_blank" rel="noopener">staff preview of version ${v.n}</a>` : '—'}</td></tr>
    </table>`).join('')}</section>`;
}

async function loadDetail() {
  if (!selected) return;
  try {
    const d = await getJson(`/api/v2/staff/runs/${encodeURIComponent(selected)}`);
    $('#detail').innerHTML = `
    <section class="card"><div class="card-head"><h2>${esc(d.business?.name || '(no business chosen yet)')}</h2><span>${d.business ? '<button type="button" class="plain" id="redesign">Redesign…</button> ' : ''}<button type="button" class="danger" id="del-open">Delete…</button></span></div>
      <p><span class="stage ${esc(d.stage)}">${esc(STAGE[d.stage] || d.stage)}</span> ${d.business?.address ? esc(d.business.address) : ''}</p>
      <table class="kv">
        <tr><th>Customer's link</th><td>${d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(location.origin + d.link)}</a>` : '<span class="meta">not sent yet</span>'}</td></tr>
        <tr><th>Started</th><td>${esc(when(d.createdAt))} · confirmed ${esc(when(d.confirmedAt))} · last change ${esc(ago(d.updatedAt))}</td></tr>
        <tr><th>Cost</th><td>Claude ${usd(d.costs?.aiUsd)}${d.research?.costUsd != null ? ` · research ${usd(d.research.costUsd)}` : ''}</td></tr>
        <tr><th>Invite</th><td>${d.invite ? `${esc(d.invite.label)} · limits $${d.invite.limits.spendUsd}, ${d.invite.limits.businesses} businesses, ${d.invite.limits.versionsPerBusiness} versions each` : '<span class="meta">none (staff or local)</span>'}</td></tr>
        <tr><th>Question asked</th><td>${d.asked ? `${esc(d.asked.question)} ${d.asked.answeredAt ? '<span class="ok">· answered</span>' : '<span class="meta">· waiting</span>'}` : '—'}</td></tr>
        <tr><th>Conversation</th><td class="meta">${esc(d.from)} · run ${esc(d.id)}</td></tr>
      </table></section>
    ${researchCard(d)}
    ${versionsCard(d)}
    ${dataCard(d.brief)}
    <section class="card"><h2>The chat</h2><div class="chat">${d.messages.map((m) => `<div class="msg ${m.dir}">${m.url ? `Link: ${esc(m.title || m.url)}${m.subtitle ? `\n${esc(m.subtitle)}` : ''}` : esc(m.text)}<span class="t">${esc(when(m.at))}</span></div>`).join('')}</div></section>`;
    $('#del-open').addEventListener('click', () => openDelete(d));
    $('#redesign')?.addEventListener('click', (e) => redesign(d.id, e.currentTarget));
    for (const b of document.querySelectorAll('[data-recheck]')) b.addEventListener('click', () => recheck(d.id, b.dataset.recheck, b));
  } catch (e) { $('#detail').innerHTML = `<div class="empty">Could not load this conversation: ${esc(e.message)}</div>`; }
}

// ── delete a conversation for good (and its business's research once nothing else uses it) ──
function openDelete(d) {
  const dlg = $('#del'), name = d.business?.name || 'this conversation', others = d.othersForBusiness || 0;
  const research = d.business ? (others
    ? `<li>The research for ${esc(name)} is <b>kept</b>: ${others} other conversation${others === 1 ? '' : 's'} still use${others === 1 ? 's' : ''} it. Choose “Delete all” to remove ${others === 1 ? 'it' : 'them'} and the research too.</li>`
    : `<li>All of Roger's research for ${esc(name)}: the website pages it read, photos it labelled, its logo copy, briefs and notes. A new conversation for this business researches it from scratch.</li>`) : '';
  dlg.innerHTML = `<h2 id="del-h">Delete “${esc(name)}”?</h2>
    <p>This permanently removes, from the database:</p>
    <ul><li>The conversation and its chat</li><li>Every version Roger made, with its checks and costs</li><li>The customer's preview link (it stops working)</li><li>Any AI hero images made for it</li>${research}</ul>
    <p class="warnline">This cannot be undone.</p>
    <p class="err" id="del-err" role="alert" hidden></p>
    <div class="actions"><button type="button" class="plain" id="del-cancel">Cancel</button>
      ${others ? `<button type="button" class="danger" data-scope="conversation">Delete this conversation only</button><button type="button" class="danger solid" data-scope="business">Delete all ${others + 1} and the research</button>`
        : `<button type="button" class="danger solid" data-scope="conversation">Delete permanently</button>`}</div>`;
  dlg.querySelector('#del-cancel').addEventListener('click', () => dlg.close());
  for (const b of dlg.querySelectorAll('[data-scope]')) b.addEventListener('click', async () => {
    for (const x of dlg.querySelectorAll('button')) x.disabled = true;
    b.textContent = 'Deleting…';
    try {
      const r = await fetch(`/api/v2/staff/runs/${encodeURIComponent(d.id)}?scope=${b.dataset.scope}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      dlg.close();
      selected = ''; afterDelete = true; history.replaceState(null, '', location.pathname);
      $('#detail').innerHTML = `<div class="empty">Deleted ${esc(name)}${j.runs?.length > 1 ? ` (${j.runs.length} conversations)` : ''}. ${j.research === 'deleted' ? 'Its research was deleted too.' : j.research === 'kept' ? 'Its research was kept for the other conversations.' : ''}</div>`;
      loadList();
    } catch (e) {
      const err = dlg.querySelector('#del-err'); err.textContent = `Not deleted: ${e.message}`; err.hidden = false;
      for (const x of dlg.querySelectorAll('button')) x.disabled = false;
      b.textContent = b.dataset.scope === 'business' ? `Delete all ${others + 1} and the research` : others ? 'Delete this conversation only' : 'Delete permanently';
    }
  });
  dlg.showModal();
  dlg.querySelector('#del-cancel').focus();
}

loadList(); if (selected) loadDetail();
setInterval(() => { loadList(); if (selected) loadDetail(); }, 10000);
