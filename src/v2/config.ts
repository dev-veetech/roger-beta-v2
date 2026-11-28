/**
 * V2: a separate generation path driven by the iMessage simulator. Off unless ROGER_V2=1. With the flag off, no V2
 * route, worker step or open path exists, and every existing behaviour is unchanged. Phase 1 read saved research only;
 * Phase 2 adds one capped Claude design call per business, and shows Google photos and reviews only through the existing
 * compliant display path. No Higgsfield call.
 */
export const v2Enabled = () => process.env.ROGER_V2 === '1';
/** where the simulated conversation's private links and the page's images point (no real message is ever sent) */
export const v2Origin = () => (process.env.ROGER_PUBLIC_ORIGIN || process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
/** a run's private preview path: /v2/p/<32 hex> */
export const PREVIEW_TOKEN = /^[a-f0-9]{32}$/;
/** open without the staff password: the private link, and a run's cleared website photos (the route checks clearance) */
export const v2OpenPath = (path: string) => v2Enabled() && (/^\/v2\/p\/[a-f0-9]{32}$/.test(path) || /^\/v2\/img\/v2_[a-f0-9]{16}\/[A-Za-z0-9_.-]{1,80}\/\d{3,4}$/.test(path));
