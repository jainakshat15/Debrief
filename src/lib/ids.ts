/**
 * Prefixed, time-sortable text ids: `cls_01JD3…`.
 * 10 chars of millisecond timestamp + 16 random chars, Crockford base32 (no I, L, O, U).
 * Safe in the browser and on the server (uses Web Crypto).
 */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

export const ID_PREFIXES = {
  user: 'usr',
  session: 'ses',
  account: 'acc',
  verification: 'ver',
  rateLimit: 'rl',
  organization: 'org',
  membership: 'mem',
  invite: 'inv',
  student: 'stu',
  batch: 'bat',
  subject: 'sub',
  chapter: 'chp',
  topic: 'top',
  class: 'cls',
  plan: 'pln',
  planItem: 'pli',
  recording: 'rec',
  transcriptSegment: 'seg',
  participant: 'prt',
  attendance: 'att',
  summary: 'sum',
  classTopic: 'ctp',
  classMoment: 'mom',
  classConcept: 'cct',
  actionItem: 'act',
  contentFolder: 'fld',
  contentItem: 'cnt',
  quiz: 'qz',
  quizQuestion: 'qq',
  contentShare: 'shr',
  contentProgress: 'cpg',
  assignment: 'asg',
  assignmentAudience: 'aau',
  submission: 'smb',
  quizAttempt: 'qat',
  grade: 'grd',
  conversation: 'cnv',
  message: 'msg',
  classQuestion: 'cq',
  classQuestionReply: 'cqr',
  studentNote: 'snt',
  studentFlag: 'sfl',
  studentProgress: 'spg',
  assistantThread: 'ath',
  assistantMessage: 'amg',
  assistantAction: 'aac',
  job: 'job',
  audit: 'aud',
  usageEvent: 'evt',
  aiUsage: 'aiu',
  aiLocalRequest: 'alr',
  notification: 'ntf',
  file: 'fil',
  webhookEvent: 'whe',
  request: 'req',
} as const;

export type IdEntity = keyof typeof ID_PREFIXES;
export type IdPrefix = (typeof ID_PREFIXES)[IdEntity];

function encodeTime(ms: number): string {
  let out = '';
  let n = ms;
  for (let i = 0; i < 10; i++) {
    out = ALPHABET[n % 32] + out;
    n = Math.floor(n / 32);
  }
  return out;
}

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % 32];
  return out;
}

/** `newId('cls')` → `cls_01jd3…` */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${encodeTime(Date.now())}${randomChars(16)}`;
}

/** `idFor('class')` → `cls_…` */
export function idFor(entity: IdEntity): string {
  return newId(ID_PREFIXES[entity]);
}

const ID_RE = /^[a-z]{2,4}_[0-9a-z]{26}$/;

/** True when `value` looks like an id produced by `newId` (optionally with a given prefix). */
export function isId(value: unknown, prefix?: IdPrefix): value is string {
  if (typeof value !== 'string' || !ID_RE.test(value)) return false;
  return prefix ? value.startsWith(`${prefix}_`) : true;
}

/** A random URL-safe secret (for invite tokens etc.). */
export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  let bin = '';
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
