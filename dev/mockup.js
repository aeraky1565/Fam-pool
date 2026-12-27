// Builds one self-contained HTML page: node dev/mockup.js out.html
// The real app (server scripts included) runs in the browser on made-up data; nothing is saved.
const fs = require('fs'), path = require('path');
const app = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('Expected exactly one: ' + a); return s.replace(a, () => b); };

function google() {
  const props = {}, sheets = {}, cache = {};
  const cell = v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : v;
  const sheet = () => {
    const rows = [];
    return { rows, setFrozenRows() {}, clear() { rows.length = 0; }, appendRow(r) { rows.push(r.map(cell)); }, deleteRow(n) { rows.splice(n - 1, 1); },
      getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
      getRange: r => ({ setValues(v) { v.forEach((x, i) => { rows[r - 1 + i] = x.map(cell); }); }, setFontWeights() {} }) };
  };
  const book = { getId: () => 'mock', getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet()) };
  let n = 0;
  return {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty(k, v) { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put(k, v) { cache[k] = v; } }) },
    MailApp: { sendEmail(to, subject, body, options) { if (window.mockMail) window.mockMail(to, subject, body, options.htmlBody); } }, ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/your-link/exec' }), getProjectTriggers: () => [{ getHandlerFunction: () => 'sendReminders' }] }, poolRows: () => sheets.Pools.rows,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'mom@example.com' }), getScriptTimeZone: () => 'UTC' },
    SpreadsheetApp: { flush() {}, create: () => book, openById: () => book },
    // Not real security: there is nothing to protect in a mockup.
    Utilities: { getUuid: () => String(++n).padStart(32, '0').split('').reverse().join(''), formatDate: (d, tz, f) => f === 'yyyy-MM-dd' ? new Date(d).toISOString().slice(0, 10) : new Date(d).toISOString(), base64EncodeWebSafe: s => btoa(s), base64DecodeWebSafe: s => atob(s),
      newBlob: s => ({ getDataAsString: () => s }), computeHmacSha256Signature: () => 'mock' }
  };
}

function shell(api, ticketFor, seed, poolRows, digest) {
  const call = (...a) => JSON.parse(JSON.stringify(api(...a)));
  seed(call, email => call('', 'signIn', { ticket: ticketFor(email) }), poolRows());
  // Shows the full text of any email the real app would send.
  let sent = [];
  const note = document.getElementById('mock-note'), letter = document.getElementById('mock-letter'), see = document.getElementById('mock-see');
  const open = (title, body, html) => {
    const box = letter.querySelector('.letter');
    letter.querySelector('h3').textContent = title; box.textContent = body;
    if (html) { box.innerHTML = html; box.style.whiteSpace = 'normal'; box.style.padding = 0; } else box.removeAttribute('style');
    letter.showModal();
  };
  window.mockMail = (to, subject, body, html) => {
    sent.push({ to, subject, body, html });
    note.textContent = 'The real app would now email ' + sent.map(m => m.to).join(', ') + '.';
    see.hidden = false;
  };
  see.addEventListener('click', () => open(sent[0].subject, 'To: ' + sent[0].to + '\n\n' + sent[0].body, sent[0].html));
  document.getElementById('mock-digest').addEventListener('click', () => {
    const body = digest(who + '@example.com');
    open('Your Family Pool update', body ? body.text : 'Nothing to send: this person has emails off, or nothing is new.', body && body.html);
  });
  let who = 'mom';
  const run = (ok, bad) => ({ withSuccessHandler: f => run(f, bad), withFailureHandler: f => run(ok, f),
    api(token, action, input) {
      sent = [];
      if (action === 'signIn') input = { ticket: ticketFor(who + '@example.com') };
      setTimeout(() => ok(call(token, action, input)), 120);
    } });
  window.google = { script: { run: run() } };
  const pick = document.getElementById('mock-who');
  pick.addEventListener('change', () => { who = pick.value; window.mockRestart(); });
  document.addEventListener('click', e => { if (e.target.closest('a[href="#sign-in"]')) { e.preventDefault(); window.mockRestart(); } });
}

let html = app('Index.html');
const vars = re => re.exec(html)[1].replace('color-scheme: light dark;', '');
const light = vars(/^:root \{([\s\S]*?)\n\}/m), dark = vars(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\}/);
html = swap(html, '<head>', `<head>
<meta charset="utf-8">
<title>Family Pool mockup</title>
<meta name="claude:search" content="Clickable mockup of Family Pool, a private family betting app played for points. Switch between made-up family members, post bets, vote in secret, put points on it, Double Down, challenge each other and see monthly standings and groups. Info buttons explain each option. Includes email invitations and a profile page with email frequency and account deletion. Phone-style green page with numbered pool balls for each outcome.">
<meta name="viewport" content="width=device-width, initial-scale=1">`);
html = swap(html, '<base target="_top">\n', '');
html = swap(html, '</style>', `:root[data-theme=light] { color-scheme: light; ${light} }
:root[data-theme=dark] { color-scheme: dark; ${dark} }
.mock { background: var(--card); border-bottom: 1px solid var(--line); font-size: 14px; }
.mock .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 14px; padding-top: 8px; padding-bottom: 8px; }
.mock label { display: flex; align-items: center; gap: 8px; }
.mock select { width: auto; min-height: 44px; }
</style>`);
html = swap(html, '<header>', `<div class="mock"><div class="wrap"><span id="mock-note" role="status">Mockup with a made-up family. Nothing is saved.</span> <button class="btn small" id="mock-see" hidden>Read the email</button>
<button class="btn small" id="mock-digest">Sample Monday email</button>
<label for="mock-who">See it as <select id="mock-who"><option value="mom">Mom (admin)</option><option value="dad">Dad</option><option value="ana">Ana</option><option value="ben">Ben</option><option value="grandpa">Grandpa</option></select></label></div></div>
<dialog id="mock-letter" aria-label="Email"><form method="dialog"><h3></h3><div class="letter"></div><div class="actions"><button class="btn">Close</button></div></form></dialog>
<header>`);
html = swap(html, 'var BOOT = <?!= boot ?>;', `var BOOT = { ticket: 'mock', gateUrl: '#sign-in' };
(function () {
var fake = (${google})();
var PropertiesService = fake.PropertiesService, CacheService = fake.CacheService, LockService = fake.LockService,
  Session = fake.Session, SpreadsheetApp = fake.SpreadsheetApp, Utilities = fake.Utilities,
  MailApp = fake.MailApp, ScriptApp = fake.ScriptApp;
${['Logic.gs', 'Summary.gs', 'Code.gs'].map(app).join('\n')}
setup();
(${shell})(api, function (email) {
  return seal_({ use: 'ticket', email: email, exp: Date.now() + 60000, nonce: Utilities.getUuid() });
}, ${require('./seed')}, fake.poolRows, function (email) {
  const me = byEmail_(email);
  const d = me && digest_(me, { day: true, week: true }, read_('Members'), read_('Pools'), read_('Picks'), Date.now() + 86400000);
  return d && d.text ? { text: d.text, html: cardHtml_(CARDS.digest(d.sections), appUrl_()) } : null;
});
})();`);
html = swap(html, '  start();\n})();', `  window.mockRestart = function () {
    document.querySelectorAll('dialog').forEach(function (d) { d.close(); });
    drafts = {}; start();
  };
  start();
})();`);
fs.writeFileSync(process.argv[2] || 'mockup.html', html + (html.includes('</html>') ? '' : '</html>'));
