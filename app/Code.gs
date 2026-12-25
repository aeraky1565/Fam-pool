/**
 * Family Pool main app. Runs as the OWNER, so only the owner needs access to
 * the spreadsheet. Every request carries a signed session token.
 *
 * Functions ending in "_" cannot be called from the browser. Keep it that way:
 * anything without the underscore is a public endpoint.
 */
var TABLES = {
  Members: ['id', 'name', 'email', 'admin', 'active'],
  Groups: ['id', 'name', 'creatorId', 'members'],
  Pools: ['id', 'title', 'details', 'options', 'audience', 'audienceName', 'creatorId', 'createdAt',
    'closesAt', 'maxStake', 'status', 'outcome', 'settledBy', 'settledAt'],
  Picks: ['poolId', 'memberId', 'option', 'stake', 'at'],
  Payments: ['id', 'from', 'to', 'cents', 'at']
};
var NUMBERS = { option: 1, stake: 1, cents: 1, outcome: 1, maxStake: 1 };
var BOOLEANS = { admin: 1, active: 1 };
var LISTS = { members: 1, options: 1, audience: 1 };
var SESSION_DAYS = 30;
var STAKE_LIMIT = 100000; // whole units

/** Run once from the editor. Safe to run again. */
function setup() {
  withLock_(function () {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('AUTH_SECRET')) {
      props.setProperty('AUTH_SECRET', Utilities.getUuid() + Utilities.getUuid());
    }
    if (!props.getProperty('SHEET_ID')) {
      props.setProperty('SHEET_ID', SpreadsheetApp.create('Family Pool data').getId());
    }
    var ss = book_();
    Object.keys(TABLES).forEach(function (name) {
      if (ss.getSheetByName(name)) return;
      var sheet = ss.insertSheet(name);
      sheet.appendRow(TABLES[name]);
      sheet.setFrozenRows(1);
    });
    if (!read_('Members').length) {
      var email = Session.getEffectiveUser().getEmail();
      insert_('Members', { id: newId_(), name: email.split('@')[0], email: email, admin: true, active: true });
    }
    refreshSummary_();
  });
}

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  var boot = {
    ticket: (e && e.parameter && e.parameter.ticket) || '',
    gateUrl: PropertiesService.getScriptProperties().getProperty('GATE_URL') || ''
  };
  t.boot = JSON.stringify(boot).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  return t.evaluate().setTitle('Family Pool').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** The one browser endpoint. Returns {ok, data} or {ok:false, error, signedOut}. */
function api(token, action, input) {
  try {
    input = input || {};
    if (action === 'signIn') return { ok: true, data: signIn_(input.ticket) };
    if (action === 'state') return { ok: true, data: state_(session_(token)) };
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) fail_('Unknown action.');
    return {
      ok: true,
      data: withLock_(function () {
        var me = session_(token);
        ACTIONS[action](me, input);
        refreshSummary_();
        return state_(me);
      })
    };
  } catch (err) {
    if (err && err.userMessage) return { ok: false, error: err.userMessage, signedOut: !!err.signedOut };
    console.error(err && err.stack || err);
    return { ok: false, error: 'Something went wrong. Try again in a moment.' };
  }
}

/* ---------- actions ---------- */

