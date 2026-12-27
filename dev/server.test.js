const test = require('node:test'), assert = require('node:assert/strict');
const { family } = require('./fake-google');

function setup() {
  const f = family('mo.m@gmail.com');
  const mom = f.signIn('mom@gmail.com').data.token;
  const must = (t, a, i) => { const r = f.call(t, a, i); assert.ok(r.ok, r.error); return r.data; };
  const no = (t, a, i, re) => { const r = f.call(t, a, i); assert.equal(r.ok, false, a + ' should fail'); if (re) assert.match(r.error, re); return r; };
  for (const n of ['Dad', 'Ana', 'Ben']) must(mom, 'addMember', { name: n, email: n.toLowerCase() + '@gmail.com', invite: false });
  const t = { mom }, id = {};
  for (const n of ['dad', 'ana', 'ben']) t[n] = f.signIn(n + '@gmail.com').data.token;
  for (const n in t) id[n] = must(t[n], 'state').me.id;
  assert.equal(f.mail.length, 3); f.mail.length = 0; // the admin heard about the three who joined
  // Most tests want emails at once; the light defaults have their own test.
  for (const n in t) must(t[n], 'saveProfile', { mail: { mine: 'now', fresh: 'day', results: 'day' } });
  const pool = (who, extra) => must(t[who], 'createPool', { title: 'Rain?', options: ['Yes', 'No'], ...extra }).pools[0].id;
  const settle = (token, i) => { f.call(token, 'closePool', { poolId: i.poolId }); return must(token, 'settlePool', i); };
  return { f, t, id, must, no, pool, settle };
}

test('sign-in: allowlist, single use, tampering, ticket is not a session', () => {
  const { f, t, id, must, no } = setup();
  const stranger = f.signIn('stranger@gmail.com');
  assert.equal(stranger.ok, false); assert.match(stranger.error, /not on the family list/);
  const ticket = f.ticketFor('dad@gmail.com');
  assert.ok(f.call('', 'signIn', { ticket }).ok);
  no('', 'signIn', { ticket }, /already used/);
  no(f.ticketFor('dad@gmail.com'), 'state');
  no('', 'signIn', { ticket: t.dad });
  no(Buffer.from(JSON.stringify({ use: 'session', id: id.mom, exp: 9e15 })).toString('base64') + '.' + t.dad.split('.')[1], 'state');
  no('', 'state');
  must(t.mom, 'updateMember', { id: id.dad, active: false });
  assert.equal(no(t.dad, 'state').signedOut, true);
});

test('only intended functions are public', () => {
  const { f } = setup();
  assert.deepEqual(Object.keys(f.ctx).filter(k => typeof f.ctx[k] === 'function' && !k.endsWith('_')).sort(), ['api', 'doGet', 'sendReminders', 'setup']);
  assert.equal(f.ctx.setup(), undefined);
});

test('payout is proportional, in whole points, and always adds up', () => {
  const { f, t, id, must, pool, settle } = setup();
  const p = pool('mom');
  must(t.mom, 'pick', { poolId: p, option: 0, stake: 10 });
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 20 });
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 10 });
  must(t.ben, 'pick', { poolId: p, option: 1, stake: 5 });
  must(t.ben, 'pick', { poolId: p, option: 0, stake: 0 }); // changed their mind, vote only
  const s = settle(t.mom, { poolId: p, outcome: 0 });
  assert.deepEqual(Object.fromEntries(s.standings.map(x => [x.id, x.net])), { [id.mom]: 3, [id.dad]: 7, [id.ana]: -10, [id.ben]: 0 });
  // Many one-point losers must not all feed the biggest winner.
  const pk = (memberId, option, stake) => ({ memberId, option, stake });
  const net = f.ctx.netFor_({ status: 'settled', outcome: 0 }, [pk('a', 0, 2), pk('b', 0, 1), pk('c', 1, 1), pk('d', 1, 1), pk('e', 1, 1)]);
  assert.deepEqual({ ...net }, { a: 2, b: 1, c: -1, d: -1, e: -1 });
});

test('no winner, no opponent, or void: nobody owes', () => {
  const { t, must, pool, settle } = setup();
  const a = pool('mom'); must(t.dad, 'pick', { poolId: a, option: 0, stake: 9 });
  assert.ok(settle(t.mom, { poolId: a, outcome: 1 }).standings.every(x => x.net === 0));
  settle(t.mom, { poolId: a, outcome: 0 });
  assert.ok(must(t.dad, 'state').standings.every(x => x.net === 0));
  const b = pool('mom');
  must(t.dad, 'pick', { poolId: b, option: 0, stake: 9 }); must(t.ana, 'pick', { poolId: b, option: 1, stake: 9 });
  must(t.mom, 'voidPool', { poolId: b });
  assert.ok(must(t.dad, 'state').standings.every(x => x.net === 0));
});

