import {digestOf} from './canonical.js';

const FRAGMENT_RE = /^#predict\/1\/([a-f0-9]{64})\/([a-f0-9]{64})$/;

function canonicalKey(candidate) {
  return {
    version: 1,
    parser: 1,
    question: candidate.question,
    tables: candidate.anchors.map(a => [a.page, a.heading, a.caption])
  };
}

async function questionHash(candidate) {
  const raw = await digestOf(canonicalKey(candidate));
  return raw.slice(7);
}

function parseFragment(fragment) {
  const m = FRAGMENT_RE.exec(fragment);
  if (!m) return null;
  return {fileSha256: m[1], questionSha256: m[2]};
}

export async function makeInvitation(baseUrl, fileSha256, candidate) {
  if (!candidate || candidate.ok === false || !candidate.anchors?.length || !candidate.question) throw new Error('Invalid candidate');
  if (!/^[0-9a-f]{64}$/.test(fileSha256)) {
    throw new Error('invalid fileSha256');
  }
  const url = new URL(baseUrl);
  url.search = '';
  url.hash = `#predict/1/${fileSha256}/${await questionHash(candidate)}`;
  return url.toString();
}

export async function preflightInvitation(fragment, fileSha256) {
  const parsed = parseFragment(fragment);
  if (!parsed) return {ok: false, reason: 'unsupported-version', fallback: 'file-error'};
  if (!/^[0-9a-f]{64}$/.test(fileSha256)) {
    return {ok: false, reason: 'file-error', fallback: 'file-error'};
  }
  if (parsed.fileSha256 !== fileSha256) {
    return {ok: false, reason: 'different-document', fallback: 'file-error'};
  }
  return {ok: true};
}

export async function checkInvitation(fragment, fileSha256, candidate) {
  const pre = await preflightInvitation(fragment, fileSha256);
  if (!pre.ok) return pre;
  if (candidate?.ok === false) return { ok: false, reason: 'question-changed', fallback: 'file-error' };
  if (!candidate || !candidate.anchors || !candidate.question) {
    return {ok: false, reason: 'question-changed', fallback: 'file-error'};
  }
  const parsed = parseFragment(fragment);
  const actual = await questionHash(candidate);
  if (actual !== parsed.questionSha256) {
    return {ok: false, reason: 'question-changed', fallback: 'file-error'};
  }
  return {ok: true};
}
