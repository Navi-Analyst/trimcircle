# TrimCircle: setup guide (about 20 minutes, free)

Do this on your PC in a web browser. There's no coding: you copy and paste two files and click buttons.

## 1. Create a Google account just for the app
- Go to accounts.google.com and create a new free Gmail account, for example `trimcircle.group@gmail.com`.
- **Why:** the women's data and photos stay out of your personal Drive, the app gets its own 15 GB, and your wife can share the login if she's admin.
- Stay signed in to **this** account for every step below.

## 2. Create the Google Sheet
- Go to **sheets.new**.
- Click "Untitled spreadsheet" at the top and rename it **TrimCircle Data**.

## 3. Open Apps Script and paste the code
1. In the Sheet menu: **Extensions → Apps Script**. A new tab opens. (If you start from script.google.com instead, that's fine too: `setup` creates the Sheet for you and prints its link.)
2. Click "Untitled project" at the top and rename it **TrimCircle**.
3. You'll see a file called **Code.gs**. Delete everything in it, then paste in the full contents of the `Code.gs` file I sent.
4. Click the **+** next to "Files" → **HTML**, and name it **Index**. It must be exactly `Index`, with a capital I and nothing after it.
5. Delete everything in that new file and paste in the full contents of `Index.html`.
6. Click the 💾 **Save** icon.

## 4. Set the time zone
- Click the ⚙️ **Project Settings** gear on the left.
- Set **Time zone** to the group's time zone (for example `(GMT-06:00) Central Time - Chicago`).
- This decides when "today" ends at midnight.

## 5. Run setup once
1. Go back to the **Editor** (`< >` icon on the left).
2. In the dropdown next to **▶ Run**, choose **setup**, then click **▶ Run**.
3. Google asks for permission: **Review permissions** → choose the TrimCircle Gmail account.
4. You'll see "Google hasn't verified this app". That's normal for your own scripts. Click **Advanced → Go to TrimCircle (unsafe) → Allow**.
5. Wait for "Execution completed". Your Sheet now has the tabs Members, Logs, WeighIns, Comments, Flags and Settings, and two new folders were created in Drive.

## 6. Add the members
In the Sheet, open the **Members** tab and replace the "Example Admin" row. Add one row per woman:

| Name | PIN | Email | IsAdmin | Active |
|---|---|---|---|---|
| Priya | 4827 | priya@gmail.com | TRUE | TRUE |
| Asha | 1593 | asha@gmail.com | FALSE | TRUE |

- **Name:** what she types to sign in (capitals and extra spaces don't matter). **Every name must be unique:** use "Priya K" and "Priya S" for two Priyas. A returning member must keep exactly the same name so her history connects.
- **PIN:** 4 digits, different for each woman. Send each woman her PIN privately. For extra safety you can switch to 6-digit PINs at any time by typing them here; no code change is needed.
- **Email:** optional. If filled in, she gets an 8 pm reminder email on days she hasn't logged.
- **IsAdmin:** TRUE for your wife (she reviews 🚩 questions and scale photos). **Fill in her Email** so she's alerted if someone gets locked out by wrong PINs.
- **Active:** set to FALSE to remove someone without deleting her history.

## 7. Turn on reminders and photo cleanup
- In Apps Script, choose **installTriggers** in the dropdown → **▶ Run**.
- This sets up the 8 pm reminder email and the nightly job that deletes meal photos older than 60 days.

## 8. Publish the app
1. Click **Deploy → New deployment**.
2. Click the ⚙️ next to "Select type" → **Web app**.
3. Description: `v1`. **Execute as: Me**. **Who has access: Anyone**.
4. Click **Deploy** and copy the **Web app URL**. That's the app's link.

"Anyone" means anyone with the link can see the sign-in screen. Nothing else is visible without a name and PIN.

## 9. Test, then share
- Open the link on your phone and sign in as your wife. Log water, add a meal photo, and do a weigh-in.
- Check the Feed and Board. Open the Sheet and you'll see the rows appear.
- Then share the link in the WhatsApp group. Each woman should open it and choose **Add to Home Screen**: in Safari it's the Share button, in Chrome it's the ⋮ menu.
- A grey Google bar at the top saying "This application was created by a Google Apps Script user" is normal.

## Wrong PINs and lockouts
- 5 wrong PINs on a name → that name is locked for 15 minutes. 10 → locked for 24 hours.
- The admin gets an email each time, and can tap **Unlock** in the Admin tab.
- If the wrong tries weren't her, give her a new PIN in the Members tab.

## Sample data (for trying it out)
- In Apps Script, run **loadDemoData** to fill the Sheet with 6 sample members and 3 weeks of activity. Sign in as **Demo Admin / 1111** or **Asha / 2222**.
- Run **clearDemoData** to wipe it and start fresh.
- Both are safe: they refuse to run on a Sheet that already has real data.

## Using a template copy
If you started from someone's TrimCircle template ("Make a copy"):
1. In your copy: **Extensions → Apps Script**.
2. Run **setup** and allow permissions. This creates the photo folders in *your* Drive.
3. Optional: run **loadDemoData** to refresh the sample data to today's dates and try it out.
4. Run **clearDemoData**, then add your real members (step 6 above).
5. Continue with steps 7–9.

## Updating the app later (same link)
When I send you new code: paste it in → Save → **Deploy → Manage deployments** → ✏️ edit → **Version: New version** → **Deploy**. The link stays the same.

## Where things live
- **Data:** the TrimCircle Data Sheet (one row per day per woman).
- **Meal photos:** Drive folder "TrimCircle Meal Photos". Viewable only via the exact link the app uses, and deleted after 60 days.
- **Scale photos:** Drive folder "TrimCircle Scale Photos (admin only)". Private; only the admin sees them in the app.
- **Space:** photos are shrunk to about 150 KB each, so roughly 150 MB a month for 11 women. That's about 1% of the free 15 GB.
