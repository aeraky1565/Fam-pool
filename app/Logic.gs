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

var INVITE_BETS = ['Who will win this weekend\'s game?', 'Who falls asleep first during the movie?', 'Will dinner really be ready at 6?',
  'How long until someone asks for the wifi password?', 'Who will be last out the door?'];

/* The browser shows this same text as a preview, so people see exactly what will be sent. */
var INVITE_TEXT = 'Hi {name},\n\n{from} invited you to Family Pool, where we bet on the big questions in life:\n\n' +
  INVITE_BETS.map(function (b) { return '- ' + b + '\n'; }).join('') +
  '\nIt is just for fun. Points keep track of who called it, and who will never hear the end of it.\n\n{note}' +
  'To join:\n1. Open {link}\n2. Tap "Sign in with Google" and choose {email}\n' +
  '3. Say yes to sharing your email address, so we know it is you, and tap "Continue"\n\n' +
  'Stuck? Just reply to this email and {from} will help.';

function fill_(text, values) { return text.replace(/\{(\w+)\}/g, function (_, k) { return values[k]; }); }

/** Email topics and how often each is sent: now, day, week or off. People turn them on under Profile; only 'joined', which is just for admins, starts on. */
var MAIL_DEFAULTS = { mine: 'off', fresh: 'off', results: 'off', joined: 'now' };
var MAIL_COLUMNS = { mine: 'mailMine', fresh: 'mailFresh', results: 'mailResults', joined: 'mailJoined' };

function mailOf_(member) {
  var out = {};
  Object.keys(MAIL_DEFAULTS).forEach(function (t) { if (t !== 'joined' || member.admin) out[t] = member[MAIL_COLUMNS[t]] || (member.noEmail ? 'off' : MAIL_DEFAULTS[t]); });
  return out;
}

function shiftDay_(day, n) { return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10); }

/*
 * The designed version of the invitation. Mail apps ignore most CSS, so this uses tables and
 * inline styles, and no images (which are often blocked). INVITE_TEXT goes along as the plain version.
 */
var INVITE_HTML = (function () {
  var bets = INVITE_BETS.map(function (b, i) {
    return '<tr><td width="22" valign="top" style="padding:3px 0;color:' + ['#f2b705', '#2467c9', '#d43a2f', '#7a4bb3', '#1d8a52'][i % 5] + ';">&#9679;</td><td style="padding:3px 0;">' + b + '</td></tr>';
  }).join('');
  var steps = ['Tap the button above.', 'Tap <b>Sign in with Google</b> and choose <b>{email}</b>.', 'Say yes to sharing your email address, so we know it is you, and tap <b>Continue</b>.']
    .map(function (s, i) {
      return '<tr><td width="26" valign="top" style="padding:5px 0;color:#0f5a4d;font-weight:700;">' + (i + 1) + '</td><td style="padding:5px 0;">' + s + '</td></tr>';
    }).join('');
  return mailShell_('{from} invited you to Family Pool',
    '<div>Hi {name},</div><div style="padding-top:10px;">It is where we bet on the big questions in life:</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:8px;">' + bets + '</table><div style="padding-top:12px;"><b>It is just for fun.</b> Points keep track of who called it, and who will never hear the end of it.</div>{note}' + mailButton_('Join Family Pool') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;"><tr><td colspan="2" style="padding-bottom:4px;font-weight:700;">It takes about a minute:</td></tr>' + steps + '</table>' +
    mailFooter_('<b>Stuck?</b> Just reply to this email and {from} will help.<br>Not expecting this? You can ignore it.'));
})();
var INVITE_NOTE_HTML = '<div style="margin-top:16px;padding:12px 16px;background:#f1f5f4;border-radius:12px;white-space:pre-wrap;">{note}<div style="padding-top:4px;font-size:14px;color:#56655f;">{from}</div></div>';

