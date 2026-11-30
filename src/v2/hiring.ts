/**
 * Career listings are hiring evidence, not business evidence. A job advert says what a role requires ("10 years in FP&A",
 * "experience in banking"), not what the business delivers, whom it serves, what its staff can already do or what it has
 * achieved. Website evidence from a careers or jobs page is marked `hiring`: a creative brief may not rest its offer,
 * audience or proof on it, and a page may cite it only to describe the roles the business is hiring for, inside a
 * careers or hiring section.
 */
import type { V2Brief, V2Evidence } from './types.js';

/** a careers, jobs or vacancies page (by its address) */
export const CAREER_PAGE = /\/(?:careers?|jobs?|job-openings?|vacanc(?:y|ies)|hiring|join-(?:us|our-team|the-team)|open-(?:roles|positions)|positions)(?:[/?#]|$)/i;
/** a section of the page that is about hiring (where a role and its requirements may be described) */
export const HIRING_SECTION = /\b(?:careers?|hiring|vacanc(?:y|ies)|open (?:roles|positions)|join (?:our|the) team|jobs (?:at|with)|job (?:openings|vacancies)|current openings|work with us as|we['’]re hiring)\b/i;

export const isHiringEvidence = (e: Pick<V2Evidence, 'source'> & { hiring?: boolean }) =>
  !!e.hiring || (e.source.type === 'website' && CAREER_PAGE.test(String(e.source.ref ?? '')));

/** the brief's evidence ids that come from career listings */
export const hiringIds = (b: Pick<V2Brief, 'evidence'>): Set<string> => new Set(b.evidence.filter(isHiringEvidence).map((e) => e.id));

export const HIRING_RULE = 'career listings describe hiring requirements, not the business\'s services, clients or client sectors, staff capability or results';
