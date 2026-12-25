/**
 * Pure betting rules: no Google services in this file.
 * Money is held in whole hundredths ("cents") so nothing is lost to rounding.
 */

/**
 * Who owes whom once a pool settles. Each losing stake is shared among the
 * people who wagered on the winner, in proportion to what each of them risked.
 * If nobody wagered on the winner, or nobody wagered against it, nobody owes.
 * @return {Array<{from:string,to:string,cents:number}>}
 */
function transfersFor_(pool, picks) {
  if (pool.status !== 'settled') return [];
  var winners = picks.filter(function (p) { return p.option === pool.outcome && p.stake > 0; });
  var losers = picks.filter(function (p) { return p.option !== pool.outcome && p.stake > 0; });
  if (!winners.length) return [];
  var out = [];
  losers.forEach(function (l) {
    splitCents_(l.stake, winners.map(function (w) { return w.stake; })).forEach(function (c, i) {
      if (c) out.push({ from: l.memberId, to: winners[i].memberId, cents: c });
    });
  });
  return out;
}

/** Split an integer by weights; leftover units go to the largest remainders. */
function splitCents_(total, weights) {
  var sum = weights.reduce(function (a, b) { return a + b; }, 0);
  var parts = weights.map(function (w, i) {
    var exact = total * w / sum;
    return { i: i, n: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  var left = total - parts.reduce(function (a, p) { return a + p.n; }, 0);
  parts.slice().sort(function (a, b) { return b.rem - a.rem || a.i - b.i; })
    .slice(0, left).forEach(function (p) { p.n++; });
  return parts.map(function (p) { return p.n; });
}

/** Balance between one member and each other member. Positive: they owe me. */
function tabsFor_(memberId, transfers, payments) {
  var tabs = {};
  function add(id, c) { tabs[id] = (tabs[id] || 0) + c; }
  transfers.forEach(function (t) {
    if (t.to === memberId) add(t.from, t.cents);
    if (t.from === memberId) add(t.to, -t.cents);
  });
  payments.forEach(function (p) {
    if (p.to === memberId) add(p.from, -p.cents);
    if (p.from === memberId) add(p.to, p.cents);
  });
  return tabs;
}

function isOpen_(pool, now) {
  return pool.status === 'open' && (!pool.closesAt || Date.parse(pool.closesAt) > now);
}

function canSee_(pool, memberId) {
  return pool.audience === '*' || pool.audience.indexOf(memberId) !== -1;
}

/** Gmail ignores dots and +suffixes, so compare addresses the way Gmail does. */
function emailKey_(email) {
  var parts = String(email).trim().toLowerCase().split('@');
  if (parts[1] === 'gmail.com' || parts[1] === 'googlemail.com') {
    return parts[0].split('+')[0].replace(/\./g, '') + '@gmail.com';
  }
  return parts.join('@');
}