var ACTIONS = {
  createPool: function (me, input) {
    var options = (Array.isArray(input.options) ? input.options : [])
      .map(function (o) { return text_(o, 60, ''); }).filter(String);
    if (options.length < 2 || options.length > 8) fail_('Give between 2 and 8 possible outcomes.');
    var seen = {};
    options.forEach(function (o) {
      var k = '$' + o.toLowerCase();
      if (seen[k]) fail_('Two outcomes are the same: ' + o);
      seen[k] = true;
    });

    var closesAt = '';
    if (input.closesAt) {
      var ms = Date.parse(input.closesAt);
      if (!(ms > Date.now())) fail_('Pick a closing time in the future.');
      closesAt = new Date(ms).toISOString();
    }

    var audience = '*', audienceName = 'Everyone';
    if (input.groupId) {
      var group = find_('Groups', input.groupId);
      if (!group || !inGroup_(group, me.id)) fail_('That group no longer exists.');
      audience = memberList_(group.members, me.id);
      audienceName = group.name;
    } else if (input.members) {
      audience = memberList_(input.members, me.id);
      audienceName = 'Hand-picked';
    }
    if (audience !== '*' && audience.length < 2) fail_('Pick at least one other person.');

    insert_('Pools', {
      id: newId_(), title: text_(input.title, 140, 'Say what the bet is.'),
      details: text_(input.details, 500, ''), options: options,
      audience: audience, audienceName: audienceName, creatorId: me.id,
      createdAt: new Date().toISOString(), closesAt: closesAt,
      maxStake: input.maxStake === '' || input.maxStake == null ? '' : units_(input.maxStake),
      status: 'open', outcome: '', settledBy: '', settledAt: ''
    });
  },

  pick: function (me, input) {
    var pool = poolFor_(me, input.poolId);
    if (!isOpen_(pool, Date.now())) fail_('This pool is closed.');
    optionOf_(pool, input.option);
    var stake = units_(input.stake || 0);
    if (pool.maxStake !== '' && stake > pool.maxStake) {
      fail_(pool.maxStake === 0 ? 'This pool is votes only.' : 'The limit here is ' + pool.maxStake / 100 + '.');
    }
    var row = { poolId: pool.id, memberId: me.id, option: input.option, stake: stake, at: new Date().toISOString() };
    var old = read_('Picks').filter(function (p) { return p.poolId === pool.id && p.memberId === me.id; })[0];
    if (old) { row._row = old._row; update_('Picks', row); } else insert_('Picks', row);
  },

  closePool: function (me, input) {
    var pool = manage_(me, input.poolId);
    if (pool.status !== 'open') fail_('This pool is already closed.');
    pool.status = 'closed';
    update_('Pools', pool);
  },

  /** The poster settles. Once settled, only an admin can correct it. */
  settlePool: function (me, input) {
    var pool = manage_(me, input.poolId);
    optionOf_(pool, input.outcome);
    finish_(me, pool, 'settled', input.outcome);
  },

  voidPool: function (me, input) { finish_(me, manage_(me, input.poolId), 'void', ''); },

  saveGroup: function (me, input) {
    var members = memberList_(input.members, me.id);
    if (members.length < 2) fail_('Pick at least one other person.');
    var name = text_(input.name, 40, 'Give the group a name.');
    if (!input.id) return insert_('Groups', { id: newId_(), name: name, creatorId: me.id, members: members });
    var group = ownGroup_(me, input.id);
    group.name = name;
    group.members = members;
    update_('Groups', group);
  },

  deleteGroup: function (me, input) {
    table_('Groups').deleteRow(ownGroup_(me, input.id)._row);
  },

  /** Only the person who is owed can say they were paid. */
  markPaid: function (me, input) {
    var owed = tabsFor_(me.id, allTransfers_(read_('Pools'), read_('Picks')), read_('Payments'))[input.memberId] || 0;
    if (owed <= 0) fail_('They do not owe you anything.');
    if (owed !== input.cents) fail_('That balance just changed. Check it and try again.');
    insert_('Payments', { id: newId_(), from: input.memberId, to: me.id, cents: owed, at: new Date().toISOString() });
  },

  addMember: function (me, input) {
    admin_(me);
    var email = text_(input.email, 120, 'Enter their Google email.').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('That does not look like an email address.');
    var name = text_(input.name, 30, 'Enter their name.');
    if (byEmail_(email)) fail_('That email is already on the list.');
    insert_('Members', { id: newId_(), name: name, email: email, admin: false, active: true });
  },

  updateMember: function (me, input) {
    admin_(me);
    var member = find_('Members', input.id);
    if (!member) fail_('That person is not on the list.');
    if (input.active === false && member.id === me.id) fail_('You cannot remove yourself.');
    if (input.name !== undefined) member.name = text_(input.name, 30, 'Enter their name.');
    if (input.active !== undefined) member.active = !!input.active;
    update_('Members', member);
  }
};

function finish_(me, pool, status, outcome) {
  if ((pool.status === 'settled' || pool.status === 'void') && !me.admin) {
    fail_('This is already settled. Ask an admin to correct it.');
  }
  pool.status = status;
  pool.outcome = outcome;
  pool.settledBy = me.id;
  pool.settledAt = new Date().toISOString();
  update_('Pools', pool);
}

/* ---------- what one member is allowed to see ---------- */

