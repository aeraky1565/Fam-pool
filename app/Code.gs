/**
 * Family Pool main app. Runs as the OWNER, so only the owner needs access to
 * the spreadsheet. Every request carries a signed session token.
 *
 * Functions ending in "_" cannot be called from the browser. Keep it that way:
 * anything without the underscore is a public endpoint.
 */
var TABLES = {
  Members: ['id', 'name', 'email', 'admin', 'active', 'noEmail', 'invitedBy', 'invitedAt', 'joinedAt', 'pending', 'left',
    'mailMine', 'mailFresh', 'mailResults', 'nudged', 'mailJoined'],
  Groups: ['id', 'name', 'creatorId', 'members'],
  Pools: ['id', 'title', 'details', 'options', 'audience', 'audienceName', 'creatorId', 'createdAt',
    'closesAt', 'maxStake', 'status', 'outcome', 'settledBy', 'settledAt', 'showPicks', 'opponentId', 'claims', 'dueAt', 'remindedAt'],
  Picks: ['poolId', 'memberId', 'option', 'stake', 'at', 'doubledAt']
};
var NUMBERS = { option: 1, stake: 1, outcome: 1, maxStake: 1 };
var BOOLEANS = { admin: 1, active: 1, showPicks: 1, noEmail: 1, pending: 1, left: 1 };
var LISTS = { members: 1, options: 1, audience: 1, claims: 1, nudged: 1 };
var SESSION_DAYS = 30;
var STAKE_LIMIT = 25; // most points on one bet, before a Double Down
var outbox = []; // emails to send once the change is saved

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
      var sheet = ss.getSheetByName(name);
      if (sheet) return sheet.getRange(1, 1, 1, TABLES[name].length).setValues([TABLES[name]]); // name any new columns
      sheet = ss.insertSheet(name);
      sheet.appendRow(TABLES[name]);
      sheet.setFrozenRows(1);
    });
    if (!read_('Members').length) {
      var email = Session.getEffectiveUser().getEmail();
      insert_('Members', { id: newId_(), name: email.split('@')[0], email: email, admin: true, active: true });
    }
    if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'sendReminders'; })) {
      ScriptApp.newTrigger('sendReminders').timeBased().everyDays(1).atHour(9).create();
    }
    refreshSummary_();
  });
}

/** Runs every morning. Public, but harmless to call: each overdue bet is only ever emailed about once. */
function sendReminders() {
  outbox = [];
  withLock_(function () {
    var now = Date.now(), members = groupBy_(read_('Members'), 'id');
    read_('Pools').filter(function (p) { return isOverdue_(p, now) && !p.remindedAt; }).forEach(function (p) {
      p.remindedAt = new Date(now).toISOString();
      update_('Pools', p);
      (p.opponentId ? [p.creatorId, p.opponentId] : [p.creatorId]).forEach(function (id) {
        email_((members[id] || [])[0], 'mine', 'Who won? A result is overdue', CARDS.overdue(p.title, !!p.opponentId));
      });
    });
    sendDigests_(now);
  });
  sendOutbox_();
}

/** Daily emails, plus weekly ones on Mondays. At most once a day however often this runs. */
function sendDigests_(now) {
  var props = PropertiesService.getScriptProperties(), today = day_(new Date(now));
  if (props.getProperty('LAST_DIGEST') === today) return;
  props.setProperty('LAST_DIGEST', today);
  var members = read_('Members'), pools = read_('Pools'), picks = read_('Picks');
  members.filter(function (m) { return m.active; }).forEach(function (m) {
    var body = digest_(m, { day: true, week: weekOf_(today) === today }, members, pools, picks, now);
    if (body.nudged) { m.nudged = body.nudged; update_('Members', m); }
    if (body.text) outbox.push({ to: m.email, subject: 'Your Family Pool update', body: body.text, card: CARDS.digest(body.sections) });
  });
}

