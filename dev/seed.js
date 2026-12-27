// Made-up family used by the preview and the mockup. Self-contained: mockup.js copies its source into the page.
module.exports = function seed(call, signIn, poolRows) {
  const go = (t, a, i) => { const r = call(t, a, i); if (!r.ok) throw new Error(a + ': ' + r.error); return r.data; };
  const t = { mom: signIn('mom@example.com').data.token }, id = { mom: go(t.mom, 'state').me.id };
  go(t.mom, 'updateMember', { id: id.mom, name: 'Mom' });
  for (const n of ['Dad', 'Ana', 'Ben', 'Grandpa']) {
    const k = n.toLowerCase();
    go(t.mom, 'addMember', { name: n, email: k + '@example.com', invite: false });
    t[k] = signIn(k + '@example.com').data.token;
    id[k] = go(t[k], 'state').me.id;
  }
  go(t.mom, 'addMember', { name: 'Aunt Sue', email: 'sue@example.com' });
  go(t.ben, 'suggestMember', { name: 'Cousin Max', email: 'max@example.com' });
  // picks: { who: [option, points, doubled] }
  const bet = (who, pool, picks, outcome) => {
    const poolId = go(t[who], 'createPool', pool).pools[0].id;
    for (const k in picks) go(t[k], 'pick', { poolId, option: picks[k][0], stake: picks[k][1], doubled: !!picks[k][2] });
    if (outcome === undefined) return;
    go(t[who], 'closePool', { poolId });
    go(t[who], 'settlePool', { poolId, outcome });
  };
  const duel = (a, b, title, stake, accept) => {
    const poolId = go(t[a], 'challenge', { opponentId: id[b], title, stake }).pools[0].id;
    if (accept) go(t[b], 'answerChallenge', { poolId, accept });
    return poolId;
  };
  // Moves everything settled so far into the middle of an earlier month.
  const backdate = months => poolRows.slice(1).forEach(r => {
    if (r[13]) { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() - months); r[13] = d.toISOString(); }
  });
  const inDays = d => new Date(Date.now() + d * 864e5).toISOString();
  bet('mom', { title: 'Will the pumpkin pie survive until dessert?', options: ['Yes', 'No'] },
    { mom: [0, 4], dad: [1, 6], ana: [0, 3], ben: [0, 2], grandpa: [1, 2] }, 1);
  backdate(1);
  bet('ben', { title: 'Who falls asleep first during the movie?', options: ['Dad', 'Grandpa', 'Mom'] },
    { ben: [1, 3], ana: [1, 2], dad: [2, 4], mom: [0, 5], grandpa: [0, 2] }, 0);
  bet('dad', { title: 'Does the turkey come out on time?', options: ['On time', 'Late', 'We order pizza'] },
    { dad: [0, 5], mom: [1, 3], ana: [2, 2], ben: [1, 5, true], grandpa: [1, 0] }, 1);
  go(t.ana, 'claim', { poolId: duel('ana', 'grandpa', 'Grandpa will ask for the wifi password again', 3, true), won: true });
  go(t.grandpa, 'claim', { poolId: duel('grandpa', 'dad', 'Dad will burn the first pancake', 5, true), won: true });
  duel('ben', 'mom', 'Mom will hum along to the first song on the radio', 5);
  bet('mom', { title: 'Do the neighbors take their lights down this week?', options: ['Yes', 'No'], dueAt: inDays(1) },
    { mom: [1, 2], dad: [0, 4], grandpa: [1, 3] });
  go(t.mom, 'closePool', { poolId: poolRows[poolRows.length - 1][0] });
  poolRows[poolRows.length - 1][17] = inDays(-1); // now overdue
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