test('subgroup pools are invisible and untouchable outside the group, admin included', () => {
  const { t, id, must, no, pool, settle } = setup();
  const g = must(t.dad, 'saveGroup', { name: 'Surprise', members: [id.ana] }).groups[0];
  const p = pool('dad', { groupId: g.id });
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 5 });
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 5 });
  for (const who of ['mom', 'ben']) {
    no(t[who], 'pick', { poolId: p, option: 0, stake: 1 }, /does not exist/);
    no(t[who], 'settlePool', { poolId: p, outcome: 0 }, /does not exist/);
    no(t[who], 'createPool', { title: 'x', options: ['a', 'b'], groupId: g.id });
  }
  settle(t.dad, { poolId: p, outcome: 0 });
  const s = must(t.mom, 'state');
  assert.deepEqual([s.pools, s.standings], [[], []]);
  // An admin sees the group and its members. Other outsiders see nothing.
  assert.deepEqual(s.groups, [{ id: g.id, name: 'Surprise', members: [id.dad, id.ana], creatorId: id.dad, canEdit: true, inIt: false }]);
  assert.deepEqual(must(t.ben, 'state').groups, []);
  no(t.ben, 'saveGroup', { id: g.id, name: 'x', members: [id.ben] }); no(t.ben, 'deleteGroup', { id: g.id });
  no(t.ana, 'deleteGroup', { id: g.id });
  // Deleting the group does not change who is in an existing pool.
  must(t.dad, 'deleteGroup', { id: g.id });
  assert.equal(must(t.ana, 'state').pools.length, 1);
  pool('ben', { members: [id.ana] });
  assert.equal(must(t.dad, 'state').pools.length, 1);
});

test('closing, limits and permissions', () => {
  const { f, t, id, must, no, pool, settle } = setup();
  const p = pool('dad', { maxStake: 5, closesAt: new Date(Date.now() + 60000).toISOString() });
  no(t.ana, 'pick', { poolId: p, option: 0, stake: 6 }, /up to 5 points/);
  for (const stake of [-1, 1.5, 101, 'x', Infinity]) no(t.ana, 'pick', { poolId: p, option: 0, stake });
  for (const option of [2, -1, '0', 'length']) no(t.ana, 'pick', { poolId: p, option, stake: 1 });
  no(t.ana, 'closePool', { poolId: p }); no(t.ana, 'settlePool', { poolId: p, outcome: 0 });
  const pools = f.books.b.getSheetByName('Pools').rows;
  pools[1][8] = new Date(Date.now() - 1).toISOString();
  no(t.ana, 'pick', { poolId: p, option: 0, stake: 1 }, /closed/);
  assert.equal(must(t.ana, 'state').pools[0].status, 'closed');
  settle(t.dad, { poolId: p, outcome: 0 });
  no(t.dad, 'settlePool', { poolId: p, outcome: 1 }, /admin/);
  settle(t.mom, { poolId: p, outcome: 1 });
  const v = pool('dad', { maxStake: 0 });
  no(t.ana, 'pick', { poolId: v, option: 0, stake: 1 }, /just votes/);
  no(t.dad, 'addMember', { name: 'x', email: 'x@y.com' }, /admin/);
  no(t.mom, 'addMember', { name: 'x', email: 'd.a.d@gmail.com' }, /already/);
  no(t.mom, 'updateMember', { id: id.mom, active: false });
  no(t.dad, 'constructor', {}, /Unknown/);
  assert.equal(must(t.dad, 'state').members[0].email, undefined);
});

test('text that looks like formulas, numbers or dates survives storage', () => {
  const { t, must, pool } = setup();
  pool('mom', { title: '=1+1', options: ['007', '1/2'] });
  const p = must(t.dad, 'state').pools[0];
  assert.equal(p.title, '=1+1'); assert.deepEqual(p.options, ['007', '1/2']);
});

test('Summary tab reports every bet in plain English and cannot break a save', () => {
  const { f, t, id, must, pool, settle } = setup();
  const sheet = f.books.b.getSheetByName('Summary');
  const has = row => assert.ok(sheet.rows.some(r => row.every((v, i) => r[i] === v)), JSON.stringify(row) + ' missing');
  has(['No results yet']); has(['No bets yet']);
  const p = pool('dad', { title: '=SECRET()', members: [id.ana] });
  has(['=SECRET()', 'Hand-picked: Dad, Ana', 'Dad', 'Open', '', 'No votes yet']);
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 5 });
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 7 });
  has(['=SECRET()', 'Hand-picked: Dad, Ana', 'Dad', 'Open', '', 'Ana', 'Secret until picks close', '', '']);
  settle(t.dad, { poolId: p, outcome: 0 });
  has(['Dad', 7, 1, 1]); has(['Ana', -7, 0, 1]);
  has(['=SECRET()', 'Hand-picked: Dad, Ana', 'Dad', 'Settled by Dad', 'Yes', 'Ana', 'No', 7, -7]);
  assert.equal(must(t.mom, 'state').pools.length, 0);
  const log = console.error; console.error = () => {};
  sheet.clear = () => { throw new Error('boom'); };
  try { pool('mom'); } finally { console.error = log; }
  assert.equal(must(t.ben, 'state').pools.length, 1);
});