/**
 * One person's digest: {text, sections, nudged}. text is '' when there is nothing to say.
 * nudged remembers what they were already told is waiting, so each thing is mentioned
 * once, and once more if its result becomes overdue. due: which frequencies go out today.
 */
function digest_(me, due, members, pools, picks, now) {
  var mail = mailOf_(me), today = day_(new Date(now)), names = {}, byPool = groupBy_(picks, 'poolId'), out = [];
  members.forEach(function (m) { names[m.id] = m.name; });
  var seen = pools.filter(function (p) { return canSee_(p, me.id); });
  function mine(p) { return (byPool[p.id] || []).filter(function (k) { return k.memberId === me.id; })[0]; }
  function recent(iso, topic) {
    var day = iso && day_(new Date(iso));
    return day && day < today && day >= shiftDay_(today, mail[topic] === 'week' ? -7 : -1);
  }
  function section(topic, title, lines) {
    if (due[mail[topic]] && lines.length) out.push([title, lines]);
  }
  var told = me.nudged || [], nudged = [];
  function nudge(key, line) {
    nudged.push(key);
    return told.indexOf(key) === -1 ? line : '';
  }
  section('mine', 'Waiting on you', seen.map(function (p) {
    var side = sideOf_(p, me.id), claims = p.claims || [];
    if (p.status === 'offered' && side === 1) return nudge(p.id + ':offer', names[p.creatorId] + ' challenged you: ' + p.title);
    if (p.status === 'closed' && side !== -1 && claims.length && claims.indexOf(me.id) === -1) return nudge(p.id + ':claim', names[claims[0]] + ' says they won: ' + p.title);
    if (!p.opponentId && p.creatorId === me.id && (p.status === 'closed' || isOverdue_(p, now) || (p.status === 'open' && !isOpen_(p, now)))) {
      return nudge(p.id + (isOverdue_(p, now) ? ':late' : ':result'), (isOverdue_(p, now) ? 'Result overdue: ' : 'Enter the result: ') + p.title);
    }
    return side !== -1 && isOverdue_(p, now) ? nudge(p.id + ':late', 'Result overdue: ' + p.title) : '';
  }).concat(members.map(function (m) {
    return me.admin && m.pending ? nudge(m.id, 'Approve or decline ' + m.name + ', suggested by ' + (names[m.invitedBy] || 'someone')) : '';
  })).filter(Boolean));
  section('fresh', 'New bets to vote on', seen.filter(function (p) {
    return recent(p.createdAt, 'fresh') && isOpen_(p, now) && p.creatorId !== me.id && !mine(p);
  }).map(function (p) { return p.title + ' (from ' + names[p.creatorId] + ')'; }));
  section('results', 'Results', seen.filter(function (p) {
    return p.status === 'settled' && recent(p.settledAt, 'results') && mine(p);
  }).map(function (p) {
    var net = netFor_(p, byPool[p.id])[me.id] || 0;
    return p.title + ' ' + p.options[p.outcome] + '.' + (net ? ' You ' + (net > 0 ? 'won ' : 'lost ') + Math.abs(net) + '.' : '');
  }));
  section('joined', 'New in the pool', members.filter(function (m) {
    return me.admin && m.id !== me.id && m.invitedBy && recent(m.joinedAt, 'joined');
  }).map(function (m) { return m.name + ' joined'; }));
  var text = out.map(function (s) { return s[0] + '\n' + s[1].map(function (l) { return '- ' + l; }).join('\n'); }).join('\n\n');
  return { text: text, sections: out, nudged: due[mail.mine] ? nudged : null };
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
    outbox = [];
    var data = withLock_(function () {
      var me = session_(token);
      ACTIONS[action](me, input);
      refreshSummary_();
      return me.left ? { left: true } : state_(me);
    });
    sendOutbox_();
    return { ok: true, data: data };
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
    if (options.length < 2 || options.length > 8) fail_('Give people between 2 and 8 choices.');
    var seen = {};
    options.forEach(function (o) {
      var k = '$' + o.toLowerCase();
      if (seen[k]) fail_('Two choices are the same: ' + o);
      seen[k] = true;
    });

    var closesAt = future_(input.closesAt, 'Pick a closing time in the future.');
    var dueAt = future_(input.dueAt, 'Pick a result deadline in the future.');
    if (dueAt && closesAt && dueAt < closesAt) fail_('The result cannot be due before voting closes.');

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

    var pool = {
      id: newId_(), title: text_(input.title, 140, 'Say what the bet is.'),
      details: text_(input.details, 500, ''), options: options,
      audience: audience, audienceName: audienceName, creatorId: me.id,
      createdAt: new Date().toISOString(), closesAt: closesAt,
      maxStake: input.maxStake === '' || input.maxStake == null ? '' : wholePoints_(input.maxStake),
      status: 'open', outcome: '', settledBy: '', settledAt: '', showPicks: input.showPicks === true, dueAt: dueAt
    };
    insert_('Pools', pool);
    read_('Members').forEach(function (m) {
      if (m.id === me.id || (audience !== '*' && audience.indexOf(m.id) === -1)) return;
      email_(m, 'fresh', 'New bet: ' + pool.title, CARDS.bet(me.name, pool));
    });
  },

  pick: function (me, input) {
    var pool = poolFor_(me, input.poolId);
    if (!isOpen_(pool, Date.now())) fail_('This pool is closed.');
    optionOf_(pool, input.option);
    var stake = wholePoints_(input.stake || 0);
    if (pool.maxStake !== '' && stake > pool.maxStake) {
      fail_(pool.maxStake === 0 ? 'This bet is just votes, without points.' : 'You can put up to ' + pool.maxStake + ' points on this bet.');
    }
    var picks = read_('Picks'), now = new Date().toISOString();
    var old = picks.filter(function (p) { return p.poolId === pool.id && p.memberId === me.id; })[0];
    var doubledAt = '';
    if (input.doubled === true) {
      if (!stake) fail_('Put at least 1 point down to Double Down.');
      doubledAt = old && old.doubledAt;
      if (!doubledAt && doubleUsed_(me.id, read_('Pools'), picks)) fail_('You already used your Double Down this week.');
      doubledAt = doubledAt || now;
    }
    var row = { poolId: pool.id, memberId: me.id, option: input.option, stake: stake, at: now, doubledAt: doubledAt };
    if (old) { row._row = old._row; update_('Picks', row); } else insert_('Picks', row);
  },

  /** The poster can let more people into a bet that is still open. Nobody can be taken out, so no vote is lost. */
  addPeople: function (me, input) {
    var pool = poolFor_(me, input.poolId);
    if (pool.creatorId !== me.id) fail_('Only the person who posted this bet can add people.');
    if (!isOpen_(pool, Date.now())) fail_('Voting has ended, so nobody can be added.');
    if (pool.opponentId || pool.audience === '*') fail_('Everyone can already see this one.');
    var added = memberList_(input.members, '').filter(function (id) { return pool.audience.indexOf(id) === -1; });
    if (!added.length) fail_('Pick at least one person to add.');
    pool.audience = pool.audience.concat(added);
    update_('Pools', pool);
    read_('Members').forEach(function (m) {
      if (added.indexOf(m.id) !== -1) email_(m, 'fresh', me.name + ' added you to a bet: ' + pool.title, CARDS.bet(me.name, pool, true));
    });
  },

  closePool: function (me, input) {
    var pool = manage_(me, input.poolId);
    if (!isOpen_(pool, Date.now())) fail_('Picks are already closed.');
    pool.status = 'closed';
    update_('Pools', pool);
  },

  /** The poster settles, once picks are closed. After that, only an admin can correct it. */
  settlePool: function (me, input) {
    var pool = manage_(me, input.poolId);
    refereeOnly_(me, pool);
    if (isOpen_(pool, Date.now())) fail_('Close picks first, then enter the result.');
    optionOf_(pool, input.outcome);
    finish_(me, pool, 'settled', input.outcome);
  },

  voidPool: function (me, input) {
    var pool = manage_(me, input.poolId);
    // A challenger may take back an offer, but nobody can back out of an accepted challenge.
    if (!(pool.status === 'offered' && pool.creatorId === me.id)) refereeOnly_(me, pool);
    finish_(me, pool, 'void', '');
  },

  challenge: function (me, input) {
    var rival = find_('Members', input.opponentId);
    if (!rival || !rival.active || rival.id === me.id) fail_('Pick someone to challenge.');
    var stake = wholePoints_(input.stake);
    if (stake < 1) fail_('Put at least 1 point on it.');
    if (read_('Pools').some(function (p) { return p.status === 'offered' && p.creatorId === me.id && p.opponentId === rival.id; })) {
      fail_(rival.name + ' has not answered your last challenge yet.');
    }
    var title = text_(input.title, 140, 'Say what will happen.');
    var dueAt = future_(input.dueAt, 'Pick a result deadline in the future.');
    insert_('Pools', {
      id: newId_(), title: title, details: '', options: [me.name + ' says yes', rival.name + ' says no'],
      audience: '*', audienceName: 'Everyone', creatorId: me.id, createdAt: new Date().toISOString(),
      closesAt: '', maxStake: stake, status: 'offered', outcome: '', settledBy: '', settledAt: '',
      showPicks: true, opponentId: rival.id, claims: [], dueAt: dueAt
    });
    email_(rival, 'mine', me.name + ' challenged you', CARDS.challenge(me.name, title, stake));
  },

  answerChallenge: function (me, input) {
    var pool = poolFor_(me, input.poolId);
    if (pool.status !== 'offered' || pool.opponentId !== me.id) fail_('There is no challenge to answer here.');
    if (input.accept === true) {
      var now = new Date().toISOString();
      [pool.creatorId, pool.opponentId].forEach(function (id, side) {
        insert_('Picks', { poolId: pool.id, memberId: id, option: side, stake: pool.maxStake, at: now, doubledAt: '' });
      });
      pool.status = 'closed';
      update_('Pools', pool);
    } else {
      finish_(me, pool, 'void', '');
    }
    email_(find_('Members', pool.creatorId), 'mine', me.name + (input.accept === true ? ' accepted' : ' declined') + ' your challenge', CARDS.answer(me.name, pool.title, input.accept === true));
  },

  /** Losing settles a challenge at once. Winning needs the other side to agree, or an admin who is not in it. */
  claim: function (me, input) {
    var pool = poolFor_(me, input.poolId), side = sideOf_(pool, me.id);
    if (side < 0 || pool.status !== 'closed') fail_('There is no result to enter here.');
    if (input.won !== true) return finish_(me, pool, 'settled', 1 - side);
    var claims = pool.claims || [];
    if (claims.indexOf(me.id) !== -1) return;
    pool.claims = claims.concat(me.id);
    update_('Pools', pool);
    email_(find_('Members', side ? pool.creatorId : pool.opponentId), 'mine', me.name + ' says they won your challenge', CARDS.claim(me.name, pool.title));
  },

  saveGroup: function (me, input) {
    var group = input.id ? editableGroup_(me, input.id) : null;
    // The creator always stays in. An admin editing someone else's group is not added by doing so.
    var members = memberList_(input.members, group ? group.creatorId : me.id);
    if (members.length < 2) fail_('A group needs at least two people.');
    var name = text_(input.name, 40, 'Give the group a name.');
    if (!group) return insert_('Groups', { id: newId_(), name: name, creatorId: me.id, members: members });
    group.name = name;
    group.members = members;
    update_('Groups', group);
  },

  deleteGroup: function (me, input) {
    table_('Groups').deleteRow(editableGroup_(me, input.id)._row);
  },

  /** Everyone manages their own name and emails. */
  saveProfile: function (me, input) {
    if (input.name !== undefined) me.name = text_(input.name, 30, 'Enter your name.');
    var mail = input.mail || {};
    Object.keys(MAIL_COLUMNS).forEach(function (topic) {
      if (mail[topic] === undefined) return;
      if (['now', 'day', 'week', 'off'].indexOf(mail[topic]) === -1) fail_('Pick how often to get emails.');
      me[MAIL_COLUMNS[topic]] = mail[topic];
    });
    update_('Members', me);
  },

  /**
   * Deletes your own profile. Finished bets keep their points under "Former member",
   * because removing them would change everyone else's score.
   */
  leave: function (me, input) {
    if (String(input.confirm).trim().toLowerCase() !== 'delete') fail_('Type delete to confirm.');
    var others = read_('Members').filter(function (m) { return m.active && m.id !== me.id; });
    if (me.admin && !others.some(function (m) { return m.admin; })) fail_('You are the only admin. Make someone else an admin first.');
    var now = new Date(), votable = {};

    read_('Pools').forEach(function (p) {
      var side = sideOf_(p, me.id), live = ['open', 'offered', 'closed'].indexOf(p.status) !== -1;
      if (isOpen_(p, now.getTime())) votable[p.id] = true;
      if (side !== -1) {
        p.options[side] = 'Former member says ' + (side ? 'no' : 'yes');
      } else if (!live || p.creatorId !== me.id) {
        return;
      } else {
        // Someone who can see the bet takes it over, an admin if possible, so it can still be settled.
        var heirs = others.filter(function (m) { return canSee_(p, m.id); });
        var heir = heirs.filter(function (m) { return m.admin; })[0] || heirs[0];
        if (heir) p.creatorId = heir.id;
      }
      if (live && (side !== -1 || p.creatorId === me.id)) {
        p.status = 'void';
        p.settledBy = me.id;
        p.settledAt = now.toISOString();
      }
      update_('Pools', p);
    });
    // Bottom up, so deleting a row does not move the ones still to go.
    read_('Picks').reverse().forEach(function (k) {
      if (k.memberId === me.id && votable[k.poolId]) table_('Picks').deleteRow(k._row);
    });
    read_('Groups').reverse().forEach(function (g) {
      if (!inGroup_(g, me.id)) return;
      g.members = g.members.filter(function (id) { return id !== me.id; });
      if (g.members.length < 2) return table_('Groups').deleteRow(g._row);
      if (g.creatorId === me.id) g.creatorId = g.members[0];
      update_('Groups', g);
    });
    TABLES.Members.forEach(function (col) { if (col !== 'id') me[col] = ''; });
    me.name = 'Former member';
    me.left = true;
    update_('Members', me);
  },

  /** Anyone can suggest a person. Nobody gets in, or gets an email, until an admin approves. */
  suggestMember: function (me, input) {
    var person = newPerson_(input);
    person.active = false;
    person.pending = true;
    person.invitedBy = me.id;
    insert_('Members', person);
    read_('Members').filter(function (m) { return m.admin; }).forEach(function (m) {
      email_(m, 'mine', me.name + ' wants to invite ' + person.name, CARDS.suggested(me.name, person.name, person.email));
    });
  },

  answerSuggestion: function (me, input) {
    admin_(me);
    var person = find_('Members', input.id);
    if (!person || !person.pending) fail_('That suggestion was already answered.');
    if (input.accept !== true) return table_('Members').deleteRow(person._row);
    person.pending = false;
    person.active = true;
    invite_(me, person, input.note);
    update_('Members', person);
  },

  resendInvite: function (me, input) {
    admin_(me);
    var person = find_('Members', input.id);
    if (!person || !person.active || person.joinedAt) fail_('They have already joined.');
    if (person.invitedAt && Date.now() - Date.parse(person.invitedAt) < 3600000) fail_('You sent one within the last hour. Give it a little time.');
    invite_(me, person, '');
    update_('Members', person);
  },

  addMember: function (me, input) {
    admin_(me);
    var person = newPerson_(input);
    person.invitedBy = me.id;
    if (input.invite !== false) invite_(me, person, input.note);
    insert_('Members', person);
  },

  updateMember: function (me, input) {
    admin_(me);
    var member = find_('Members', input.id);
    if (!member || member.pending || member.left) fail_('That person is not on the list.');
    if (input.active === false && member.id === me.id) fail_('You cannot remove yourself.');
    if (input.name !== undefined) member.name = text_(input.name, 30, 'Enter their name.');
    if (input.active !== undefined) member.active = !!input.active;
    if (input.admin !== undefined) {
      if (member.id === me.id && !input.admin) fail_('Ask another admin to change that.');
      member.admin = !!input.admin;
    }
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
  pool.settledAt = pool.settledAt || new Date().toISOString(); // a correction stays in its own season
  update_('Pools', pool);
  if (status !== 'settled') return;
  var picks = read_('Picks').filter(function (p) { return p.poolId === pool.id; }), net = netFor_(pool, picks);
  read_('Members').forEach(function (m) {
    var mine = picks.filter(function (p) { return p.memberId === m.id; })[0];
    if (m.id === me.id || !mine) return;
    email_(m, 'results', 'Result: ' + pool.title, CARDS.result(pool.title, pool.options[outcome], net[m.id] || 0, mine.option === outcome));
  });
}

