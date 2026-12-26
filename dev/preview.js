// Local preview: node dev/preview.js, then open http://localhost:8080
// Runs the real app and gate scripts on fake Google services. Data resets on restart.
const http = require('http');
const { family } = require('./fake-google');

const f = family('mom@example.com');
f.props.GATE_URL = '/gate';
require('./seed')(f.call, f.signIn, f.books.b.getSheetByName('Pools').rows);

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
      : ['mom', 'dad', 'ana', 'ben', 'grandpa', 'stranger'].map(n => `<p><a href="/gate?as=${n}">${n}</a></p>`).join('')));
  }
  if (url.pathname !== '/') { res.statusCode = 404; return res.end(); }
  res.end(f.ctx.doGet({ parameter: { ticket: url.searchParams.get('ticket') || '' } }).html.replace('<head>', () => '<head>' + head + shim));
}).listen(process.env.PORT || 8080, () => console.log('http://localhost:' + (process.env.PORT || 8080)));
