/** Pure betting rules: no Google services in this file. Points are whole numbers. */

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
  var pot = losers.reduce(function (a, l) { net[l.memberId] = -l.stake; return a + l.stake; }, 0);
  split_(pot, winners.map(function (w) { return w.stake; })).forEach(function (n, i) { net[winners[i].memberId] = n; });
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
