const test = require('node:test'), assert = require('node:assert/strict');
const { family } = require('./fake-google');

function setup() {
  const f = family('mo.m@gmail.com');
  const mom = f.signIn('mom@gmail.com').data.token;
  const must = (t, a, i) => { const r = f.call(t, a, i); assert.ok(r.ok, r.error); return r.data; };
  const no = (t, a, i, re) => { const r = f.call(t, a, i); assert.equal(r.ok, false, a + ' should fail'); if (re) assert.match(r.error, re); return r; };
  for (const n of ['Dad', 'Ana', 'Ben']) must(mom, 'addMember', { name: n, email: n.toLowerCase() + '@gmail.com' });
  const t = { mom }, id = {};
  for (const n of ['dad', 'ana', 'ben']) t[n] = f.signIn(n + '@gmail.com').data.token;
  for (const n in t) id[n] = must(t[n], 'state').me.id;
  const pool = (who, extra) => must(t[who], 'createPool', { title: 'Rain?', options: ['Yes', 'No'], ...extra }).pools[0].id;
  return { f, t, id, must, no, pool };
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
  assert.deepEqual(Object.keys(f.ctx).filter(k => typeof f.ctx[k] === 'function' && !k.endsWith('_')).sort(), ['api', 'doGet', 'setup']);
  assert.equal(f.ctx.setup(), undefined);
});

test('payout is proportional, conserved to the cent, and visible in tabs', () => {
  const { t, id, must, no, pool } = setup();
  const p = pool('mom');
  must(t.mom, 'pick', { poolId: p, option: 0, stake: 10 });
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 20 });
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 10 });
  must(t.ben, 'pick', { poolId: p, option: 1, stake: 5 });
  must(t.ben, 'pick', { poolId: p, option: 0, stake: 0 }); // changed their mind, vote only
  const s = must(t.mom, 'settlePool', { poolId: p, outcome: 0 });
  const net = Object.fromEntries(s.standings.map(x => [x.id, x.net]));
  assert.deepEqual(net, { [id.mom]: 333, [id.dad]: 667, [id.ana]: -1000, [id.ben]: 0 });
  assert.deepEqual(must(t.ana, 'state').tabs, [{ memberId: id.mom, cents: -333 }, { memberId: id.dad, cents: -667 }]);
  no(t.ana, 'markPaid', { memberId: id.mom, cents: 333 });
  no(t.mom, 'markPaid', { memberId: id.ana, cents: 1 }, /changed/);
  assert.deepEqual(must(t.mom, 'markPaid', { memberId: id.ana, cents: 333 }).tabs, []);
  assert.equal(must(t.ana, 'state').tabs.length, 1);
});

test('no winner, no opponent, or void: nobody owes', () => {
  const { t, must, pool } = setup();
  const a = pool('mom'); must(t.dad, 'pick', { poolId: a, option: 0, stake: 9 });
  assert.deepEqual(must(t.mom, 'settlePool', { poolId: a, outcome: 1 }).tabs, []);
  must(t.mom, 'settlePool', { poolId: a, outcome: 0 });
  assert.deepEqual(must(t.dad, 'state').tabs, []);
  const b = pool('mom');
  must(t.dad, 'pick', { poolId: b, option: 0, stake: 9 }); must(t.ana, 'pick', { poolId: b, option: 1, stake: 9 });
  must(t.mom, 'voidPool', { poolId: b });
  assert.deepEqual(must(t.dad, 'state').tabs, []);
});

test('subgroup pools are invisible and untouchable outside the group, admin included', () => {
  const { t, id, must, no, pool } = setup();
  const g = must(t.dad, 'saveGroup', { name: 'Surprise', members: [id.ana] }).groups[0];
  const p = pool('dad', { groupId: g.id });
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 5 });
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 5 });
  for (const who of ['mom', 'ben']) {
    no(t[who], 'pick', { poolId: p, option: 0, stake: 1 }, /does not exist/);
    no(t[who], 'settlePool', { poolId: p, outcome: 0 }, /does not exist/);
    no(t[who], 'createPool', { title: 'x', options: ['a', 'b'], groupId: g.id });
  }
  must(t.dad, 'settlePool', { poolId: p, outcome: 0 });
  const s = must(t.mom, 'state');
  assert.deepEqual([s.pools, s.groups, s.standings, s.tabs], [[], [], [], []]);
  no(t.ana, 'deleteGroup', { id: g.id });
  // Deleting the group does not change who is in an existing pool.
  must(t.dad, 'deleteGroup', { id: g.id });
  assert.equal(must(t.ana, 'state').pools.length, 1);
  pool('ben', { members: [id.ana] });
  assert.equal(must(t.dad, 'state').pools.length, 1);
});

test('closing, limits and permissions', () => {
  const { f, t, id, must, no, pool } = setup();
  const p = pool('dad', { maxStake: 5, closesAt: new Date(Date.now() + 60000).toISOString() });
  no(t.ana, 'pick', { poolId: p, option: 0, stake: 6 }, /limit/);
  for (const stake of [-1, 1.5, 'x', Infinity]) no(t.ana, 'pick', { poolId: p, option: 0, stake });
  for (const option of [2, -1, '0', 'length']) no(t.ana, 'pick', { poolId: p, option, stake: 1 });
  no(t.ana, 'closePool', { poolId: p }); no(t.ana, 'settlePool', { poolId: p, outcome: 0 });
  const pools = f.books.b.getSheetByName('Pools').rows;
  pools[1][8] = new Date(Date.now() - 1).toISOString();
  no(t.ana, 'pick', { poolId: p, option: 0, stake: 1 }, /closed/);
  assert.equal(must(t.ana, 'state').pools[0].status, 'closed');
  must(t.dad, 'settlePool', { poolId: p, outcome: 0 });
  no(t.dad, 'settlePool', { poolId: p, outcome: 1 }, /admin/);
  must(t.mom, 'settlePool', { poolId: p, outcome: 1 });
  const v = pool('dad', { maxStake: 0 });
  no(t.ana, 'pick', { poolId: v, option: 0, stake: 1 }, /votes only/);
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
  const { f, t, id, must, pool } = setup();
  const sheet = f.books.b.getSheetByName('Summary');
  const has = row => assert.ok(sheet.rows.some(r => row.every((v, i) => r[i] === v)), JSON.stringify(row) + ' missing');
  has(['Everyone is square']); has(['No bets yet']);
  const p = pool('dad', { title: '=SECRET()', members: [id.ana] });
  has(['=SECRET()', 'Hand-picked: Dad, Ana', 'Dad', 'Open', '', 'No votes yet']);
  must(t.dad, 'pick', { poolId: p, option: 0, stake: 5 });
  must(t.ana, 'pick', { poolId: p, option: 1, stake: 7 });
  must(t.dad, 'settlePool', { poolId: p, outcome: 0 });
  has(['Ana', 'Dad', 7]); has(['Dad', 7, 1, 1]); has(['Ana', -7, 0, 1]);
  has(['=SECRET()', 'Hand-picked: Dad, Ana', 'Dad', 'Settled by Dad', 'Yes', 'Ana', 'No', 7, -7]);
  must(t.dad, 'markPaid', { memberId: id.ana, cents: 700 });
  has(['Everyone is square']);
  assert.equal(must(t.mom, 'state').pools.length, 0);
  const log = console.error; console.error = () => {};
  sheet.clear = () => { throw new Error('boom'); };
  try { pool('mom'); } finally { console.error = log; }
  assert.equal(must(t.ben, 'state').pools.length, 1);
});