function state_(me) {
  var now = Date.now();
  var members = read_('Members'), pools = read_('Pools'), picks = read_('Picks');
  var transfers = allTransfers_(pools, picks);
  var visible = pools.filter(function (p) { return canSee_(p, me.id); });
  var byPool = groupBy_(picks, 'poolId');

  var tabs = tabsFor_(me.id, transfers, read_('Payments'));
  return {
    unit: PropertiesService.getScriptProperties().getProperty('UNIT') || 'pts',
    me: { id: me.id, name: me.name, admin: me.admin },
    members: members.map(function (m) {
      var out = { id: m.id, name: m.name, active: m.active };
      if (me.admin) out.email = m.email;
      return out;
    }),
    groups: read_('Groups').filter(function (g) { return inGroup_(g, me.id); }).map(function (g) {
      return { id: g.id, name: g.name, members: g.members, mine: g.creatorId === me.id };
    }),
    pools: visible.map(function (p) {
      var mine = netByMember_(transfersFor_(p, byPool[p.id] || []));
      var done = p.status === 'settled' || p.status === 'void';
      return {
        id: p.id, title: p.title, details: p.details, options: p.options,
        audience: p.audience, audienceName: p.audienceName, creatorId: p.creatorId,
        createdAt: p.createdAt, closesAt: p.closesAt, maxStake: p.maxStake,
        status: p.status === 'open' && !isOpen_(p, now) ? 'closed' : p.status,
        outcome: p.outcome, settledBy: p.settledBy, settledAt: p.settledAt,
        canManage: done ? me.admin : (me.admin || p.creatorId === me.id),
        picks: (byPool[p.id] || []).map(function (k) {
          return { memberId: k.memberId, option: k.option, stake: k.stake, net: mine[k.memberId] || 0 };
        })
      };
    }).reverse(),
    // Only pools this viewer can see, so a private pool never leaks through a total.
    standings: standings_(members, visible, picks),
    tabs: Object.keys(tabs).filter(function (id) { return tabs[id]; })
      .map(function (id) { return { memberId: id, cents: tabs[id] }; })
      .sort(function (a, b) { return b.cents - a.cents; })
  };
}

function allTransfers_(pools, picks) {
  var byPool = groupBy_(picks, 'poolId');
  return pools.reduce(function (all, p) { return all.concat(transfersFor_(p, byPool[p.id] || [])); }, []);
}

function netByMember_(transfers) {
  var net = {};
  transfers.forEach(function (t) {
    net[t.to] = (net[t.to] || 0) + t.cents;
    net[t.from] = (net[t.from] || 0) - t.cents;
  });
  return net;
}

/** Everyone with at least one settled call in these pools, best first. */
function standings_(members, pools, picks) {
  var stats = {}, byPool = groupBy_(picks, 'poolId');
  members.forEach(function (m) { stats[m.id] = { id: m.id, net: 0, right: 0, calls: 0 }; });
  pools.forEach(function (pool) {
    if (pool.status !== 'settled') return;
    var net = netByMember_(transfersFor_(pool, byPool[pool.id] || []));
    (byPool[pool.id] || []).forEach(function (p) {
      var s = stats[p.memberId];
      if (!s) return;
      s.calls++;
      if (p.option === pool.outcome) s.right++;
      s.net += net[p.memberId] || 0;
    });
  });
  return members.map(function (m) { return stats[m.id]; }).filter(function (s) { return s.calls; })
    .sort(function (a, b) { return b.net - a.net || b.right - a.right; });
}

/* ---------- sign-in ---------- */

function signIn_(ticket) {
  var data = unseal_(ticket, 'ticket');
  withLock_(function () {
    var cache = CacheService.getScriptCache();
    if (cache.get('used:' + data.nonce)) signedOut_('That sign-in link was already used. Sign in again.');
    cache.put('used:' + data.nonce, '1', 600);
  });
  var member = byEmail_(data.email);
  if (!member || !member.active) {
    signedOut_(data.email + ' is not on the family list. Ask the person who runs the pool to add it.');
  }
  return {
    token: seal_({ use: 'session', id: member.id, exp: Date.now() + SESSION_DAYS * 86400000 }),
    state: state_(member)
  };
}

function session_(token) {
  var member = find_('Members', unseal_(token, 'session').id);
  if (!member || !member.active) signedOut_('You are no longer on the family list.');
  return member;
}

function sign_(body) {
  var secret = PropertiesService.getScriptProperties().getProperty('AUTH_SECRET');
  if (!secret) throw new Error('Run setup() first: AUTH_SECRET is missing.');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret));
}

