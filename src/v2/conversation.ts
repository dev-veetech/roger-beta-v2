/**
 * The V2 Phase 1 conversation (the iMessage simulator's ?intake=v2): a greeting → the business, resolved against
 * Roger's SAVED research with the existing resolver → the customer confirms the exact business → a factual preview at
 * a private link → one missing fact asked by text → the answer updates the preview. Nothing is sent to a real phone.
 */
import { parseBusinessInput, resolveBusiness } from '../studio/resolve-business.js';
import { nameSimilarity } from '../sources/identity.js';
import { nameMatch, savedBusinessSearch } from './saved-search.js';
import { ownerFact } from './brief.js';
import { getRun, launchBuild, newRun, queueVersion, updateConversation, updateRun } from './builds.js';
import type { V2Candidate, V2Message, V2Run } from './types.js';

const now = () => new Date().toISOString();
const out = (text: string, quickReplies?: string[]): V2Message => ({ dir: 'out', text, at: now(), ...(quickReplies ? { quickReplies } : {}) });
const GREETING = /^\s*(hi|hello|hey|hiya|good (morning|afternoon|evening))\b[\s,!.]*(roger)?[\s!.]*$/i;
const YES = /^\s*(y|yes|yep|yeah|yup|correct|right|that'?s (us|it|me|right|correct)|it is)\b/i;
const NO = /^\s*(n|no|nope|not (it|us|me|quite)|wrong|that'?s not)\b/i;
const SKIP = /^\s*(skip|skip for now|not now|later|no thanks)\b/i;
const ASK_NAME = "What's the name of your business, and the town it's in?";

/** what the customer's answer says, for the field asked (null: not understood) */
export function readAnswer(field: string, text: string): string | string[] | null {
  const t = text.trim();
  if (field === 'email') return t.match(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i)?.[0] ?? null;
  if (field === 'services') {
    const items = t.replace(/^(we (do|offer)|services?:?|our services are)\s*/i, '').split(/\s*(?:,|;|\/|\n|\band\b|&)\s*/i)
      .map((s) => s.trim().replace(/[.!]+$/, '')).filter((s) => /[a-z]/i.test(s) && s.length <= 60 && !/[<>]/.test(s));
    const seen = new Set<string>();
    const unique = items.filter((s) => { const k = s.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).map((s) => s.charAt(0).toUpperCase() + s.slice(1));
    return unique.length ? unique.slice(0, 12) : null;
  }
  return null;
}
const confirmText = (c: V2Candidate) => `Is this your business?\n${c.name}${c.address ? `\n${c.address}` : ''}`;
const candidateOf = (c: { placeId: string; name: string; address?: string }): V2Candidate => ({ placeId: c.placeId, businessKey: `place-${c.placeId}`, name: c.name, ...(c.address ? { address: c.address } : {}) });

async function step(run: V2Run, text: string, at: string): Promise<{ replies: V2Message[]; build?: number }> {
  switch (run.stage) {
    case 'start': case 'choose': {
      if (run.stage === 'choose' && run.choices?.length) {
        const pick = /^\s*(\d)\s*$/.test(text) ? run.choices[Number(text.trim()) - 1] : run.choices.find((c) => nameSimilarity(c.name, text) >= 0.85);
        if (pick) { await updateRun(run.id, (r) => { r.candidate = pick; r.stage = 'confirm'; delete r.choices; }); return { replies: [out(confirmText(pick), ["Yes, that's us", "No, that's not it"])] }; }
      }
      if (GREETING.test(text)) return { replies: [out(`Hi! I'm Roger. I can put together a preview of a website for your business. ${ASK_NAME}`)] };
      const res = await resolveBusiness({ text }, { search: savedBusinessSearch });
      if (res.status === 'confirmed') {
        const c = candidateOf(res.candidate);
        await updateRun(run.id, (r) => { r.candidate = c; r.stage = 'confirm'; delete r.choices; });
        return { replies: [out(confirmText(c), ["Yes, that's us", "No, that's not it"])] };
      }
      // only businesses whose name is close to the one given are offered (never a list of other researched businesses)
      const given = parseBusinessInput({ text }).name ?? text;
      // close: the whole name is alike, or most of its words are there (allowing plurals and one-letter typos: "vouge tower")
      const close = res.candidates.filter((c) => nameSimilarity(c.name, given) >= 0.6 || nameMatch(c.name, text) >= 0.5);
      if (close.length) {
        const choices = close.slice(0, 3).map(candidateOf);
        await updateRun(run.id, (r) => { r.choices = choices; r.stage = 'choose'; });
        return { replies: [out(`I found ${choices.length === 1 ? 'one that might be it' : 'a few'}. Which one is yours?\n${choices.map((c, i) => `${i + 1}. ${c.name}${c.address ? `, ${c.address}` : ''}`).join('\n')}`, choices.map((_, i) => String(i + 1)))] };
      }
      return { replies: [out(`I couldn't find that one among the businesses Roger has already researched (this test only covers those). ${ASK_NAME}`)] };
    }
    case 'confirm': {
      if (YES.test(text)) {
        let n = 0;
        await updateRun(run.id, (r) => { r.confirmedAt = at; r.stage = 'building'; n = queueVersion(r, 'customer confirmed the business').n; });
        return { replies: [out("Great. I'm making a first preview from what I already know about the business. The link will be here in a moment.")], build: n };
      }
      if (NO.test(text)) { await updateRun(run.id, (r) => { r.stage = 'start'; delete r.candidate; }); return { replies: [out(`No problem. ${ASK_NAME}`)] }; }
      return { replies: [out(`Sorry, I just need a yes or no. ${confirmText(run.candidate!)}`, ["Yes, that's us", "No, that's not it"])] };
    }
    case 'asking': {
      const field = run.asked!.field;
      if (SKIP.test(text)) { await updateRun(run.id, (r) => { r.stage = 'review'; r.asked!.answeredAt = at; }); return { replies: [out('No problem. Your preview stays as it is; reply here any time with changes.')] }; }
      const value = readAnswer(field, text);
      if (!value) return { replies: [out(`Sorry, I didn't catch that. ${run.asked!.question}`, ['Skip for now'])] };
      let n = 0;
      await updateRun(run.id, (r) => { r.ownerFacts[field] = ownerFact(field, value, at); r.asked!.answeredAt = at; r.stage = 'building'; n = queueVersion(r, `customer answered ${field}`).n; });
      return { replies: [out('Thanks! Updating your preview now.')], build: n };
    }
    case 'building': return { replies: [out("Still working on your preview. I'll text the link here.")] };
    case 'held': return { replies: [out("A person at Roger is checking your preview before you see it. I'll text you here.")] };
    default: return { replies: [out('Your preview is at the same private link. Reply here with anything you would like changed, and a person at Roger will pick it up.')] };
  }
}

/** one text from the customer: saved, answered, and (when a preview is due) a build started */
export async function handleV2Text(from: string, text: string): Promise<{ replies: V2Message[]; messageCount: number; pending: boolean }> {
  const at = now();
  let build: { runId: string; n: number } | undefined, replies: V2Message[] = [];
  const convo = await updateConversation(from, async (c) => {
    c.messages.push({ dir: 'in', text: text.slice(0, 2000), at });
    let run = c.runId ? await getRun(c.runId) : undefined;
    if (!run) { run = await newRun(from); c.runId = run.id; }
    const s = await step(run, text.slice(0, 2000), at);
    replies = s.replies;
    if (s.build) build = { runId: run.id, n: s.build };
    c.messages.push(...replies);
    c.pending = !!build;
  });
  if (build) void launchBuild(build.runId, build.n);
  return { replies, messageCount: convo.messages.length, pending: !!build };
}
