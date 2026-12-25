// Local preview: node dev/preview.js, then open http://localhost:8080
// Runs the real app and gate scripts on fake Google services. Data resets on restart.
const http = require('http');
const { family } = require('./fake-google');

const f = family('mom@example.com');
f.props.GATE_URL = '/gate';
f.props.UNIT = process.env.UNIT || 'pts';
const go = (t, a, i) => { const r = f.call(t, a, i); if (!r.ok) throw new Error(a + ': ' + r.error); return r.data; };
const t = { mom: f.signIn('mom@example.com').data.token };
go(t.mom, 'updateMember', { id: go(t.mom, 'state').me.id, name: 'Mom' });
for (const n of ['Dad', 'Ana', 'Ben']) go(t.mom, 'addMember', { name: n, email: n.toLowerCase() + '@example.com' });
const id = { mom: go(t.mom, 'state').me.id };
for (const n of ['dad', 'ana', 'ben']) { t[n] = f.signIn(n + '@example.com').data.token; id[n] = go(t[n], 'state').me.id; }
const post = (who, p) => go(t[who], 'createPool', p).pools[0].id;
const pick = (who, poolId, option, stake) => go(t[who], 'pick', { poolId, option, stake });
let p = post('dad', { title: 'Does the turkey come out on time?', options: ['On time', 'Late', 'We order pizza'] });
pick('dad', p, 0, 10); pick('mom', p, 1, 5); pick('ana', p, 2, 5); pick('ben', p, 1, 10);
go(t.dad, 'settlePool', { poolId: p, outcome: 1 });
go(t.dad, 'saveGroup', { name: 'Parents', members: [id.mom] });
p = post('dad', { title: 'Will Ben do the dishes without being asked?', options: ['Yes', 'No'], groupId: go(t.dad, 'state').groups[0].id, maxStake: 20 });
pick('dad', p, 1, 5);
p = post('ana', { title: 'Will it snow by Friday?', details: 'Has to stick to the ground.', options: ['Yes', 'No'], closesAt: new Date(Date.now() + 2 * 864e5).toISOString() });
pick('ana', p, 0, 5); pick('dad', p, 1, 10); pick('ben', p, 1, 0);

const shim = `<script>window.google={script:{run:(function mk(ok,bad){return{withSuccessHandler:f=>mk(f,bad),withFailureHandler:f=>mk(ok,f),
api:(...a)=>fetch('/api',{method:'POST',body:JSON.stringify(a)}).then(r=>r.json()).then(ok,bad)}})()}}</script>`;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api') {
    let body = '';
    req.on('data', c => body += c).on('end', () => res.end(JSON.stringify(f.call(...JSON.parse(body)))));
    return;
  }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  const head = '<meta name="viewport" content="width=device-width, initial-scale=1">';
  if (url.pathname === '/gate') {
    const as = url.searchParams.get('as');
    return res.end(head + (as ? `<a href="/?ticket=${encodeURIComponent(f.ticketFor(as + '@example.com'))}">Continue to Family Pool</a>`
      : ['mom', 'dad', 'ana', 'ben', 'stranger'].map(n => `<p><a href="/gate?as=${n}">${n}</a></p>`).join('')));
  }
  if (url.pathname !== '/') { res.statusCode = 404; return res.end(); }
  res.end(f.ctx.doGet({ parameter: { ticket: url.searchParams.get('ticket') || '' } }).html.replace('<head>', () => '<head>' + head + shim));
}).listen(process.env.PORT || 8080, () => console.log('http://localhost:' + (process.env.PORT || 8080)));
