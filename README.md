# Family Pool

A private Google Apps Script web app where family members post bets, vote, and
optionally wager a few points. Bets go to everyone by default, or to a saved group or
hand-picked people. Points are just for
bragging rights: there is no money or payment anywhere.

## How it works

- **Points:** put 0 to 25 whole points on a bet. New bets start at up to 10 each; the poster can choose 5, 25 or just votes. Losing points are shared among the winners in proportion to what each risked. If nobody wagered on the winner, or nobody wagered against it, all points are returned. A vote with no wager counts toward your record only.
- **Secret ballot:** picks and wagers stay hidden until voting closes, even from the poster and admins. Until then people see only who has voted and the total points. The poster can choose to show picks as they come in instead.
- **Adding people later:** bets for everyone include new members automatically. On a bet for a group or picked people, whoever posted it can add people while voting is open, but not remove them.
- **Double Down:** once a week (Monday to Sunday), each person can double one wager, win or lose. It stays hidden until the reveal, and a bet that is called off gives it back.
- **Challenges:** one person challenges another, and both put down the same points. "I lost" settles it. "I won" needs the other side to agree, or a ruling from an admin who is not in it. Everyone can see challenges.
- **Seasons:** standings restart each month and the top person is that month's champion. Only challenges and bets open to everyone count, so the whole family sees the same table. All-time standings are kept too.
- **Result deadline (optional):** a bet or challenge can promise a result by a date. If it is missed, the bet is marked overdue and the people responsible are told in their next email, if they have those turned on. It is never cancelled automatically, so stalling does not save a losing wager. Any admin can enter a late result, except in their own challenge.
- **Joining:** when an admin adds someone, the app emails them an invitation with the link. Anyone else can suggest a person, who gets in only once an admin approves.
- **Profile:** everyone can change their name, choose how often they get each kind of email (right away, daily, weekly or never), and delete themselves. Deleting removes the name and email from the app and the sheet's current data; finished bets stay under "Former member" so scores do not change. Text people typed into bets, sent emails and the spreadsheet's version history are not erased.
- **Email:** three kinds: things waiting on you, new bets, and results. Admins have a fourth, sent right away unless they change it, when someone they added signs in for the first time. The rest start at never; each person turns on what they want under Profile. Daily and weekly emails go out around 9 in the morning, only when there is something new, and each waiting item is mentioned once (again if it becomes overdue). Personal Google accounts can send to about 100 recipients a day.
- **Lists:** Bets are split into Open, Awaiting result and Finished. A yellow count means something there is waiting on you.
- **Results:** the person who posted a bet closes voting, then enters the result. Only an admin can correct it afterwards.
- **Privacy:** people outside a group bet never receive it, including admins. Admins can see, edit and delete every group, but see a group's bets only if they are in it, and only bets posted after they joined. The owner of the spreadsheet can still open the raw data.

## Why there are two scripts

Google only reveals a personal Gmail visitor's address to a script that runs *as
that visitor*, but such a script would need the data spreadsheet shared with the
whole family. So `gate/` runs as the visitor, reads only their email, and passes a
signed, single-use ticket to `app/`, which runs as you and keeps the spreadsheet private.

## Set up (once)

After this, every change merged to `main` deploys itself. Use the Google account that will own the pool.

1. **Turn on the Apps Script API** at [script.google.com/home/usersettings](https://script.google.com/home/usersettings).
2. **Create two empty projects** at [script.google.com](https://script.google.com): `Family Pool` and `Family Pool sign-in`. Copy each one's **Script ID** from Project Settings. No need to copy any code.
3. **Get a deploy login.** In [Cloud Shell](https://shell.cloud.google.com) (a terminal in your browser), or any computer with Node 20 or later, run the command below. Open the link it prints and approve. The browser then lands on a page that will not load, which is expected: copy that page's full address back into the terminal.
   ```
   git clone https://github.com/aeraky1565/Fam-pool && Fam-pool/deploy/login.sh
   ```
4. **Add three repository secrets** on GitHub, under Settings > Secrets and variables > Actions:

   | Secret | Value |
   |---|---|
   | `CLASPRC_JSON` | the text `login.sh` printed |
   | `APP_SCRIPT_ID` | Script ID of `Family Pool` |
   | `GATE_SCRIPT_ID` | Script ID of `Family Pool sign-in` |

5. **Deploy:** merge to `main`, or run "Deploy to Google Apps Script" from the Actions tab.
6. **Approve the app.** Reload the `Family Pool` project, open `Code.gs`, run `setup` and approve access. It lets the app send email as you, schedules a daily check for overdue results, creates a `Family Pool data` spreadsheet, makes you the admin, and saves an `AUTH_SECRET` under Project Settings > Script properties. Google requires a person for this step.
7. **Connect the two.** Each project's link is under Deploy > Manage deployments. Under Project Settings > Script properties, add:
   - in `Family Pool sign-in`: `AUTH_SECRET` (same value as in `Family Pool`) and `APP_URL` (the `Family Pool` link)
   - in `Family Pool`: `GATE_URL` (the `Family Pool sign-in` link)
8. Open the `Family Pool` link, sign in, and add your family under **People**. Send them that same link.

If a later change needs a new Google permission, run `setup` again to approve it.

The deploy login can change any Apps Script project in that Google account, so treat it like a password.
It cannot read your email, Drive or spreadsheets directly, but code it deploys runs with whatever you approve in step 6. To cancel
it, remove clasp at [myaccount.google.com/connections](https://myaccount.google.com/connections) and delete the secret.

Do not share either script project or the spreadsheet: anyone who can open them can read `AUTH_SECRET` or edit the data.

## The spreadsheet

`Family Pool data` is the app's only database. Its **Summary** tab is a plain-English
report of every bet, pick and standing, **private group bets included**, so keep
the sheet to yourself. Secret picks are hidden there
while voting is open and appear at the first change after it closes, but the raw Picks tab
always has them. The tab is rebuilt after every change made in the app, and anything
typed there is overwritten. The other tabs are the raw data the app reads; if you edit
those by hand, run `setup` again to refresh the Summary.

## Good to know

- Weeks and months follow `timeZone` in the main app's `appsscript.json`. It is set to New York time; change it if you live elsewhere.
- To allow bigger wagers, change `STAKE_LIMIT` at the top of `Code.gs`.
- To make someone else an admin, use Edit next to their name under People.
- If Google shows "unable to open the file" or uses the wrong account, the person is probably signed in to several Google accounts. A private window with one account fixes it.
- To sign everyone out, change `AUTH_SECRET` to the same new value in both projects.

## Development

No packages to install; needs Node 22 or later.

```
node --test dev/server.test.js   # rules, permissions, sign-in
node dev/preview.js              # try it at http://localhost:8080 as any family member
node dev/mockup.js mockup.html    # the same app as one clickable page, no server
```

All three run the real scripts against small stand-ins for Google's services.