function seal_(data) {
  var body = Utilities.base64EncodeWebSafe(JSON.stringify(data));
  return body + '.' + sign_(body);
}

function unseal_(token, use) {
  var parts = String(token || '').split('.');
  if (parts.length !== 2 || !same_(parts[1], sign_(parts[0]))) signedOut_('Please sign in.');
  var data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  if (data.use !== use || !(data.exp > Date.now())) signedOut_('Your sign-in expired. Sign in again.');
  return data;
}

function same_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------- checks ---------- */

function fail_(message) { var e = new Error(message); e.userMessage = message; throw e; }
function signedOut_(message) { var e = new Error(message); e.userMessage = message; e.signedOut = true; throw e; }

function text_(value, max, required) {
  var s = String(value == null ? '' : value).trim();
  if (!s && required) fail_(required);
  if (s.length > max) fail_('Keep it under ' + max + ' characters: ' + s.slice(0, 20) + '…');
  return s;
}

/** Whole units in, hundredths out. */
function units_(value) {
  var n = Number(value);
  if (n < 0 || Math.floor(n) !== n || !(n <= STAKE_LIMIT)) {
    fail_('Wagers are whole numbers from 0 to ' + STAKE_LIMIT + '.');
  }
  return n * 100;
}

function optionOf_(pool, i) {
  if (typeof i !== 'number' || Math.floor(i) !== i || i < 0 || i >= pool.options.length) fail_('Pick one of the outcomes.');
}

function poolFor_(me, id) {
  var pool = find_('Pools', id);
  if (!pool || !canSee_(pool, me.id)) fail_('That pool does not exist.');
  return pool;
}

function manage_(me, id) {
  var pool = poolFor_(me, id);
  if (pool.creatorId !== me.id && !me.admin) fail_('Only the person who posted this can do that.');
  return pool;
}

function admin_(me) { if (!me.admin) fail_('Only an admin can do that.'); }
function inGroup_(group, id) { return group.creatorId === id || group.members.indexOf(id) !== -1; }

function ownGroup_(me, id) {
  var group = find_('Groups', id);
  if (!group || group.creatorId !== me.id) fail_('Only the person who made this group can change it.');
  return group;
}

/** Active members among ids, always including the person asking. */
function memberList_(ids, meId) {
  ids = Array.isArray(ids) ? ids : [];
  return read_('Members').filter(function (m) {
    return m.id === meId || (m.active && ids.indexOf(m.id) !== -1);
  }).map(function (m) { return m.id; });
}

function byEmail_(email) {
  var key = emailKey_(email);
  return read_('Members').filter(function (m) { return emailKey_(m.email) === key; })[0];
}

/* ---------- spreadsheet storage ---------- */

function book_() {
  return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
}
function table_(name) { return book_().getSheetByName(name); }

function read_(name) {
  var cols = TABLES[name];
  return table_(name).getDataRange().getValues().slice(1).map(function (row, i) {
    var o = { _row: i + 2 };
    cols.forEach(function (c, j) { o[c] = decode_(c, row[j]); });
    return o;
  }).filter(function (o) { return o[cols[0]] !== ''; });
}

function decode_(col, v) {
  if (v === '' || v == null) return BOOLEANS[col] ? false : '';
  if (NUMBERS[col]) return Number(v);
  if (BOOLEANS[col]) return String(v).toLowerCase() === 'true';
  if (LISTS[col] && v !== '*') return JSON.parse(v);
  return String(v);
}

/** The leading apostrophe stores text as typed: "=1+1" stays text and "1/2" does not become a date. */
function encode_(name, o) {
  return TABLES[name].map(function (c) {
    var v = o[c];
    if (v === '' || v == null) return '';
    return "'" + (Array.isArray(v) ? JSON.stringify(v) : String(v));
  });
}

function insert_(name, o) { table_(name).appendRow(encode_(name, o)); }
function update_(name, o) {
  table_(name).getRange(o._row, 1, 1, TABLES[name].length).setValues([encode_(name, o)]);
}
function find_(name, id) { return read_(name).filter(function (o) { return o.id === id; })[0]; }

function groupBy_(rows, key) {
  return rows.reduce(function (m, r) { (m[r[key]] = m[r[key]] || []).push(r); return m; }, {});
}
function newId_() { return 'i' + Utilities.getUuid().replace(/-/g, '').slice(0, 16); }

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('Busy right now. Try again in a moment.');
  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}
