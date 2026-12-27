/**
 * The plain-English Summary tab, for the spreadsheet's owner. It is a report:
 * rebuilt after every change and never read back by the app. It covers EVERY
 * bet, private ones included.
 */
var SUMMARY_COLS = 9;

/** The change itself is already saved, so a failed report must not look like a failed bet. */
function refreshSummary_() {
  try { writeSummary_(); } catch (err) { console.error(err && err.stack || err); }
}

function writeSummary_() {
  var rows = summaryRows_(read_('Members'), read_('Pools'), read_('Picks'));
  var ss = book_();
  var sheet = ss.getSheetByName('Summary') || ss.insertSheet('Summary', 0);
  sheet.clear();
  var range = sheet.getRange(1, 1, rows.length, SUMMARY_COLS);
  range.setValues(rows.map(function (r) {
    return blank_().map(function (_, i) {
      var v = r.cells[i];
      return v === undefined || v === '' ? '' : typeof v === 'number' ? v : "'" + v;
    });
  }));
  range.setFontWeights(rows.map(function (r) {
    return blank_().map(function () { return r.bold ? 'bold' : 'normal'; });
  }));
}

function blank_() {
  var a = [];
  for (var i = 0; i < SUMMARY_COLS; i++) a.push('');
  return a;
}

function summaryRows_(members, pools, picks) {
  var names = {}, rows = [];
  members.forEach(function (m) { names[m.id] = m.name + (m.active || m.left || m.pending ? '' : ' (removed)'); });
  function name(id) { return names[id] || 'Unknown'; }
  function add(cells, bold) { rows.push({ cells: cells, bold: !!bold }); }

  add(['Family Pool summary'], true);
  add(['Updated ' + time_(new Date()) + '. Includes private bets. Anything typed here is overwritten.']);

  var season = season_(members, pools, picks);
  add([]);
  add(['Season ' + season.month + ' (bets open to everyone)'], true);
  add(['Person', 'Points won or lost', 'Right calls', 'Total calls'], true);
  season.standings.forEach(function (s) { add([name(s.id), s.net, s.right, s.calls]); });
  if (!season.standings.length) add(['No results yet this month']);
  if (season.champions.length) {
    add([]);
    add(['Past champions'], true);
    season.champions.forEach(function (c) { add([c.month, c.ids.map(name).join(' and '), c.net]); });
  }

  add([]);
  add(['All-time standings'], true);
  add(['Person', 'Points won or lost', 'Right calls', 'Total calls'], true);
  var standings = standings_(members, pools, picks);
  standings.forEach(function (s) { add([name(s.id), s.net, s.right, s.calls]); });
  if (!standings.length) add(['No results yet']);

  add([]);
  add(['Bets, newest first'], true);
  add(['Bet', 'Who can see it', 'Posted by', 'Status', 'Result', 'Person', 'Pick', 'Points wagered', 'Points won or lost'], true);
  var byPool = groupBy_(picks, 'poolId');
  pools.slice().reverse().forEach(function (p) {
    var who = p.audience === '*' ? 'Everyone' : p.audienceName + ': ' + p.audience.map(name).join(', ');
    var status = p.status === 'offered' ? 'Challenge, waiting for ' + name(p.opponentId)
      : p.status === 'settled' ? 'Settled by ' + name(p.settledBy)
      : p.status === 'void' ? 'Called off by ' + name(p.settledBy)
      : p.status === 'closed' ? 'Picks closed, waiting for a result'
      : p.closesAt ? 'Picks close ' + time_(new Date(p.closesAt)) : 'Open';
    var bet = [p.title, who, name(p.creatorId), status, p.status === 'settled' ? p.options[p.outcome] : ''];
    if (p.status === 'open' || p.status === 'closed') {
      if (isOverdue_(p, Date.now())) status += '. RESULT OVERDUE';
      else if (p.dueAt) status += '. Result due ' + time_(new Date(p.dueAt));
    }
    var mine = byPool[p.id] || [], secret = isSecret_(p, Date.now());
    var net = netFor_(p, mine);
    if (!mine.length) add(bet.concat(p.opponentId ? 'Not accepted' : 'No votes yet'));
    mine.forEach(function (k) {
      if (secret) return add(bet.concat(name(k.memberId), 'Secret until picks close'));
      add(bet.concat(name(k.memberId), p.options[k.option] + (k.doubledAt ? ' (Double Down)' : ''), points_(k),
        p.status === 'settled' ? net[k.memberId] || 0 : ''));
    });
  });
  if (!pools.length) add(['No bets yet']);
  return rows;
}

function time_(date) { return Utilities.formatDate(date, Session.getScriptTimeZone(), 'MMM d, yyyy h:mm a z'); }