/* Parts shared by the designed emails. */
function mailShell_(title, inner) {
  var font = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;';
  var balls = [['#f2b705', 1], ['#2467c9', 2], ['#d43a2f', 3]].map(function (b) {
    return '<td width="30" height="30" align="center" style="width:30px;height:30px;border-radius:15px;background:' + b[0] + ';padding:0;">' +
      '<div style="width:18px;height:18px;border-radius:9px;background:#ffffff;color:#17211f;font:700 11px/18px Arial,sans-serif;margin:0 auto;">' + b[1] + '</div></td>' +
      '<td width="5" style="padding:0;"></td>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9efed;' + font + 'font-size:16px;line-height:1.5;color:#17211f;"><tr><td align="center" style="padding:20px 12px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;text-align:left;">' +
    '<tr><td style="background:#0f5a4d;padding:22px 24px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr>' + balls + '</tr></table>' +
    '<div style="color:#ffffff;font-size:25px;line-height:1.2;font-weight:800;padding-top:12px;">' + title + '</div></td></tr>' +
    '<tr><td style="padding:22px 24px 24px;">' + inner + '</td></tr></table></td></tr></table>';
}
function mailButton_(label) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 18px;"><tr><td style="background:#ffd23f;border-radius:12px;">' +
    '<a href="{link}" style="display:inline-block;padding:14px 26px;color:#17211f;font-weight:700;font-size:17px;text-decoration:none;">' + label + '</a></td></tr></table>';
}
function mailFooter_(inner) {
  return '<div style="border-top:1px solid #d3dcd9;margin-top:18px;padding-top:14px;font-size:14px;color:#56655f;">' + inner + '</div>';
}

/** What admins get when someone signs in for the first time. v: name, email, by ('Mom', 'You' or ''), link (plain text), people, bets (numbers). */
function joinedText_(v) {
  return v.name + ' (' + v.email + ') just signed in for the first time.' + (v.by ? ' ' + v.by + ' added them.' : '') + '\n\n' +
    'That makes ' + v.people + ' of you in the pool' + (v.bets ? ', with ' + v.bets + ' open bet' + (v.bets === 1 ? '' : 's') + ' to vote on.' : '.') +
    '\n\nGive them a proper welcome: challenge them before they learn the rules, or post a bet they cannot resist.';
}
function joinedHtml_(v) {
  var safe = {};
  Object.keys(v).forEach(function (k) { safe[k] = escapeHtml_(v[k]); });
  safe.initial = escapeHtml_(Array.from(String(v.name))[0].toUpperCase());
  function stat(n, label) {
    return '<td width="50%" align="center" style="padding:12px 6px;"><div style="font-size:28px;line-height:1.1;font-weight:800;color:#0f5a4d;">' + n + '</div><div style="font-size:14px;color:#56655f;">' + label + '</div></td>';
  }
  var ideas = [['#d43a2f', 'Challenge them one on one, before they learn the rules.'], ['#2467c9', 'Post a bet they cannot resist.'], ['#7a4bb3', 'Remind them that the points are fake but the bragging is real.']].map(function (r) {
    return '<tr><td width="22" valign="top" style="padding:3px 0;color:' + r[0] + ';">&#9679;</td><td style="padding:3px 0;">' + r[1] + '</td></tr>';
  }).join('');
  return fill_(mailShell_('{name} is in!',
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="48" height="48" align="center" style="width:48px;height:48px;border-radius:24px;background:#ffd23f;font-size:22px;font-weight:800;">{initial}</td>' +
    '<td style="padding-left:14px;"><b>{name}</b><div style="font-size:14px;color:#56655f;">{email}</div></td></tr></table>' +
    '<div style="padding-top:14px;">' + (v.by ? '{by} added them, and they' : 'They') + ' just signed in for the first time.</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;background:#f1f5f4;border-radius:12px;"><tr>' +
    stat('{people}', 'in the pool now') + stat('{bets}', v.bets === 1 ? 'open bet' : 'open bets') + '</tr></table>' +
    '<div style="padding-top:16px;font-weight:700;">Give them a proper welcome</div><table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:4px;">' + ideas + '</table>' +
    mailButton_('Open Family Pool') +
    mailFooter_('You get this because you are an admin. To change that, open Profile and look for “Someone joined”.')), safe);
}

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** values: name, from, email, link, note (all plain text). */
function inviteHtml_(values) {
  var safe = {};
  Object.keys(values).forEach(function (k) { safe[k] = escapeHtml_(values[k]); });
  safe.note = safe.note && fill_(INVITE_NOTE_HTML, safe);
  return fill_(INVITE_HTML, safe);
}

/**
 * The other emails share one card: {title, lead, bet, options, stats: [[number, label, color]],
 * sections: [[heading, lines]], tip, button}. Everything is plain text and escaped here.
 */
function cardHtml_(c, link) {
  var e = escapeHtml_, colors = ['#f2b705', '#2467c9', '#d43a2f', '#7a4bb3', '#ee7b22', '#1d8a52', '#9b2c3e', '#4a5552'];
  function rows(lines, bullet) {
    return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:6px;">' + lines.map(function (l, i) {
      return '<tr><td width="' + (bullet ? 22 : 32) + '" valign="top" style="padding:4px 0;color:' + colors[i % 8] + ';">' + (bullet ? '&#9679;'
        : '<div style="width:22px;height:22px;border-radius:11px;background:' + colors[i % 8] + ';color:#ffffff;font:700 12px/22px Arial,sans-serif;text-align:center;">' + (i + 1) + '</div>') +
        '</td><td style="padding:4px 0;">' + e(l) + '</td></tr>';
    }).join('') + '</table>';
  }
  return mailShell_(e(c.title),
    (c.lead ? '<div>' + e(c.lead) + '</div>' : '') +
    (c.bet ? '<div style="margin-top:14px;padding:14px 16px;background:#f1f5f4;border-radius:12px;"><div style="font-size:19px;line-height:1.3;font-weight:700;">' + e(c.bet) + '</div>' +
      (c.options ? rows(c.options) : '') + '</div>' : '') +
    (c.stats ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr>' + c.stats.map(function (s) {
      return '<td align="center" style="padding:8px 6px;"><div style="font-size:28px;line-height:1.15;font-weight:800;color:' + (s[2] || '#0f5a4d') + ';">' + e(s[0]) + '</div><div style="font-size:14px;color:#56655f;">' + e(s[1]) + '</div></td>';
    }).join('') + '</tr></table>' : '') +
    (c.sections || []).map(function (s) { return '<div style="padding-bottom:16px;"><b>' + e(s[0]) + '</b>' + rows(s[1], true) + '</div>'; }).join('') +
    (c.tip ? '<div style="padding-top:14px;">' + e(c.tip) + '</div>' : '') +
    mailButton_(c.button).replace('{link}', function () { return e(link); }) +
    mailFooter_('You turned these emails on. Choose which ones you get, and how often, under Profile.'));
}

