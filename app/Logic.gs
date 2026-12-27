/** Pure betting rules: no Google services in this file. Points are whole numbers. */

/** What a pick really risks: a Double Down counts twice. */
function points_(pick) { return pick.stake * (pick.doubledAt ? 2 : 1); }

/**
 * Points each person gained or lost on one pool. The losing wagers are shared
 * among the people who wagered on the winner, in proportion to what each risked.
 * If nobody wagered on the winner, or nobody wagered against it, nothing changes.
 * @return {Object<string, number>} by member id; people who only voted are left out
 */
function netFor_(pool, picks) {
  var net = {};
  if (pool.status !== 'settled') return net;
  var winners = picks.filter(function (p) { return p.option === pool.outcome && p.stake > 0; });
  var losers = picks.filter(function (p) { return p.option !== pool.outcome && p.stake > 0; });
  if (!winners.length) return net;
  var pot = losers.reduce(function (a, l) { net[l.memberId] = -points_(l); return a + points_(l); }, 0);
  split_(pot, winners.map(function (w) { return points_(w); })).forEach(function (n, i) { net[winners[i].memberId] = n; });
  return net;
}

/** Split whole points by weight; leftovers go to the largest remainders, earliest pick first. */
function split_(total, weights) {
  var sum = weights.reduce(function (a, b) { return a + b; }, 0);
  var parts = weights.map(function (w, i) { return { i: i, n: Math.floor(total * w / sum), rem: total * w % sum }; });
  var left = total - parts.reduce(function (a, p) { return a + p.n; }, 0);
  parts.slice().sort(function (a, b) { return b.rem - a.rem || a.i - b.i; })
    .slice(0, left).forEach(function (p) { p.n++; });
  return parts.map(function (p) { return p.n; });
}

function isOpen_(pool, now) {
  return pool.status === 'open' && (!pool.closesAt || Date.parse(pool.closesAt) > now);
}

/** While voting is open, picks are secret unless the poster chose to show them. */
function isSecret_(pool, now) { return isOpen_(pool, now) && !pool.showPicks; }

/** Past the date its result was promised, and still undecided. */
function isOverdue_(pool, now) {
  return (pool.status === 'open' || pool.status === 'closed') && !!pool.dueAt && Date.parse(pool.dueAt) <= now;
}

function canSee_(pool, memberId) {
  return pool.audience === '*' || pool.audience.indexOf(memberId) !== -1;
}

/** Pools with an opponentId are one-on-one challenges. Side 0 is the challenger, side 1 the opponent. */
function sideOf_(pool, memberId) {
  return !pool.opponentId ? -1 : pool.creatorId === memberId ? 0 : pool.opponentId === memberId ? 1 : -1;
}

/** Monday of the week containing a yyyy-MM-dd day. */
function weekOf_(day) {
  var ms = Date.parse(day);
  return new Date(ms - (new Date(ms).getUTCDay() + 6) % 7 * 86400000).toISOString().slice(0, 10);
}

/** Gmail ignores dots and +suffixes, so compare addresses the way Gmail does. */
function emailKey_(email) {
  var parts = String(email).trim().toLowerCase().split('@');
  if (parts[1] === 'gmail.com' || parts[1] === 'googlemail.com') {
    return parts[0].split('+')[0].replace(/\./g, '') + '@gmail.com';
  }
  return parts.join('@');
}

/* The browser shows this same text as a preview, so people see exactly what will be sent. */
var INVITE_TEXT = 'Hi {name},\n\n{from} invited you to Family Pool, where we bet on everyday things, just for points.\n\n{note}' +
  'To join:\n1. Open {link}\n2. Tap "Sign in with Google" and choose {email}\n' +
  '3. Allow it to see your email address, then tap "Continue"\n\n' +
  'If you see an error, you may be signed in to several Google accounts. A private window with just this one usually fixes it.';

function fill_(text, values) { return text.replace(/\{(\w+)\}/g, function (_, k) { return values[k]; }); }

/** Email topics and how often each is sent: now, day, week or off. Starts light; people turn it up under Profile. */
var MAIL_DEFAULTS = { mine: 'day', fresh: 'week', results: 'week' };
var MAIL_COLUMNS = { mine: 'mailMine', fresh: 'mailFresh', results: 'mailResults' };

function mailOf_(member) {
  var out = {};
  Object.keys(MAIL_DEFAULTS).forEach(function (t) { out[t] = member[MAIL_COLUMNS[t]] || (member.noEmail ? 'off' : MAIL_DEFAULTS[t]); });
  return out;
}

function shiftDay_(day, n) { return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10); }