test('secret ballot: picks reach nobody else until voting closes, poster and admin included', () => {
  const { f, t, id, must, no, pool } = setup();
  const p = pool('dad');
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 7 });
  must(t.ben, 'pick', { poolId: p, option: 0, stake: 3 });
  for (const who of ['mom', 'dad', 'ben']) {
    const seen = must(t[who], 'state').pools[0];
    assert.equal(seen.secret, true); assert.equal(seen.pot, 10);
    assert.deepEqual(seen.picks.find(k => k.memberId === id.ana), { memberId: id.ana });
  }
  assert.equal(must(t.ana, 'state').pools[0].picks.find(k => k.memberId === id.ana).option, 1);
  no(t.dad, 'settlePool', { poolId: p, outcome: 0 }, /Close picks first/);
  no(t.ana, 'closePool', { poolId: p });
  const shown = must(t.dad, 'closePool', { poolId: p }).pools[0];
  assert.equal(shown.secret, false);
  assert.deepEqual(shown.picks.find(k => k.memberId === id.ana), { memberId: id.ana, option: 1, stake: 7, doubled: false, net: 0 });
  no(t.dad, 'pick', { poolId: p, option: 1, stake: 1 }, /closed/);
  must(t.dad, 'settlePool', { poolId: p, outcome: 1 });

  // A closing time reveals picks by itself.
  const q = pool('dad', { closesAt: new Date(Date.now() + 60000).toISOString() });
  must(t.ana, 'pick', { poolId: q, option: 1, stake: 7 });
  f.books.b.getSheetByName('Pools').rows[2][8] = new Date(Date.now() - 1).toISOString();
  assert.equal(must(t.ben, 'state').pools[0].picks[0].option, 1);

  // Open ballot is opt-in.
  const o = pool('dad', { showPicks: true });
  must(t.ana, 'pick', { poolId: o, option: 1, stake: 7 });
  assert.equal(must(t.ben, 'state').pools[0].picks[0].stake, 7);
});

test('admins can edit and delete any group without joining it or opening its past bets', () => {
  const { t, id, must, no, pool } = setup();
  const g = must(t.dad, 'saveGroup', { name: 'Cousins', members: [id.ana] }).groups[0];
  pool('dad', { groupId: g.id });
  const edit = members => must(t.mom, 'saveGroup', { id: g.id, name: 'Crew', members }).groups[0];
  assert.deepEqual(edit([id.ben]).members, [id.dad, id.ben]); // Ana out, Ben in, creator stays, admin not added
  no(t.mom, 'saveGroup', { id: g.id, name: 'Crew', members: [] }, /at least two/);
  assert.deepEqual(must(t.ana, 'state').groups, []);
  assert.equal(must(t.ana, 'state').pools.length, 1);
  assert.equal(must(t.ben, 'state').pools.length, 0);
  assert.equal(edit([id.ben, id.mom]).inIt, true);
  assert.equal(must(t.mom, 'state').pools.length, 0); // joining does not open bets already posted
  pool('dad', { groupId: g.id });
  assert.equal(must(t.mom, 'state').pools.length, 1);
  must(t.mom, 'deleteGroup', { id: g.id });
  assert.deepEqual(must(t.dad, 'state').groups, []);
});

test('challenge: matched points, loser confirms, nobody rules on their own', () => {
  const { f, t, id, must, no } = setup();
  const make = (a, b) => must(t[a], 'challenge', { opponentId: id[b], title: 'Snore', stake: 5 }).pools[0].id;
  f.mail.length = 0;
  const c = make('ben', 'dad');
  assert.equal(f.mail[0].to, 'dad@gmail.com'); assert.match(f.mail[0].subject, /Ben challenged you/);
  no(t.ben, 'challenge', { opponentId: id.dad, title: 'Again', stake: 5 }, /not answered/);
  no(t.ben, 'challenge', { opponentId: id.ben, title: 'x', stake: 5 }); no(t.ben, 'challenge', { opponentId: id.ana, title: 'x', stake: 0 });
  for (const who of ['ben', 'ana', 'mom']) no(t[who], 'answerChallenge', { poolId: c, accept: true });
  no(t.ben, 'claim', { poolId: c, won: true }); no(t.ben, 'settlePool', { poolId: c, outcome: 0 }); no(t.ana, 'pick', { poolId: c, option: 0, stake: 1 });
  must(t.dad, 'answerChallenge', { poolId: c, accept: true });
  no(t.dad, 'answerChallenge', { poolId: c, accept: false });
  no(t.ben, 'voidPool', { poolId: c }, /You are in this/); no(t.ben, 'settlePool', { poolId: c, outcome: 0 }, /You are in this/);
  no(t.dad, 'voidPool', { poolId: c });
  assert.equal(must(t.ben, 'claim', { poolId: c, won: true }).pools[0].status, 'closed');
  no(t.ana, 'claim', { poolId: c, won: false });
  const s = must(t.dad, 'claim', { poolId: c, won: false });
  assert.deepEqual(s.standings.map(x => [x.id, x.net]), [[id.ben, 5], [id.dad, -5]]);
  assert.deepEqual(f.mail.map(m => m.to), ['dad@gmail.com', 'ben@gmail.com', 'dad@gmail.com']);

  // Declined and taken back: no points, and an admin cannot settle what was never on.
  const d = make('ben', 'dad'); must(t.dad, 'answerChallenge', { poolId: d, accept: false });
  no(t.mom, 'settlePool', { poolId: d, outcome: 0 }, /never accepted/);
  must(t.ben, 'voidPool', { poolId: make('ben', 'dad') });
  // An admin decides a dispute, but not one of their own.
  const e = make('ben', 'dad'); must(t.dad, 'answerChallenge', { poolId: e, accept: true });
  must(t.dad, 'claim', { poolId: e, won: true }); must(t.ben, 'claim', { poolId: e, won: true });
  assert.equal(must(t.mom, 'settlePool', { poolId: e, outcome: 1 }).pools[0].status, 'settled');
  const m = make('mom', 'dad'); must(t.dad, 'answerChallenge', { poolId: m, accept: true });
  no(t.mom, 'settlePool', { poolId: m, outcome: 0 }, /You are in this/);
});

