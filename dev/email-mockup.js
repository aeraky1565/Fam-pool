// Builds a page showing the real invitation in a phone inbox: node dev/email-mockup.js out.html
const fs = require('fs'), path = require('path');
const logic = fs.readFileSync(path.join(__dirname, '../app/Logic.gs'), 'utf8');
fs.writeFileSync(process.argv[2] || 'email-mockup.html', `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Family Pool emails</title>
<meta name="claude:search" content="Mockup of every email Family Pool sends, picked from a list: invitations, new bets, challenges, results, the Monday summary and more. Shows each in an inbox and opened on a phone, with fields to change the names and the personal note. Green header with numbered pool balls and a yellow button.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:light-dark(#0f5a4d,#0b3f36);--card:light-dark(#fff,#1a2522);--ink:light-dark(#17211f,#e8efec);--soft:light-dark(#56655f,#9fb0aa);--line:light-dark(#d3dcd9,#30403b)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:#f3fbf8;font:16px/1.5 system-ui,sans-serif;overflow-x:clip}
main{max-width:1080px;margin:auto;padding:32px 16px 48px;display:grid;gap:28px;grid-template-columns:minmax(0,1fr)}
h1{font-size:32px;line-height:1.1;margin:0 0 10px;letter-spacing:-.02em}p{margin:0 0 20px;max-width:46ch}
label{display:grid;gap:5px;font-weight:650;margin-bottom:14px}
label[hidden]{display:none}input,textarea,select{font:16px/1.4 system-ui,sans-serif;width:100%;min-height:46px;padding:10px 12px;border:0;border-radius:11px;background:var(--card);color:var(--ink)}
:focus-visible{outline:3px solid #ffd23f;outline-offset:2px}
.phone{background:var(--card);color:var(--ink);border-radius:26px;overflow:hidden;width:100%;max-width:400px;margin:auto;box-shadow:0 18px 50px rgb(0 0 0/.35)}
.item{display:grid;grid-template-columns:42px 1fr auto;gap:0 12px;padding:14px 16px;border-bottom:1px solid var(--line);font-size:15px}
.face{grid-row:span 3;width:42px;height:42px;border-radius:50%;background:#0f5a4d;color:#fff;display:grid;place-items:center;font-weight:700}
.item span{color:var(--soft);font-size:14px}.cut{grid-column:2/-1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wide{grid-column:2/-1;overflow-wrap:anywhere}
h2{font-size:21px;line-height:1.25;margin:0;padding:18px 16px 4px;overflow-wrap:anywhere}.opened{border:0}
small{display:block;font-size:14px;margin:0 0 8px;text-align:center}
@media(min-width:860px){main{grid-template-columns:300px 1fr 1fr;align-items:start}.phone{max-width:none}}
</style></head><body><main>
<section><h1>Family Pool emails</h1><p>Pick an email, then change the details to try it.</p>
<label>Which email?<select id="kind">${[['bet', 'New bet'], ['added', 'Added to a bet'], ['challenge', 'Challenge'], ['yes', 'Challenge accepted'], ['no', 'Challenge declined'], ['claim', '“I won” on a challenge'], ['overdue', 'Overdue result'], ['won', 'Result: you won'], ['lost', 'Result: you lost'], ['called', 'Result: right, no points'], ['digest', 'Monday summary'], ['suggested', 'Someone suggested (admins)'], ['joined', 'Someone joined (admins)'], ['invite', 'Invitation']].map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('')}</select></label>
<label id="whoBox">Their name<input id="who" maxlength="30" value="Uncle Joe"></label>
<label id="byBox"><span id="byLabel">Who it is about</span><input id="by" maxlength="30" value="Mom"></label>
<label id="noteBox">Personal note (optional)<textarea id="extra" rows="3" maxlength="300">We miss you at dinner. Come lose some points!</textarea></label></section>
<section><small>In their inbox</small><div class="phone"><div class="item"><div class="face">F</div><b>Family Pool</b><span>9:41 AM</span><b class="cut" id="s1"></b><span class="cut" id="peek"></span></div></div></section>
<section><small>Opened</small><div class="phone"><h2 id="s2"></h2><div class="item opened"><div class="face">F</div><b>Family Pool</b><span>9:41 AM</span><span class="wide" id="to">from your Gmail address, to joe@example.com</span></div><div id="mail"></div></div></section>
</main><script>{
${logic}
const $ = id => document.getElementById(id);
const draw = () => {
  const k = $('kind').value, from = $('by').value.trim() || 'Someone', name = $('who').value.trim() || 'Someone', email = 'joe@example.com';
  const snow = { title: 'Will it snow by Friday?', options: ['Yes', 'No', 'Only a few flakes'], maxStake: 10 }, dare = 'You will fall asleep during the movie';
  const cards = {
    bet: ['New bet: ' + snow.title, () => CARDS.bet(from, snow)],
    added: [from + ' added you to a bet: ' + snow.title, () => CARDS.bet(from, snow, true)],
    challenge: [from + ' challenged you', () => CARDS.challenge(from, dare, 5)],
    yes: [from + ' accepted your challenge', () => CARDS.answer(from, dare, true)],
    no: [from + ' declined your challenge', () => CARDS.answer(from, dare, false)],
    claim: [from + ' says they won your challenge', () => CARDS.claim(from, dare)],
    overdue: ['Who won? A result is overdue', () => CARDS.overdue(snow.title, false)],
    won: ['Result: ' + snow.title, () => CARDS.result(snow.title, 'Yes', 8, true)],
    lost: ['Result: ' + snow.title, () => CARDS.result(snow.title, 'No', -5, false)],
    called: ['Result: ' + snow.title, () => CARDS.result(snow.title, 'Yes', 0, true)],
    digest: ['Your Family Pool update', () => CARDS.digest([['Waiting on you', [from + ' challenged you: ' + dare, 'Enter the result: Does the turkey come out on time?']],
      ['New bets to vote on', [snow.title + ' (from ' + from + ')', 'How many times will the smoke alarm go off? (from Grandpa)']], ['Results', ['Who falls asleep first? Dad. You won 3.']]])],
    suggested: [from + ' wants to invite ' + name, () => CARDS.suggested(from, name, email)]
  };
  const person = ['invite', 'joined', 'suggested'].includes(k);
  $('noteBox').hidden = k !== 'invite'; $('whoBox').hidden = !person;
  $('byBox').hidden = ['overdue', 'won', 'lost', 'called'].includes(k);
  $('byLabel').textContent = k === 'suggested' ? 'Suggested by' : person ? 'Invited by' : 'Who it is about';
  $('to').textContent = 'from your Gmail address, to ' + (k === 'invite' ? email : ['joined', 'suggested'].includes(k) ? 'admins' : 'anyone who turned this on');
  let subject, peek, html;
  if (k === 'invite') {
    subject = from + ' invited you to Family Pool'; peek = 'Hi ' + name + ', It is where we bet on the big questions in life';
    html = inviteHtml_({ name, from, email, link: '#', note: $('extra').value.trim() });
  } else if (k === 'joined') {
    subject = name + ' joined Family Pool'; peek = name + ' is in! ' + email;
    html = joinedHtml_({ name, email, by: from, link: '#', people: 7, bets: 3 });
  } else {
    const c = cards[k][1]();
    subject = cards[k][0]; peek = [c.title, c.lead, c.bet].filter(Boolean).join(' '); html = cardHtml_(c, '#');
  }
  $('s1').textContent = $('s2').textContent = subject; $('peek').textContent = peek; $('mail').innerHTML = html;
};
document.addEventListener('input', draw);
$('mail').addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); });
draw();
const hot = window.claude?.hot;
document.addEventListener('input', () => hot?.snapshot?.(() => ({ kind: $('kind').value, who: $('who').value, by: $('by').value, extra: $('extra').value })));
hot?.ready?.(d => { for (const k of ['kind', 'who', 'by', 'extra']) if (typeof d?.[k] === 'string') $(k).value = d[k]; draw(); });
}</script></body></html>`);
