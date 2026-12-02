# Phone acceptance

App: https://pitchside-five-weld.vercel.app/

Settings: https://pitchside-five-weld.vercel.app/settings

Use a separate test tournament and test fixture. Do not log test goals against a real competition.

## 1. Install and sign in

Android: open the app in Chrome → browser menu → Install app.

iPhone: open the app in Safari → Share → Add to Home Screen → Open as Web App if shown → Add.

Open the new icon. In Settings, wait for **Offline ready**. For the cloud test, Settings must offer **Email me a sign-in link**. **LOCAL DEMO** means this build has no Supabase connection; demo goals cannot test live sync.

Request a sign-in email from the app you will score with. If an iPhone magic link opens Safari instead of the installed app, enter the email code in the installed app. This needs `{{ .Token }}` in the Supabase email template. Keep each scorer's work in the same installed app/browser.

## 2. Check scoring and the second phone

Sign in, create a test tournament, then add two teams, players and a fixture. Open the fixture and kick off. Keep the same tournament open on the second phone as a viewer.

- Tap **+ Goal**, then a scorer. The local score changes, and the viewer should receive the update without refreshing. Record the actual delay.
- Add an assist and check the player attribution on the second phone.
- Undo the last event. Check both scores return to their previous values.
- On each phone, check that all controls remain visible with the keyboard open and that result-image/PDF sharing works using the operating system's share sheet.

## 3. Check weak-data recovery

On the scoring phone, enable airplane mode. Log one test goal. The pending/offline indicator must remain visible. Close and reopen Pitchside from its icon: the queued goal must still be there. The viewer should not yet show that offline goal.

Reconnect and leave Pitchside open. Wait for pending actions to reach zero. The viewer should receive exactly one goal. Reload both phones and confirm the scores agree. If any action stays blocked, open Settings and record the error; do not discard the action or clear website data.

Repeat installation and scoring on both Android and iPhone. Record phone model/browser, whether installation/sign-in/sharing passed, observed live-update delay and whether offline replay produced exactly one goal. Physical acceptance is complete only after those checks succeed; browser automation does not establish phone timings.