test('email: can be turned off, and a mail failure never loses the bet', () => {
  const { f, t, id, must } = setup();
  must(t.dad, 'saveProfile', { mail: { mine: 'off' } }); f.mail.length = 0;
  must(t.ben, 'challenge', { opponentId: id.dad, title: 'x', stake: 1 });
  assert.equal(f.mail.length, 0);
  f.mail.fail = true;
  const log = console.error; console.error = () => {};
  try { must(t.ben, 'challenge', { opponentId: id.ana, title: 'x', stake: 1 }); } finally { console.error = log; }
  assert.equal(must(t.ana, 'state').pools.length, 2);
});

test('Double Down: twice the points, once a week, hidden until the reveal', () => {
  const { f, t, id, must, no, pool, settle } = setup();
  const p = pool('mom'), q = pool('mom');
  no(t.dad, 'pick', { poolId: p, option: 0, stake: 0, doubled: true }, /at least 1/);
  assert.equal(must(t.dad, 'pick', { poolId: p, option: 0, stake: 5, doubled: true }).me.doubleReady, false);
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 4 });
  const seen = must(t.ana, 'state').pools.find(x => x.id === p);
  assert.equal(seen.pot, 9); assert.deepEqual(seen.picks[0], { memberId: id.dad });
  no(t.dad, 'pick', { poolId: q, option: 0, stake: 5, doubled: true }, /already used/);
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 6, doubled: true }); // changing the same pick is fine
  const s = settle(t.mom, { poolId: p, outcome: 1 });
  assert.equal(s.pools.find(x => x.id === p).pot, 16);
  assert.deepEqual(s.standings.map(x => x.net), [12, -12]);
  // A new week brings a new one; calling a bet off gives it back.
  f.books.b.getSheetByName('Picks').rows[1][5] = new Date(Date.now() - 7 * 864e5).toISOString();
  must(t.dad, 'pick', { poolId: q, option: 0, stake: 5, doubled: true });
  assert.equal(must(t.mom, 'voidPool', { poolId: q }).me.doubleReady, true);
  assert.equal(must(t.dad, 'state').me.doubleReady, true);
  assert.deepEqual(['2026-12-27', '2026-12-28', '2027-01-03'].map(f.ctx.weekOf_), ['2026-12-21', '2026-12-28', '2026-12-28']);
});

test('seasons: monthly, same for everyone, private bets excluded, corrections stay put', () => {
  const { f, t, id, must, pool, settle } = setup();
  const play = (extra) => { const p = pool('dad', extra); must(t.dad, 'pick', { poolId: p, option: 0, stake: 5 }); must(t.ana, 'pick', { poolId: p, option: 1, stake: 5 }); settle(t.dad, { poolId: p, outcome: 0 }); return p; };
  const old = play(), rows = f.books.b.getSheetByName('Pools').rows;
  rows[1][13] = '2020-03-15T12:00:00.000Z';
  play({ members: [id.ana] });
  let s = must(t.dad, 'state').season;
  assert.deepEqual(s.standings, []);
  assert.deepEqual(s.champions, [{ month: '2020-03', net: 5, ids: [id.dad] }]);
  assert.deepEqual(must(t.ben, 'state').season, s);
  s = must(t.mom, 'settlePool', { poolId: old, outcome: 1 }).season;
  assert.deepEqual(s.champions, [{ month: '2020-03', net: 5, ids: [id.ana] }]);
  play();
  assert.equal(must(t.ben, 'state').season.standings.length, 2);
});

test('result deadline: optional, flagged and emailed once, never cancels the bet', () => {
  const { f, t, id, must, no, pool, settle } = setup();
  const at = ms => new Date(Date.now() + ms).toISOString(), rows = f.books.b.getSheetByName('Pools').rows;
  f.ctx.setup(); assert.deepEqual(f.triggers, ['sendReminders']);
  no(t.dad, 'createPool', { title: 'x', options: ['a', 'b'], dueAt: at(-1) }, /future/);
  no(t.dad, 'createPool', { title: 'x', options: ['a', 'b'], dueAt: at(1000), closesAt: at(9000) }, /before voting closes/);
  pool('dad');
  const p = pool('dad', { dueAt: at(60000) });
  must(t.ana, 'pick', { poolId: p, option: 0, stake: 5 }); must(t.dad, 'pick', { poolId: p, option: 1, stake: 5 });
  f.ctx.sendReminders(); assert.equal(f.mail.length, 0);
  assert.equal(must(t.ana, 'state').pools[0].overdue, false);
  rows[2][17] = at(-1);
  assert.equal(must(t.ana, 'state').pools[0].overdue, true);
  f.ctx.sendReminders(); f.ctx.sendReminders();
  assert.deepEqual(f.mail.map(m => m.to), ['dad@gmail.com']);
  const s = settle(t.dad, { poolId: p, outcome: 0 });
  assert.equal(s.pools[0].overdue, false); assert.equal(s.standings[0].net, 5);
  must(t.ben, 'challenge', { opponentId: id.dad, title: 'x', stake: 1, dueAt: at(60000) });
  rows[3][17] = at(-1); f.mail.length = 0;
  f.ctx.sendReminders(); assert.equal(f.mail.length, 0); // not accepted, so nothing is due
  must(t.dad, 'answerChallenge', { poolId: rows[3][0], accept: true }); f.mail.length = 0;
  f.ctx.sendReminders();
  assert.deepEqual(f.mail.map(m => m.to), ['ben@gmail.com', 'dad@gmail.com']);
});

