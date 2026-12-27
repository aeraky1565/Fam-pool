// Builds a page showing the real invitation in a phone inbox: node dev/email-mockup.js out.html
const fs = require('fs'), path = require('path');
const logic = fs.readFileSync(path.join(__dirname, '../app/Logic.gs'), 'utf8');
fs.writeFileSync(process.argv[2] || 'email-mockup.html', `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Family Pool invitation email</title>
<meta name="claude:search" content="Mockup of the invitation email Family Pool sends when someone is added. Shows the message in an inbox and opened on a phone, with fields to change the name, sender and personal note. Green header with numbered pool balls and a yellow join button.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:light-dark(#0f5a4d,#0b3f36);--card:light-dark(#fff,#1a2522);--ink:light-dark(#17211f,#e8efec);--soft:light-dark(#56655f,#9fb0aa);--line:light-dark(#d3dcd9,#30403b)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:#f3fbf8;font:16px/1.5 system-ui,sans-serif;overflow-x:clip}
main{max-width:1080px;margin:auto;padding:32px 16px 48px;display:grid;gap:28px;grid-template-columns:minmax(0,1fr)}
h1{font-size:32px;line-height:1.1;margin:0 0 10px;letter-spacing:-.02em}p{margin:0 0 20px;max-width:46ch}
label{display:grid;gap:5px;font-weight:650;margin-bottom:14px}
input,textarea{font:16px/1.4 system-ui,sans-serif;width:100%;min-height:46px;padding:10px 12px;border:0;border-radius:11px;background:var(--card);color:var(--ink)}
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
<section><h1>The invitation email</h1><p>This is what someone sees when you add them. Change the details to try it.</p>
<label>Their name<input id="who" maxlength="30" value="Uncle Joe"></label>
<label>Invited by<input id="by" maxlength="30" value="Mom"></label>
<label>Personal note (optional)<textarea id="extra" rows="3" maxlength="300">We miss you at dinner. Come lose some points!</textarea></label></section>
<section><small>In their inbox</small><div class="phone"><div class="item"><div class="face">F</div><b>Family Pool</b><span>9:41 AM</span><b class="cut" id="s1"></b><span class="cut" id="peek"></span></div></div></section>
<section><small>Opened</small><div class="phone"><h2 id="s2"></h2><div class="item opened"><div class="face">F</div><b>Family Pool</b><span>9:41 AM</span><span class="wide">from your Gmail address, to joe@example.com</span></div><div id="mail"></div></div></section>
</main><script>{
${logic}
const $ = id => document.getElementById(id);
const draw = () => {
  const v = { name: $('who').value.trim() || 'there', from: $('by').value.trim() || 'Someone', email: 'joe@example.com', link: '#', note: $('extra').value.trim() };
  $('s1').textContent = $('s2').textContent = v.from + ' invited you to Family Pool';
  $('peek').textContent = 'Hi ' + v.name + ', It is where we bet on everyday things, like who falls asleep first';
  $('mail').innerHTML = inviteHtml_(v);
};
document.addEventListener('input', draw);
$('mail').addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); });
draw();
const hot = window.claude?.hot;
document.addEventListener('input', () => hot?.snapshot?.(() => ({ who: $('who').value, by: $('by').value, extra: $('extra').value })));
hot?.ready?.(d => { for (const k of ['who', 'by', 'extra']) if (typeof d?.[k] === 'string') $(k).value = d[k]; draw(); });
}</script></body></html>`);
