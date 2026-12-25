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
  var rows = summaryRows_(read_('Members'), read_('Pools'), read_('Picks'), read_('Payments'));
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

function summaryRows_(members, pools, picks, payments) {
  var names = {}, rows = [];
  members.forEach(function (m) { names[m.id] = m.name + (m.active ? '' : ' (removed)'); });
  function name(id) { return names[id] || 'Unknown'; }
  function add(cells, bold) { rows.push({ cells: cells, bold: !!bold }); }
  var unit = PropertiesService.getScriptProperties().getProperty('UNIT') || 'pts';

  add(['Family Pool summary'], true);
  add(['Updated ' + time_(new Date()) + '. Amounts in ' + unit + '. Includes private bets. Anything typed here is overwritten.']);

  add([]);
  add(['Who owes whom'], true);
  add(['Person', 'Owes', 'Amount'], true);
  var transfers = allTransfers_(pools, picks), before = rows.length;
  members.forEach(function (m) {
    var tabs = tabsFor_(m.id, transfers, payments);
    Object.keys(tabs).forEach(function (id) {
      if (tabs[id] > 0) add([name(id), name(m.id), tabs[id] / 100]);
    });
  });
  if (rows.length === before) add(['Everyone is square']);

  add([]);
  add(['Standings'], true);
  add(['Person', 'Won or lost', 'Right calls', 'Total calls'], true);
  var standings = standings_(members, pools, picks);
  standings.forEach(function (s) { add([name(s.id), s.net / 100, s.right, s.calls]); });
  if (!standings.length) add(['No results yet']);

  add([]);
  add(['Bets, newest first'], true);
  add(['Bet', 'Who can see it', 'Posted by', 'Status', 'Result', 'Person', 'Pick', 'Wager', 'Won or lost'], true);
  var byPool = groupBy_(picks, 'poolId');
  pools.slice().reverse().forEach(function (p) {
    var who = p.audience === '*' ? 'Everyone' : p.audienceName + ': ' + p.audience.map(name).join(', ');
    var status = p.status === 'settled' ? 'Settled by ' + name(p.settledBy)
      : p.status === 'void' ? 'Called off by ' + name(p.settledBy)
      : p.status === 'closed' ? 'Picks closed, waiting for a result'
      : p.closesAt ? 'Picks close ' + time_(new Date(p.closesAt)) : 'Open';
    var bet = [p.title, who, name(p.creatorId), status, p.status === 'settled' ? p.options[p.outcome] : ''];
    var mine = byPool[p.id] || [];
    var net = netByMember_(transfersFor_(p, mine));
    if (!mine.length) add(bet.concat('No votes yet'));
    mine.forEach(function (k) {
      add(bet.concat(name(k.memberId), p.options[k.option], k.stake / 100,
        p.status === 'settled' ? (net[k.memberId] || 0) / 100 : ''));
    });
  });
  if (!pools.length) add(['No bets yet']);
  return rows;
}

function time_(date) { return Utilities.formatDate(date, Session.getScriptTimeZone(), 'MMM d, yyyy h:mm a z'); }