test('invitations: admins send them, members suggest, joining clears the status', () => {
  const { f, t, id, must, no } = setup();
  const sue = { name: 'Sue', email: 'Sue@gmail.com', note: 'Come {link} play' };
  no(t.ben, 'addMember', sue, /admin/);
  let s = must(t.mom, 'addMember', sue);
  assert.equal(f.mail.length, 1);
  assert.equal(f.mail[0].to, 'sue@gmail.com'); assert.equal(f.mail[0].subject, 'mo.m invited you to Family Pool');
  assert.match(f.mail[0].body, /^Hi Sue,/); assert.match(f.mail[0].body, /Come \{link\} play\n\nTo join:\n1\. Open http:\/\/app\/exec\n/);
  const html = f.mail[0].html;
  assert.equal(f.mail[0].replyTo, 'mo.m@gmail.com');
  assert.match(html, /mo\.m invited you to Family Pool/); assert.match(html, /href="http:\/\/app\/exec"/); assert.match(html, /Come \{link\} play/);
  assert.equal(/\{(name|from|email|note)\}/.test(html), false);
  const evil = f.ctx.inviteHtml_({ name: '<img src=x>', from: '"><u>', email: 'a@b.c', link: 'http://x', note: '<script>' });
  assert.equal(/<img|<script|<u>/.test(evil), false);
  assert.equal(f.ctx.inviteHtml_({ name: 'a', from: 'b', email: 'c', link: 'd', note: '' }).includes('pre-wrap'), false);
  let row = s.members.find(m => m.name === 'Sue'); assert.ok(row.invitedAt);
  no(t.mom, 'resendInvite', { id: row.id }, /last hour/); no(t.ben, 'resendInvite', { id: row.id }, /admin/);
  assert.ok(f.signIn('sue@gmail.com').ok);
  assert.equal(must(t.mom, 'state').members.find(m => m.name === 'Sue').invitedAt, '');
  no(t.mom, 'resendInvite', { id: row.id }, /already joined/);

  f.mail.length = 0;
  s = must(t.ben, 'suggestMember', { name: 'Max', email: 'max@gmail.com' });
  assert.deepEqual(f.mail.map(m => m.to), ['mo.m@gmail.com']); // the admin, not Max
  const max = s.members.find(m => m.name === 'Max').id;
  assert.equal(f.signIn('max@gmail.com').ok, false);
  assert.equal(must(t.dad, 'state').members.some(m => m.id === max), false);
  no(t.ben, 'answerSuggestion', { id: max, accept: true }, /admin/); no(t.mom, 'updateMember', { id: max, active: true });
  must(t.mom, 'answerSuggestion', { id: max, accept: true });
  assert.equal(f.mail[1].to, 'max@gmail.com'); assert.ok(f.signIn('max@gmail.com').ok);
  s = must(t.ben, 'suggestMember', { name: 'Zed', email: 'zed@gmail.com' }); f.mail.length = 0;
  must(t.mom, 'answerSuggestion', { id: s.members.find(m => m.name === 'Zed').id, accept: false });
  assert.equal(f.mail.length, 0); assert.equal(must(t.ben, 'state').members.some(m => m.name === 'Zed'), false);
});

test('email frequency: right away, daily, weekly, never', () => {
  const { f, t, id, must, no, pool, settle } = setup();
  no(t.dad, 'saveProfile', { mail: { fresh: 'hourly' } });
  must(t.ana, 'saveProfile', { mail: { fresh: 'now', results: 'now' } });
  must(t.ben, 'saveProfile', { mail: { fresh: 'week', results: 'off' } });
  const p = pool('mom', { title: 'Snow?' });
  assert.deepEqual(f.mail.map(m => [m.to, m.subject]), [['ana@gmail.com', 'New bet: Snow?']]);
  f.mail.length = 0; pool('mom', { title: 'Private', members: [id.dad] }); assert.equal(f.mail.length, 0);
  const run = (day, email) => {
    const R = n => f.ctx.read_(n), m = R('Members').find(x => x.email === email);
    return f.ctx.digest_(m, { day: true, week: f.ctx.weekOf_(day) === day }, R('Members'), R('Pools'), R('Picks'), Date.parse(day + 'T14:00:00Z')).text;
  };
  const rows = f.books.b.getSheetByName('Pools').rows;
  rows[1][7] = rows[2][7] = '2026-12-30T12:00:00.000Z'; // a Wednesday
  assert.match(run('2026-12-31', 'dad@gmail.com'), /New bets to vote on\n- Snow\? \(from mo\.m\)\n- Private/);
  assert.equal(run('2027-01-01', 'dad@gmail.com'), '');
  assert.equal(run('2026-12-31', 'ben@gmail.com'), '');
  assert.equal(run('2027-01-04', 'ben@gmail.com'), 'New bets to vote on\n- Snow? (from mo.m)'); // Monday, without the private bet
  must(t.ana, 'pick', { poolId: p, option: 0, stake: 5 }); must(t.dad, 'pick', { poolId: p, option: 1, stake: 5 });
  settle(t.mom, { poolId: p, outcome: 0 });
  assert.deepEqual(f.mail.map(m => [m.to, m.subject]), [['ana@gmail.com', 'Result: Snow?']]); assert.match(f.mail[0].body, /You won 5/);
  rows[1][13] = '2026-12-30T12:00:00.000Z';
  assert.match(run('2026-12-31', 'dad@gmail.com'), /Results\n- Snow\? Yes\. You lost 5\./);
  // The daily run sends at most once a day.
  rows[2][7] = new Date(Date.now() - 864e5).toISOString(); f.mail.length = 0;
  f.ctx.sendReminders(); f.ctx.sendReminders();
  assert.deepEqual(f.mail.map(m => m.to), ['dad@gmail.com']);
});

