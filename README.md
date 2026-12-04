# TrimCircle

**A private, free web app for small-group weight-loss challenges.** It's built to replace a WhatsApp group where ~11 friends post their weight, water, meals and activity every day. Logging, photos, points and a monthly leaderboard all live in one place.

### ▶ [Try the live demo](https://navi-analyst.github.io/trimcircle/demo.html)
Sample data only, and nothing is saved. Use the one-tap buttons to sign in as the admin or as a member.

![TrimCircle screens: Today, Feed, Board, Admin](screenshots.png)

## Features
- **Daily log:** water, exercise minutes/steps, and up to 3 meal photos with a "balanced plate" checklist. Members can add to it all day, and it closes at midnight.
- **Weekly weigh-in** with a photo of the scale. Only the member and the admin see actual weights.
- **Group feed** with 👏 cheers, comments and a 🚩 "question this entry" button.
- **Points that are hard to game:** one entry per day, no backfilling, caps on every category, and weight-loss points capped at 4%/month so crash dieting doesn't pay.
- **Monthly awards:** 🏆 Habit Champion (most points) and 📉 Top Progress (highest % lost).
- **Admin tab:** review questioned entries, check scale photos, unlock members.
- **kg or lb:** stored in kg, shown in each person's preferred unit.
- 8 pm reminder email; meal photos auto-delete after 60 days.

## How points work
| Every day (max 17) | Points |
|---|---|
| Log submitted | 2 |
| Water: 1 per 2 glasses | max 4 |
| 30+ min exercise or 7,000+ steps | 3 |
| 60+ min exercise or 10,000+ steps | 5 |
| Meal photo: balanced plate / other | 2 / 1 (max 3 meals) |

| Weekly and monthly | Points |
|---|---|
| Weigh-in with scale photo (once a week) | 3 |
| Perfect week: logged all 7 days, Mon–Sun | 10 |
| 10 per 1% of body weight lost, up to 4% a month | max 40 |

## Privacy and security
- No servers, no API keys, no cost. It runs on **Google Apps Script + Google Sheets + Google Drive** in the group owner's own Google account.
- Members sign in with their name and a PIN. After 5 wrong PINs a name is locked for 15 minutes, and after 10 for 24 hours. The admin gets an email and can unlock it.
- The sign-in screen doesn't list member names.
- This repo contains **no member data.** Names, PINs and photos live only in the owner's Google Sheet and Drive.

## Run your own copy (free, ~20 minutes)
**Option 1: copy the template.** Open the [TrimCircle template](TEMPLATE_COPY_LINK), click **Make a copy**, then follow "Using a template copy" in [SETUP.md](SETUP.md).

**Option 2: from scratch.** Follow [SETUP.md](SETUP.md) using `Code.gs` and `Index.html` from this repo.

## Files
| File | What it is |
|---|---|
| `Code.gs` | Backend (Google Apps Script) |
| `Index.html` | App screens |
| `demo.html` | The live demo: the same code running in the browser with sample data |
| `SETUP.md` | Step-by-step setup guide |

## License
MIT. Built by Navi Murali ([@Navi-analyst](https://github.com/Navi-analyst)) with Claude.
