// Loads the real .gs files into a sandbox with in-memory stand-ins for Google services.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

function load(dir, opts = {}) {
  const props = opts.props || {}, mail = [], triggers = [], books = {}, cache = {};
  // Like Sheets: a leading apostrophe means "text"; anything else may be coerced.
  const cell = v => {
    if (typeof v !== 'string') return v;
    if (v[0] === "'") return v.slice(1);
    if (v[0] === '=') return '#EVALUATED';
    return v !== '' && !isNaN(v) ? Number(v) : v;
  };
  const sheet = () => {
    const rows = [];
    return {
      rows, setFrozenRows() {},
      appendRow(r) { rows.push(r.map(cell)); },
      deleteRow(n) { rows.splice(n - 1, 1); },
      getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
      clear() { rows.length = 0; },
      getRange: (r, c, nr, nc) => {
        const fits = v => { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('Range size mismatch'); };
        return { setValues(v) { fits(v); v.forEach((x, i) => { rows[r - 1 + i] = x.map(cell); }); }, setFontWeights: fits };
      }
    };
  };
  const web = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const out = html => ({ html, setTitle() { return this; }, addMetaTag() { return this; } });
  const ctx = vm.createContext({
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty(k, v) { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put(k, v) { cache[k] = v; } }) },
    MailApp: { sendEmail(to, subject, body, options) { if (mail.fail) throw new Error('quota'); mail.push({ to, subject, body, html: options.htmlBody, replyTo: options.replyTo }); } },
    ScriptApp: {
      getService: () => ({ getUrl: () => 'http://app/exec' }),
      getProjectTriggers: () => triggers.map(n => ({ getHandlerFunction: () => n })),
      newTrigger: n => ({ timeBased() { return this; }, everyDays() { return this; }, atHour() { return this; }, create() { triggers.push(n); } })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Session: {
      getScriptTimeZone: () => 'UTC',
      getActiveUser: () => ({ getEmail: () => opts.visitor || '' }),
      getEffectiveUser: () => ({ getEmail: () => opts.owner || '' })
    },
    SpreadsheetApp: {
      flush() {},
      create() { const sheets = {}; books.b = { getId: () => 'b', getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet()) }; return books.b; },
      openById: id => books[id]
    },
    Utilities: {
      formatDate: (d, tz, f) => f === 'yyyy-MM-dd' ? d.toISOString().slice(0, 10) : d.toISOString(),
      getUuid: () => crypto.randomUUID(),
      base64EncodeWebSafe: web,
      base64DecodeWebSafe: s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
      newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString('utf8') }),
      computeHmacSha256Signature: (v, k) => crypto.createHmac('sha256', k).update(v).digest()
    },
    HtmlService: {
      createHtmlOutput: out,
      createTemplateFromFile: f => ({ evaluate() { return out(fs.readFileSync(path.join(dir, f + '.html'), 'utf8').replace('<?!= boot ?>', () => this.boot)); } })
    }
  });
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.gs'))) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { ctx, props, books, mail, triggers };
}

/** App plus a signIn(email) that goes through the real gate script. */
function family(owner) {
  const root = path.join(__dirname, '..');
  const app = load(path.join(root, 'app'), { owner });
  app.ctx.setup();
  const ticketFor = email => {
    const gate = load(path.join(root, 'gate'), { visitor: email, props: { AUTH_SECRET: app.props.AUTH_SECRET, APP_URL: 'http://app/' } });
    return decodeURIComponent(/ticket=([^"]+)/.exec(gate.ctx.doGet().html)[1]);
  };
  // The JSON round trip mirrors google.script.run, which only carries plain data.
  const call = (token, action, input) => JSON.parse(JSON.stringify(app.ctx.api(token, action, input)));
  const signIn = email => call('', 'signIn', { ticket: ticketFor(email) });
  return { ...app, ticketFor, call, signIn };
}
module.exports = { load, family };