test('deleting a profile erases the person but not other people\'s points', () => {
  const { f, t, id, must, no, pool, settle } = setup();
  no(t.mom, 'leave', { confirm: 'delete' }, /only admin/); no(t.dad, 'leave', { confirm: 'yes' }, /Type delete/);
  const done = pool('dad'); must(t.dad, 'pick', { poolId: done, option: 0, stake: 5 }); must(t.ana, 'pick', { poolId: done, option: 1, stake: 5 });
  settle(t.dad, { poolId: done, outcome: 1 });
  const open = pool('dad', { showPicks: true }); must(t.dad, 'pick', { poolId: open, option: 0, stake: 5 }); must(t.ana, 'pick', { poolId: open, option: 1, stake: 5 });
  const priv = pool('dad', { members: [id.ben] });
  must(t.dad, 'saveGroup', { name: 'Trio', members: [id.ana, id.ben] }); must(t.dad, 'saveGroup', { name: 'Duo', members: [id.ana] });
  const c = must(t.dad, 'challenge', { opponentId: id.ben, title: 'x', stake: 2 }).pools[0].id; must(t.ben, 'answerChallenge', { poolId: c, accept: true });
  assert.deepEqual(must(t.dad, 'leave', { confirm: 'Delete' }), { left: true });
  no(t.dad, 'state'); assert.equal(f.signIn('dad@gmail.com').ok, false);
  const s = must(t.ben, 'state'), by = i => s.pools.find(x => x.id === i);
  assert.equal(s.standings.find(x => x.id === id.ana).net, 5);
  assert.equal(s.members.find(m => m.id === id.dad).name, 'Former member');
  assert.equal(by(open).creatorId, id.mom); assert.deepEqual(by(open).picks.map(k => k.memberId), [id.ana]);
  assert.equal(by(priv).creatorId, id.ben); assert.equal(by(c).status, 'void');
  assert.deepEqual(s.groups.map(g => [g.name, g.creatorId, g.members.length]), [['Trio', id.ana, 2]]);
  assert.deepEqual(must(t.ana, 'state').groups.map(g => g.name), ['Trio']);
  const all = ['Members', 'Pools', 'Groups', 'Picks', 'Summary'].map(n => JSON.stringify(f.books.b.getSheetByName(n).rows)).join();
  assert.equal(/dad@gmail|Dad/.test(all), false);
  must(t.mom, 'addMember', { name: 'Dad', email: 'dad@gmail.com' }); assert.ok(f.signIn('dad@gmail.com').ok);
});

test('upgrade: rows saved by the live version still load, and emails-off is respected', () => {
  const { f, t, id, must, no } = setup();
  const sheet = f.books.b.getSheetByName('Members');
  sheet.rows.forEach((r, i) => { r.length = 6; if (i === 2) r[5] = 'true'; });
  const s = must(t.dad, 'state');
  assert.deepEqual(s.me.mail, { mine: 'off', fresh: 'off', results: 'off' });
  assert.deepEqual(must(t.ana, 'state').me.mail, { mine: 'off', fresh: 'off', results: 'off' });
  assert.equal(must(t.mom, 'state').members.some(m => m.invitedAt || m.pending || m.left), false);
  f.ctx.setup(); assert.equal(sheet.rows[0].length, 16);
  must(t.mom, 'updateMember', { id: id.ana, admin: true }); must(t.ana, 'updateMember', { id: id.ben, name: 'Benny' });
  no(t.mom, 'updateMember', { id: id.mom, admin: false });
});

test('emails start at never; once turned on, each waiting item comes once, with a Monday summary', () => {
  const { f, t, id, must, pool } = setup();
  must(t.mom, 'addMember', { name: 'Sue', email: 'sue@gmail.com', invite: false });
  const sue = f.signIn('sue@gmail.com').data, tk = sue.token;
  assert.deepEqual(sue.state.me.mail, { mine: 'off', fresh: 'off', results: 'off' });
  f.mail.length = 0;
  const c = must(t.ben, 'challenge', { opponentId: sue.state.me.id, title: 'Duel', stake: 1 }).pools[0].id;
  pool('mom', { title: 'Snow?' });
  assert.equal(f.mail.some(m => m.to === 'sue@gmail.com'), false);
  f.books.b.getSheetByName('Pools').rows[2][7] = '2026-12-31T12:00:00.000Z';
  const run = day => { f.props.LAST_DIGEST = ''; f.mail.length = 0; f.ctx.outbox.length = 0; f.ctx.sendDigests_(Date.parse(day + 'T14:00:00Z')); f.ctx.sendOutbox_(); return (f.mail.find(m => m.to === 'sue@gmail.com') || { body: '' }).body.split('\n\nOpen')[0]; };
  assert.equal(run('2027-01-01'), ''); assert.equal(run('2027-01-04'), ''); // never means never
  must(tk, 'saveProfile', { mail: { mine: 'day', fresh: 'week', results: 'week' } });
  assert.equal(run('2027-01-01'), 'Waiting on you\n- mo.m'.replace('mo.m', 'Ben challenged you: Duel'));
  assert.equal(run('2027-01-02'), ''); // still unanswered, but not repeated
  assert.equal(run('2027-01-04'), 'New bets to vote on\n- Snow? (from mo.m)'); // Monday
  must(tk, 'answerChallenge', { poolId: c, accept: true }); must(t.ben, 'claim', { poolId: c, won: true });
  assert.match(run('2027-01-05'), /Ben says they won: Duel/); assert.equal(run('2027-01-06'), '');
  // Suggestions reach admins on a daily setting too.
  must(t.mom, 'saveProfile', { mail: { mine: 'day' } }); must(t.dad, 'suggestMember', { name: 'Max', email: 'max@gmail.com' });
  run('2027-01-07'); assert.match(f.mail.find(m => m.to === 'mo.m@gmail.com').body, /Approve or decline Max, suggested by Dad/);
});