function cardText_(c) {
  return [c.lead, c.bet && '"' + c.bet + '"', c.options && c.options.map(function (o) { return '- ' + o; }).join('\n'),
    c.stats && c.stats.map(function (s) { return s[1] + ': ' + s[0]; }).join('\n'), c.tip].filter(Boolean).join('\n\n');
}

var CARDS = {
  bet: function (from, pool, added) {
    return { title: from + (added ? ' added you to a bet' : ' posted a bet'), lead: 'What do you think?', bet: pool.title, options: pool.options,
      tip: pool.maxStake === 0 ? 'No points on this one, just your vote and your reputation.' : 'Vote, put some points on it if you feel brave, and be ready to say “I told you so”.', button: 'Vote now' };
  },
  challenge: function (from, title, stake) {
    return { title: from + ' challenged you', lead: from + ' says:', bet: title, stats: [[stake, stake === 1 ? 'point each' : 'points each']],
      tip: 'Think not? Accept, and the winner takes the points. If you decline, nothing happens.', button: 'Accept or decline' };
  },
  answer: function (from, title, yes) {
    return { title: from + (yes ? ' accepted your challenge' : ' declined your challenge'), lead: yes ? 'It is on!' : 'Not this time. No points move.', bet: title,
      tip: yes ? 'When it is decided, the loser taps “I lost”. May it not be you.' : 'You can always try again with something they cannot resist.', button: 'Open Family Pool' };
  },
  claim: function (from, title) {
    return { title: from + ' says they won', lead: 'Is that right?', bet: title,
      tip: 'If it is, be a good sport and tap “I lost”. If not, tap “I won” and an admin will decide.', button: 'Answer them' };
  },
  overdue: function (title, duel) {
    return { title: 'So, who won?', lead: 'The answer is overdue, and the suspense is killing everyone.', bet: title,
      tip: duel ? 'If you lost, tap “I lost”. It builds character.' : '', button: duel ? 'Settle it' : 'Enter the result' };
  },
  suggested: function (from, name, email) {
    return { title: from + ' wants to invite ' + name, lead: name + ' (' + email + ') gets an invitation only if an admin approves.', button: 'Approve or decline' };
  },
  /** net: points won or lost. right: whether they voted for the answer. */
  result: function (title, answer, net, right) {
    return { title: net > 0 ? 'You won!' : net < 0 ? 'Ouch.' : right ? 'You called it!' : 'Not this time', lead: 'The answer is in: ' + answer + '.', bet: title,
      stats: net ? [[(net > 0 ? '+' : '−') + Math.abs(net), 'You ' + (net > 0 ? 'won ' : 'lost ') + Math.abs(net) + (Math.abs(net) === 1 ? ' point' : ' points'), net > 0 ? '#17703f' : '#b3261e']] : null,
      tip: net > 0 ? 'Gloat responsibly.' : net < 0 ? 'There is always the next one.' : right ? 'No points changed hands, but it counts on your record.' : 'No points lost, only a little pride.', button: 'See who voted what' };
  },
  digest: function (sections) { return { title: 'Here is what is new', sections: sections, button: 'Open Family Pool' }; }
};