/** People in a challenge cannot rule on it, admins included. */
function refereeOnly_(me, pool) {
  if (!pool.opponentId) return;
  if (pool.status === 'offered' || !read_('Picks').some(function (p) { return p.poolId === pool.id; })) fail_('That challenge was never accepted.');
  if (sideOf_(pool, me.id) !== -1) fail_('You are in this challenge. Ask an admin who is not.');
  if (!me.admin) fail_('Only an admin can decide this.');
}

/** One Double Down a week, Monday to Sunday. A bet that is called off gives it back. */
function doubleUsed_(memberId, pools, picks) {
  var off = {}, week = weekOf_(day_(new Date()));
  pools.forEach(function (p) { if (p.status === 'void') off[p.id] = true; });
  return picks.some(function (p) {
    return p.memberId === memberId && p.doubledAt && !off[p.poolId] && weekOf_(day_(new Date(p.doubledAt))) === week;
  });
}

function day_(date) { return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/* ---------- email ---------- */

/** Queues an email for someone who gets this topic right away. card: see cardHtml_. */
function email_(member, topic, subject, card) {
  if (member && member.active && mailOf_(member)[topic] === 'now') outbox.push({ to: member.email, subject: subject, card: card, body: card.text || cardText_(card), html: card.html });
}

function appUrl_() { return ScriptApp.getService().getUrl(); }

function invite_(me, member, note) {
  note = text_(note, 300, '');
  var v = { name: member.name, from: me.name, email: member.email, link: appUrl_(), note: note };
  var html = inviteHtml_(v);
  if (note) v.note += '\n\n';
  outbox.push({ invite: true, to: member.email, subject: me.name + ' invited you to Family Pool', body: fill_(INVITE_TEXT, v), html: html, replyTo: me.email });
  member.invitedAt = new Date().toISOString();
}

/** Runs after the change is saved. A failed email (such as over the daily limit) never undoes a bet. */
function sendOutbox_() {
  outbox.splice(0).forEach(function (m) {
    try {
      var options = { name: 'Family Pool' };
      if (m.html || m.card) options.htmlBody = m.html || cardHtml_(m.card, appUrl_());
      if (m.replyTo) options.replyTo = m.replyTo;
      MailApp.sendEmail(m.to, m.subject, m.invite ? m.body : m.body + '\n\nOpen Family Pool: ' + appUrl_() +
        '\n\nChoose which emails you get, and how often, under Profile.', options);
    } catch (err) { console.error(err && err.stack || err); }
  });
}

/* ---------- what one member is allowed to see ---------- */

function state_(me) {
  var now = Date.now();
  var members = read_('Members'), pools = read_('Pools'), picks = read_('Picks');
  var visible = pools.filter(function (p) { return canSee_(p, me.id); });
  var byPool = groupBy_(picks, 'poolId');

  return {
    stakeLimit: STAKE_LIMIT,
    me: { id: me.id, name: me.name, admin: me.admin, email: me.email, mail: mailOf_(me), doubleReady: !doubleUsed_(me.id, pools, picks) },
    invite: me.admin ? { html: INVITE_HTML, noteHtml: INVITE_NOTE_HTML, link: appUrl_() } : null,
    // Someone waiting for approval is known only to admins and whoever suggested them.
    members: members.filter(function (m) { return !m.pending || me.admin || m.invitedBy === me.id; }).map(function (m) {
      var out = { id: m.id, name: m.name, active: m.active, admin: m.admin, pending: m.pending, left: m.left };
      if (me.admin || m.pending) {
        out.email = m.email;
        out.invitedBy = m.invitedBy;
        out.invitedAt = m.joinedAt ? '' : m.invitedAt;
      }
      return out;
    }),
    // Admins see every group and its members, but not the bets inside groups they are not in.
    groups: read_('Groups').filter(function (g) { return me.admin || inGroup_(g, me.id); }).map(function (g) {
      return { id: g.id, name: g.name, members: g.members, creatorId: g.creatorId, canEdit: me.admin || g.creatorId === me.id, inIt: inGroup_(g, me.id) };
    }),
    pools: visible.map(function (p) {
      var mine = netFor_(p, byPool[p.id] || []);
      var secret = isSecret_(p, now), picked = byPool[p.id] || [];
      var done = p.status === 'settled' || p.status === 'void';
      return {
        id: p.id, title: p.title, details: p.details, options: p.options,
        audience: p.audience, audienceName: p.audienceName, creatorId: p.creatorId,
        createdAt: p.createdAt, closesAt: p.closesAt, maxStake: p.maxStake,
        status: p.status === 'open' && !isOpen_(p, now) ? 'closed' : p.status,
        outcome: p.outcome, settledBy: p.settledBy, settledAt: p.settledAt,
        canManage: p.opponentId ? me.admin && picked.length > 0 && sideOf_(p, me.id) === -1 : done ? me.admin : (me.admin || p.creatorId === me.id),
        secret: secret, dueAt: p.dueAt, overdue: isOverdue_(p, now),
        opponentId: p.opponentId, claims: p.claims || [],
        // A Double Down stays out of the pot until the reveal, or the total would give it away.
        pot: picked.reduce(function (a, k) { return a + (secret ? k.stake : points_(k)); }, 0),
        picks: picked.map(function (k) {
          // Others learn only that this person voted. The pick itself never leaves the server.
          if (secret && k.memberId !== me.id) return { memberId: k.memberId };
          return { memberId: k.memberId, option: k.option, stake: k.stake, doubled: !!k.doubledAt, net: mine[k.memberId] || 0 };
        })
      };
    }).reverse(),
    // Only pools this viewer can see, so a private pool never leaks through a total.
    standings: standings_(members, visible, picks),
    season: season_(members, pools, picks)
  };
}

/** Everyone with at least one settled call in these pools, best first. */
function standings_(members, pools, picks) {
  var stats = {}, byPool = groupBy_(picks, 'poolId');
  members.forEach(function (m) { stats[m.id] = { id: m.id, net: 0, right: 0, calls: 0 }; });
  pools.forEach(function (pool) {
    if (pool.status !== 'settled') return;
    var net = netFor_(pool, byPool[pool.id] || []);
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

/**
 * Monthly race. Counts only bets open to everyone, so the whole family sees the
 * same table and champion, and private bets never leak into it.
 */
function season_(members, pools, picks) {
  var months = {}, current = day_(new Date()).slice(0, 7);
  pools.forEach(function (p) {
    if (p.status !== 'settled' || p.audience !== '*') return;
    var month = day_(new Date(p.settledAt)).slice(0, 7);
    (months[month] = months[month] || []).push(p);
  });
  return {
    month: current,
    standings: standings_(members, months[current] || [], picks),
    champions: Object.keys(months).filter(function (m) { return m < current; }).sort().reverse().map(function (m) {
      var table = standings_(members, months[m], picks), top = table[0];
      return top && { month: m, net: top.net, ids: table.filter(function (s) { return s.net === top.net && s.right === top.right; })
        .map(function (s) { return s.id; }) };
    }).filter(Boolean)
  };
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
  if (!member.joinedAt) {
    outbox = [];
    withLock_(function () {
      member = find_('Members', member.id);
      if (member.joinedAt) return; // two sign-ins at once: tell admins only once
      member.joinedAt = new Date().toISOString();
      update_('Members', member);
      // People from before invitations existed have no invitedBy, and are not news.
      if (member.invitedBy) announce_(member);
    });
    sendOutbox_();
  }
  return {
    token: seal_({ use: 'session', id: member.id, exp: Date.now() + SESSION_DAYS * 86400000 }),
    state: state_(member)
  };
}

function announce_(member) {
  var members = read_('Members'), now = Date.now(), v = { name: member.name, email: member.email, link: appUrl_() };
  v.people = members.filter(function (m) { return m.active && (m.joinedAt || !m.invitedBy); }).length;
  // Only bets for everyone, so a private bet never leaks into an admin's email.
  v.bets = read_('Pools').filter(function (p) { return isOpen_(p, now) && p.audience === '*' && !p.opponentId; }).length;
  var from = members.filter(function (m) { return m.id === member.invitedBy && !m.left; })[0];
  members.forEach(function (m) {
    if (m.id === member.id) return;
    v.by = !from ? '' : from.id === m.id ? 'You' : from.name;
    email_(m, 'joined', member.name + ' joined Family Pool', { text: joinedText_(v), html: joinedHtml_(v) });
  });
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

function wholePoints_(value) {
  var n = Number(value);
  if (n < 0 || Math.floor(n) !== n || !(n <= STAKE_LIMIT)) {
    fail_('Points are whole numbers from 0 to ' + STAKE_LIMIT + '.');
  }
  return n;
}

/** Optional date from the browser: '' or an ISO time that has not passed. */
function future_(value, message) {
  if (!value) return '';
  var ms = Date.parse(value);
  if (!(ms > Date.now())) fail_(message);
  return new Date(ms).toISOString();
}

function optionOf_(pool, i) {
  if (typeof i !== 'number' || Math.floor(i) !== i || i < 0 || i >= pool.options.length) fail_('Pick one of the choices.');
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

function editableGroup_(me, id) {
  var group = find_('Groups', id);
  if (!group || (group.creatorId !== me.id && !me.admin)) fail_('Only the person who made this group, or an admin, can change it.');
  return group;
}

/** Active members among ids, always including keepId. */
function memberList_(ids, keepId) {
  ids = Array.isArray(ids) ? ids : [];
  return read_('Members').filter(function (m) {
    return m.id === keepId || (m.active && ids.indexOf(m.id) !== -1);
  }).map(function (m) { return m.id; });
}

function newPerson_(input) {
  var email = text_(input.email, 120, 'Enter their Google email.').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('That does not look like an email address.');
  var name = text_(input.name, 30, 'Enter their name.');
  if (byEmail_(email)) fail_('That email is already on the list.');
  return { id: newId_(), name: name, email: email, admin: false, active: true };
}

function byEmail_(email) {
  var key = emailKey_(email);
  return read_('Members').filter(function (m) { return m.email && emailKey_(m.email) === key; })[0];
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