test('nobody can make themselves an admin', () => {
  const { t, id, must, no } = setup();
  const sneaky = { id: id.ben, name: 'Ben', email: 'ben@gmail.com', admin: true, mail: { admin: 'now' }, member: { admin: true } };
  must(t.ben, 'saveProfile', sneaky);
  no(t.ben, 'updateMember', sneaky, /admin/); no(t.ben, 'addMember', { name: 'Alt', email: 'alt@gmail.com', admin: true }, /admin/);
  const s = must(t.ben, 'suggestMember', { name: 'Alt', email: 'alt@gmail.com', admin: true });
  must(t.mom, 'answerSuggestion', { id: s.members.find(m => m.name === 'Alt').id, accept: true, admin: true });
  assert.deepEqual(must(t.mom, 'state').members.filter(m => m.admin).map(m => m.id), [id.mom]);
  assert.equal(must(t.ben, 'state').me.admin, false);
});

test('25 points is the most on any bet or challenge, and earlier bigger votes still count', () => {
  const { f, t, id, must, no, pool, settle } = setup();
  const p = pool('mom');
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 25 }); no(t.dad, 'pick', { poolId: p, option: 0, stake: 26 }, /0 to 25/);
  no(t.mom, 'createPool', { title: 'x', options: ['a', 'b'], maxStake: 50 }, /0 to 25/);
  no(t.dad, 'challenge', { opponentId: id.ben, title: 'x', stake: 26 }, /0 to 25/);
  const rows = f.books.b.getSheetByName('Picks').rows; rows[1][3] = 60; // voted under the old limit
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 5 });
  const s = settle(t.mom, { poolId: p, outcome: 1 });
  assert.equal((s && s.standings ? s : must(t.mom, 'state')).standings.find(x => x.id === id.ana).net, 60);
});

test('admins hear once when someone they added joins', () => {
  const { f, t, id, must, no, pool } = setup();
  must(t.mom, 'updateMember', { id: id.dad, admin: true });
  assert.equal(must(t.dad, 'state').me.mail.joined, 'now'); assert.equal('joined' in must(t.ana, 'state').me.mail, false);
  pool('ana'); pool('ana', { members: [id.ben] }); // the private one must not be counted
  must(t.mom, 'addMember', { name: 'Sue', email: 'sue@gmail.com' }); f.mail.length = 0;
  assert.ok(f.signIn('sue@gmail.com').ok);
  assert.deepEqual(f.mail.map(m => [m.to, m.subject]).sort(), [['dad@gmail.com', 'Sue joined Family Pool'], ['mo.m@gmail.com', 'Sue joined Family Pool']]);
  const to = who => f.mail.find(m => m.to === who + '@gmail.com');
  assert.match(to('mo.m').body, /^Sue \(sue@gmail\.com\) just signed in for the first time\. You added them\./); assert.match(to('dad').html, />mo\.m added them, and they just signed in/);
  assert.match(to('dad').body, /That makes 5 of you in the pool, with 1 open bet to vote on\./); assert.match(to('dad').html, />Sue is in!</);
  assert.equal(/\{\w+\}/.test(to('dad').html), false);
  assert.equal(/<img|<u>/.test(f.ctx.joinedHtml_({ name: '<img src=x>', email: '"><u>', by: '<u>', link: 'x', people: 1, bets: 0 })), false);
  f.mail.length = 0; assert.ok(f.signIn('sue@gmail.com').ok); assert.equal(f.mail.length, 0);
  must(t.dad, 'saveProfile', { mail: { joined: 'off' } }); must(t.mom, 'saveProfile', { mail: { joined: 'day' } });
  must(t.mom, 'addMember', { name: 'Max', email: 'max@gmail.com', invite: false }); f.mail.length = 0;
  f.mail.fail = true; assert.ok(f.signIn('max@gmail.com').ok); f.mail.fail = false; assert.equal(f.mail.length, 0);
  const R = n => f.ctx.read_(n), mom = R('Members').find(m => m.id === id.mom);
  assert.match(f.ctx.digest_(mom, { day: true }, R('Members'), R('Pools'), R('Picks'), Date.now() + 864e5).text, /New in the pool\n(- .*\n)*- Max joined/);
  // Someone already in from before invitations existed is not announced.
  must(t.mom, 'saveProfile', { mail: { joined: 'now' } });
  const row = f.books.b.getSheetByName('Members').rows.find(r => r[0] === id.ben); row[6] = row[7] = row[8] = '';
  assert.ok(f.signIn('ben@gmail.com').ok); assert.equal(f.mail.length, 0);
});

