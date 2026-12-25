// Made-up family used by the preview and the mockup. Self-contained: mockup.js copies its source into the page.
module.exports = function seed(call, signIn) {
  const go = (t, a, i) => { const r = call(t, a, i); if (!r.ok) throw new Error(a + ': ' + r.error); return r.data; };
  const t = { mom: signIn('mom@example.com').data.token }, id = { mom: go(t.mom, 'state').me.id };
  go(t.mom, 'updateMember', { id: id.mom, name: 'Mom' });
  for (const n of ['Dad', 'Ana', 'Ben', 'Grandpa']) {
    const k = n.toLowerCase();
    go(t.mom, 'addMember', { name: n, email: k + '@example.com' });
    t[k] = signIn(k + '@example.com').data.token;
    id[k] = go(t[k], 'state').me.id;
  }
  // picks: { who: [option, points] }
  const bet = (who, pool, picks, outcome) => {
    const poolId = go(t[who], 'createPool', pool).pools[0].id;
    for (const k in picks) go(t[k], 'pick', { poolId, option: picks[k][0], stake: picks[k][1] });
    if (outcome === undefined) return;
    go(t[who], 'closePool', { poolId });
    go(t[who], 'settlePool', { poolId, outcome });
  };
  const inDays = d => new Date(Date.now() + d * 864e5).toISOString();
  bet('ben', { title: 'Who falls asleep first during the movie?', options: ['Dad', 'Grandpa', 'Mom'] },
    { ben: [1, 3], ana: [1, 2], dad: [2, 4], mom: [0, 5], grandpa: [0, 2] }, 0);
  bet('dad', { title: 'Does the turkey come out on time?', options: ['On time', 'Late', 'We order pizza'] },
    { dad: [0, 5], mom: [1, 3], ana: [2, 2], ben: [1, 5], grandpa: [1, 0] }, 1);
  go(t.dad, 'saveGroup', { name: 'Parents', members: [id.mom] });
  go(t.ana, 'saveGroup', { name: 'Kids', members: [id.ben] });
  bet('dad', { title: 'Will Ben do the dishes without being asked?', options: ['Yes', 'No'], maxStake: 10,
    groupId: go(t.dad, 'state').groups[0].id }, { dad: [1, 5] });
  bet('ana', { title: 'Does Dad tell the fishing story again tonight?', options: ['Yes', 'Twice', 'No'],
    groupId: go(t.ana, 'state').groups[0].id }, { ana: [1, 4] });
  bet('grandpa', { title: 'How many times will the smoke alarm go off this month?', options: ['Never', 'Once', 'Twice or more'], closesAt: inDays(6), showPicks: true },
    { grandpa: [2, 5], ben: [1, 2], mom: [0, 3] });
  bet('ana', { title: 'Will it snow by Friday?', details: 'Has to stick to the ground.', options: ['Yes', 'No'], closesAt: inDays(2) },
    { ana: [0, 3], dad: [1, 5], ben: [1, 0] });
};