test('the poster can add people to an open group bet, and nobody else can', () => {
  const { f, t, id, must, no, pool } = setup();
  const p = pool('dad', { members: [id.ana] }), sees = who => must(t[who], 'state').pools.some(x => x.id === p);
  must(t.ana, 'pick', { poolId: p, option: 0, stake: 3 }); must(t.ben, 'saveProfile', { mail: { fresh: 'now' } });
  no(t.ana, 'addPeople', { poolId: p, members: [id.ben] }, /Only the person/); no(t.mom, 'addPeople', { poolId: p, members: [id.mom] }); no(t.ben, 'addPeople', { poolId: p, members: [id.ben] });
  no(t.dad, 'addPeople', { poolId: p, members: [] }, /at least one/); no(t.dad, 'addPeople', { poolId: p, members: [id.ana, 'nobody', '*'] }, /at least one/); no(t.dad, 'addPeople', { poolId: p, members: '*' }, /at least one/);
  assert.equal(sees('ben'), false); f.mail.length = 0;
  must(t.dad, 'addPeople', { poolId: p, members: [id.ben, id.ana, id.ben] });
  assert.deepEqual(f.mail.map(m => [m.to, m.subject]), [['ben@gmail.com', 'Dad added you to a bet: Rain?']]);
  const seen = must(t.ben, 'state').pools.find(x => x.id === p);
  assert.deepEqual(seen.audience.slice().sort(), [id.dad, id.ana, id.ben].sort()); assert.deepEqual(seen.picks, [{ memberId: id.ana }]); // Ana's vote stays secret
  assert.equal(sees('mom'), false); must(t.ben, 'pick', { poolId: p, option: 1, stake: 3 });
  must(t.dad, 'closePool', { poolId: p }); no(t.dad, 'addPeople', { poolId: p, members: [id.mom] }, /Voting has ended/);
  no(t.mom, 'addPeople', { poolId: pool('mom'), members: [id.ben] }, /already see/);
  // Someone who joins later sees earlier bets for everyone.
  const open = pool('dad'); must(t.mom, 'addMember', { name: 'Sue', email: 'sue@gmail.com', invite: false });
  const sue = f.signIn('sue@gmail.com').data; assert.deepEqual(sue.state.pools.filter(x => x.status === 'open').map(x => x.id).includes(open), true);
  assert.equal(sue.state.pools.some(x => x.id === p), false); must(sue.token, 'pick', { poolId: open, option: 0, stake: 1 });
});

test('every email is designed, has a plain version, and escapes what people typed', () => {
  const { f, t, id, must, pool, settle } = setup(), bad = '<img src=x> {link}';
  must(t.mom, 'saveProfile', { mail: { mine: 'now', fresh: 'now', results: 'now' } }); must(t.dad, 'saveProfile', { mail: { mine: 'now', fresh: 'now', results: 'now' } });
  f.mail.length = 0;
  const p = pool('dad', { title: bad, options: [bad + '1', 'No'], members: [id.ana] }); must(t.dad, 'addPeople', { poolId: p, members: [id.mom] });
  must(t.mom, 'pick', { poolId: p, option: 0, stake: 5 }); must(t.ana, 'pick', { poolId: p, option: 1, stake: 5 }); settle(t.dad, { poolId: p, outcome: 0 });
  const duel = yes => { const c = must(t.dad, 'challenge', { opponentId: id.mom, title: bad, stake: 1 }).pools[0].id; must(t.mom, 'answerChallenge', { poolId: c, accept: yes }); return c; };
  duel(false); must(t.dad, 'claim', { poolId: duel(true), won: true });
  must(t.ben, 'suggestMember', { name: bad, email: 'zed@gmail.com' }); pool('dad', { title: bad });
  const over = pool('dad', { title: bad, dueAt: new Date(Date.now() + 60000).toISOString() }); f.books.b.getSheetByName('Pools').rows.find(r => r[0] === over)[17] = '2020-01-01T00:00:00.000Z';
  f.ctx.sendReminders();
  must(t.mom, 'saveProfile', { mail: { mine: 'day' } }); f.books.b.getSheetByName('Members').rows.find(r => r[1] === 'mo.m')[14] = ''; f.props.LAST_DIGEST = ''; f.ctx.sendReminders();
  const subjects = f.mail.map(m => m.subject).join('|');
  for (const s of ['added you to a bet', 'Result:', 'challenged you', 'declined your challenge', 'accepted your challenge', 'says they won', 'wants to invite', 'New bet:', 'overdue', 'Family Pool update']) assert.ok(subjects.includes(s), s + ' missing from ' + subjects);
  for (const m of f.mail) {
    assert.match(m.html, /^<table/, m.subject); assert.match(m.html, /href="http:\/\/app\/exec"/, m.subject);
    assert.equal(/<img|undefined|\[object|NaN/.test(m.html), false, m.subject); assert.ok(m.body.split('\n\nOpen Family Pool')[0].length > 5, m.subject); assert.equal(/undefined|null/.test(m.body), false, m.subject);
  }
  assert.match(f.mail.find(m => m.to === 'mo.m@gmail.com' && /Result/.test(m.subject)).html, />You won!<[^]*>\+5</);
});
