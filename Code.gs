/**
 * TrimCircle v1 — private group weight-loss challenge.
 * Backend for Google Apps Script. All data lives in the Google Sheet this
 * script is attached to; photos live in two Google Drive folders.
 *
 * One-time setup: run setup(), fill the Members tab, run installTriggers(),
 * then Deploy > New deployment > Web app.
 */

// ---------- Settings you can change ----------
const PHOTO_KEEP_DAYS = 60;      // meal photos are deleted after this many days
const REMINDER_HOUR = 20;        // 8 pm reminder email to anyone who hasn't logged
const FEED_DAYS = 3;             // feed shows today + the previous 2 days
const LOCK_SHORT_AFTER = 5;      // wrong PINs before a 15-minute lock
const LOCK_LONG_AFTER = 10;      // wrong PINs before a 24-hour lock

// ---------- Sheet layout ----------
const SHEETS = {
  Members:  ['Name', 'PIN', 'Email', 'IsAdmin', 'Active'],
  Logs:     ['Date', 'Name', 'Water', 'ActivityMin', 'Steps', 'MealPhotos', 'UpdatedAt', 'Removed', 'RemovedNote'],
  WeighIns: ['Date', 'Name', 'WeightKg', 'ScalePhotoId', 'Week', 'CreatedAt', 'Removed'],
  Comments: ['Id', 'LogKey', 'Name', 'Text', 'CreatedAt'],
  Flags:    ['Id', 'LogKey', 'FlaggedBy', 'Reason', 'Status', 'CreatedAt', 'ResolvedBy'],
  Settings: ['Key', 'Value']
};

// =====================================================================
// Web app entry
// =====================================================================
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('TrimCircle')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

// =====================================================================
// One-time setup (run from the Apps Script editor)
// =====================================================================
function setup() {
  let ss = ss_();
  if (!ss) {
    // Script was created on its own (not from a Sheet): create the data Sheet now.
    ss = SpreadsheetApp.create('TrimCircle Data');
    PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  }
  Object.keys(SHEETS).forEach(function (name) {
    let s = ss.getSheetByName(name);
    if (!s) s = ss.insertSheet(name);
    // Plain-text format so dates and PINs (e.g. 0123) are stored exactly as typed.
    s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).setNumberFormat('@');
    s.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    s.setFrozenRows(1);
  });
  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);

  // Photo folders. If this Sheet is a copy of someone else's, their folders
  // aren't reachable, so new ones are created in your own Drive.
  [['MealFolderId', 'TrimCircle Meal Photos'], ['ScaleFolderId', 'TrimCircle Scale Photos (admin only)']]
    .forEach(function (f) {
      let ok = false;
      const id = setting_(f[0]);
      if (id) { try { DriveApp.getFolderById(id).getName(); ok = true; } catch (e) { ok = false; } }
      if (!ok) setSetting_(f[0], DriveApp.createFolder(f[1]).getId());
    });

  const m = ss.getSheetByName('Members');
  if (m.getLastRow() < 2) {
    m.getRange(2, 1, 1, 5).setValues([['Example Admin', '1234', '', 'TRUE', 'TRUE']]);
  }
  ss.setActiveSheet(m);
  Logger.log('Setup done. Your data Sheet: ' + ss.getUrl());
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['sendReminders', 'cleanupPhotos'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendReminders').timeBased().everyDays(1).atHour(REMINDER_HOUR).create();
  ScriptApp.newTrigger('cleanupPhotos').timeBased().everyDays(1).atHour(3).create();
}

// =====================================================================
// Public API (called from the app)
// =====================================================================
function login(a) {
  const me = auth_(a);
  return { name: me.name, isAdmin: me.isAdmin };
}

function getToday(a) {
  const me = auth_(a);
  const date = today_();
  const row = rows_('Logs').find(function (r) { return r.Date === date && r.Name === me.name; });
  const log = row ? logView_(row) : null;
  const week = mondayOf_(date);
  const weighed = rows_('WeighIns').some(function (w) {
    return w.Name === me.name && w.Week === week && w.Removed !== 'TRUE';
  });
  return { date: date, log: log, points: log ? log.points : 0, weighedThisWeek: weighed };
}

function saveLog(a, p) {
  const me = auth_(a);
  return withLock_(function () {
    const date = today_();
    const s = sheet_('Logs');
    const row = rows_('Logs').find(function (r) { return r.Date === date && r.Name === me.name; });
    const meals = row ? parseMeals_(row.MealPhotos) : [];
    (p.newMeals || []).slice(0, Math.max(0, 3 - meals.length)).forEach(function (m) {
      meals.push({ id: savePhoto_(m.data, me.name, 'meal'), b: !!m.balanced });
    });
    const vals = [
      date, me.name,
      clampInt_(p.water, 0, 20), clampInt_(p.activityMin, 0, 300), clampInt_(p.steps, 0, 60000),
      JSON.stringify(meals), nowIso_(),
      row ? row.Removed : '', row ? row.RemovedNote : ''
    ];
    if (row) writeRow_(s, row._row, vals); else appendRow_(s, vals);
    return getToday(a);
  });
}

function saveWeighIn(a, p) {
  const me = auth_(a);
  let kg = Number(p.weight);
  if (p.unit === 'lb') kg = kg * 0.45359237;
  kg = Math.round(kg * 100) / 100;   // 2 decimals so 180.0 lb shows back as 180.0 lb
  if (!(kg >= 30 && kg <= 300)) throw new Error('Please enter a valid weight.');
  if (!p.photo) throw new Error('A photo of the scale is required.');
  return withLock_(function () {
    const date = today_();
    const week = mondayOf_(date);
    const s = sheet_('WeighIns');
    const old = rows_('WeighIns').find(function (w) {
      return w.Name === me.name && w.Week === week && w.Removed !== 'TRUE';
    });
    const photoId = savePhoto_(p.photo, me.name, 'scale');
    const vals = [date, me.name, String(kg), photoId, week, nowIso_(), ''];
    if (old) {
      trashFile_(old.ScalePhotoId);
      writeRow_(s, old._row, vals);
    } else {
      appendRow_(s, vals);
    }
    return getToday(a);
  });
}

function getFeed(a) {
  const me = auth_(a);
  const from = addDays_(today_(), -(FEED_DAYS - 1));
  const comments = rows_('Comments').filter(function (c) { return c.LogKey.slice(0, 10) >= from; });
  const flags = rows_('Flags');
  const weighIns = rows_('WeighIns').filter(function (w) { return w.Removed !== 'TRUE'; });
  const posts = rows_('Logs').filter(function (r) { return r.Date >= from; }).map(function (r) {
    const v = logView_(r);
    const mine = comments.filter(function (c) { return c.LogKey === v.key; });
    v.cheers = mine.filter(function (c) { return c.Text === '👏'; }).length;
    v.cheeredByMe = mine.some(function (c) { return c.Text === '👏' && c.Name === me.name; });
    v.comments = mine.filter(function (c) { return c.Text !== '👏'; })
      .map(function (c) { return { name: c.Name, text: c.Text }; });
    v.weighed = weighIns.some(function (w) { return w.Name === v.name && w.Week === mondayOf_(v.date); });
    v.mine = v.name === me.name;
    v.flaggedByMe = flags.some(function (f) { return f.LogKey === v.key && f.FlaggedBy === me.name; });
    return v;
  });
  posts.sort(function (x, y) { return (y.date + y.updatedAt).localeCompare(x.date + x.updatedAt); });
  return posts;
}

function addComment(a, logKey, text) {
  const me = auth_(a);
  text = String(text || '').trim().slice(0, 280);
  if (!text) return getFeed(a);
  return withLock_(function () {
    if (text === '👏') {
      const already = rows_('Comments').some(function (c) {
        return c.LogKey === logKey && c.Name === me.name && c.Text === '👏';
      });
      if (already) return getFeed(a);
    }
    appendRow_(sheet_('Comments'), [Utilities.getUuid(), logKey, me.name, text, nowIso_()]);
    return getFeed(a);
  });
}

function flagLog(a, logKey, reason) {
  const me = auth_(a);
  if (logKey.split('|')[1] === me.name) throw new Error("You can't question your own entry.");
  return withLock_(function () {
    const dup = rows_('Flags').some(function (f) {
      return f.LogKey === logKey && f.FlaggedBy === me.name && f.Status === 'open';
    });
    if (!dup) {
      appendRow_(sheet_('Flags'), [Utilities.getUuid(), logKey, me.name,
        String(reason || '').trim().slice(0, 200), 'open', nowIso_(), '']);
    }
    return getFeed(a);
  });
}

function getBoard(a, month) {
  auth_(a);
  month = month || today_().slice(0, 7);
  const stats = monthStats_(month);
  const ranked = stats.slice().sort(function (x, y) { return y.total - x.total; });
  const topPts = ranked.length ? ranked[0].total : 0;
  // Top Progress: % lost counts up to 4% a month (so crash dieting doesn't win);
  // ties go to whoever has more points.
  const prog = stats.filter(function (s) { return s.pct !== null && s.pct > 0; })
    .sort(function (x, y) { return (Math.min(y.pct, 4) - Math.min(x.pct, 4)) || (y.total - x.total); });
  const best = prog[0];
  const progress = best ? prog.filter(function (s) {
    return Math.min(s.pct, 4) === Math.min(best.pct, 4) && s.total === best.total;
  }) : [];
  return {
    month: month,
    rows: ranked,
    champion: topPts > 0 ? ranked.filter(function (s) { return s.total === topPts; }).map(function (s) { return s.name; }) : [],
    progress: progress.map(function (s) { return s.name; }),
    topPct: best ? best.pct : null
  };
}

function getMe(a) {
  const me = auth_(a);
  const month = today_().slice(0, 7);
  const mine = monthStats_(month).find(function (s) { return s.name === me.name; });
  const weighIns = rows_('WeighIns')
    .filter(function (w) { return w.Name === me.name && w.Removed !== 'TRUE'; })
    .map(function (w) { return { date: w.Date, kg: Number(w.WeightKg) }; })
    .sort(function (x, y) { return y.date.localeCompare(x.date); });
  return { name: me.name, isAdmin: me.isAdmin, month: month, stats: mine, weighIns: weighIns };
}

// ---------- Admin ----------
function adminGet(a) {
  requireAdmin_(a);
  const logs = rows_('Logs');
  const flags = rows_('Flags').filter(function (f) { return f.Status === 'open'; }).map(function (f) {
    const r = logs.find(function (l) { return l.Date + '|' + l.Name === f.LogKey; });
    return { id: f.Id, by: f.FlaggedBy, reason: f.Reason, at: f.CreatedAt, log: r ? logView_(r) : null };
  });
  const since = addDays_(today_(), -13);
  const weighIns = rows_('WeighIns').filter(function (w) { return w.Date >= since; })
    .map(function (w) {
      return { key: w.Date + '|' + w.Name, date: w.Date, name: w.Name, kg: Number(w.WeightKg),
               photoId: w.ScalePhotoId, removed: w.Removed === 'TRUE' };
    })
    .sort(function (x, y) { return y.date.localeCompare(x.date); });
  return { flags: flags, weighIns: weighIns, locks: locks_(), sheetUrl: ss_().getUrl() };
}

function adminUnlock(a, name) {
  requireAdmin_(a);
  PropertiesService.getScriptProperties().deleteProperty(lockKey_(name));
  return adminGet(a);
}

function adminPhoto(a, id) {
  requireAdmin_(a);
  const blob = DriveApp.getFileById(id).getBlob();
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

function adminResolveFlag(a, flagId, action) {
  const me = requireAdmin_(a);
  return withLock_(function () {
    const f = rows_('Flags').find(function (x) { return x.Id === flagId; });
    if (!f) throw new Error('Flag not found.');
    if (action === 'remove') {
      const l = rows_('Logs').find(function (r) { return r.Date + '|' + r.Name === f.LogKey; });
      if (l) {
        const s = sheet_('Logs');
        const col = SHEETS.Logs.indexOf('Removed') + 1;
        s.getRange(l._row, col, 1, 2).setValues([['TRUE', 'Removed by ' + me.name + ': ' + f.Reason]]);
      }
    }
    sheet_('Flags').getRange(f._row, SHEETS.Flags.indexOf('Status') + 1, 1, 1)
      .setValue(action === 'remove' ? 'points removed' : 'dismissed');
    sheet_('Flags').getRange(f._row, SHEETS.Flags.indexOf('ResolvedBy') + 1, 1, 1).setValue(me.name);
    // Close any other open flags on the same entry too.
    rows_('Flags').forEach(function (x) {
      if (x.LogKey === f.LogKey && x.Status === 'open') {
        sheet_('Flags').getRange(x._row, SHEETS.Flags.indexOf('Status') + 1, 1, 1).setValue('closed');
      }
    });
    return adminGet(a);
  });
}

function adminSetWeighInRemoved(a, key, removed) {
  requireAdmin_(a);
  return withLock_(function () {
    const w = rows_('WeighIns').find(function (r) { return r.Date + '|' + r.Name === key; });
    if (!w) throw new Error('Weigh-in not found.');
    sheet_('WeighIns').getRange(w._row, SHEETS.WeighIns.indexOf('Removed') + 1, 1, 1).setValue(removed ? 'TRUE' : '');
    return adminGet(a);
  });
}

// =====================================================================
// Scheduled jobs
// =====================================================================
function sendReminders() {
  const date = today_();
  const logged = rows_('Logs').filter(function (r) { return r.Date === date; }).map(function (r) { return r.Name; });
  const url = ScriptApp.getService().getUrl();
  activeMembers_().forEach(function (m) {
    if (m.Email && logged.indexOf(m.Name) < 0) {
      MailApp.sendEmail(m.Email, 'TrimCircle: don\'t forget today\'s log',
        'Hi ' + m.Name + ',\n\nYou haven\'t logged today yet. It closes at midnight.\n\n' + url + '\n\n— TrimCircle');
    }
  });
}

function cleanupPhotos() {
  const cutoff = addDays_(today_(), -PHOTO_KEEP_DAYS);
  const s = sheet_('Logs');
  const col = SHEETS.Logs.indexOf('MealPhotos') + 1;
  rows_('Logs').forEach(function (r) {
    if (r.Date >= cutoff) return;
    const meals = parseMeals_(r.MealPhotos);
    if (!meals.some(function (m) { return m.id; })) return;
    meals.forEach(function (m) { trashFile_(m.id); m.id = ''; });  // points are kept
    s.getRange(r._row, col, 1, 1).setValue(JSON.stringify(meals));
  });
}

// =====================================================================
// Scoring
// =====================================================================
function dayPoints_(l) {
  if (l.removed) return 0;
  let p = 2;                                                  // logged today
  p += Math.min(4, Math.floor((l.water || 0) / 2));           // water
  const steps = l.steps || 0, mins = l.activityMin || 0;
  if (steps >= 10000 || mins >= 60) p += 5;                   // activity
  else if (steps >= 7000 || mins >= 30) p += 3;
  (l.meals || []).slice(0, 3).forEach(function (m) { p += m.b ? 2 : 1; });  // meals
  return p;
}

function monthStats_(month) {
  const today = today_();
  const start = month + '-01';
  const allLogs = rows_('Logs');
  const weighIns = rows_('WeighIns').filter(function (w) { return w.Removed !== 'TRUE'; })
    .sort(function (x, y) { return x.Date.localeCompare(y.Date); });
  const days = daysInMonth_(month);

  // Everyone active now, plus anyone who logged or weighed in that month
  // (so past winners still show after they leave the group).
  const names = activeMembers_().map(function (m) { return m.Name; });
  allLogs.concat(weighIns).forEach(function (r) {
    if (r.Date.slice(0, 7) === month && r.Name && names.indexOf(r.Name) < 0) names.push(r.Name);
  });

  return names.map(function (name) {
    const mine = allLogs.filter(function (l) { return l.Name === name; });
    const inMonth = mine.filter(function (l) { return l.Date.slice(0, 7) === month; });
    const habit = inMonth.reduce(function (s, l) { return s + dayPoints_(logView_(l)); }, 0);

    // Perfect weeks: Mon–Sun all logged, counted in the month its Sunday falls in.
    const loggedDays = {};
    mine.forEach(function (l) { if (l.Removed !== 'TRUE') loggedDays[l.Date] = true; });
    let perfect = 0;
    days.forEach(function (d) {
      if (parseD_(d).getUTCDay() !== 0 || d > today) return;
      let ok = true;
      for (let i = 0; i < 7; i++) if (!loggedDays[addDays_(d, -i)]) ok = false;
      if (ok) perfect++;
    });

    const myW = weighIns.filter(function (w) { return w.Name === name; });
    const wMonth = myW.filter(function (w) { return w.Date.slice(0, 7) === month; });
    const before = myW.filter(function (w) { return w.Date < start; });
    const base = before.length ? before[before.length - 1] : wMonth[0];
    const cur = wMonth.length ? wMonth[wMonth.length - 1] : null;
    let kg = null, pct = null;
    if (base && cur && base !== cur) {
      const b = Number(base.WeightKg), c = Number(cur.WeightKg);
      kg = Math.round((b - c) * 10) / 10;
      pct = Math.round((b - c) / b * 1000) / 10;
    }
    const weighPts = 3 * wMonth.length;
    const lossBonus = pct && pct > 0 ? Math.round(10 * Math.min(pct, 4)) : 0;

    return {
      name: name, habit: habit, weighPts: weighPts, perfectWeeks: perfect,
      perfectPts: perfect * 10, lossBonus: lossBonus, kg: kg, pct: pct,
      daysLogged: inMonth.filter(function (l) { return l.Removed !== 'TRUE'; }).length,
      total: habit + weighPts + perfect * 10 + lossBonus
    };
  });
}

// =====================================================================
// Demo data (for trying the app; refuses to touch a Sheet with real data)
// =====================================================================
function loadDemoData() {
  if (!ss_()) setup();
  if (rows_('Logs').length && setting_('Demo') !== 'TRUE') {
    throw new Error('This Sheet already has real data. Load demo data only into a new, empty copy.');
  }
  clearTabs_();
  setSetting_('Demo', 'TRUE');

  let seed = 20261203;
  const rnd = function () {             // repeatable "random" numbers
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const pick = function (arr) { return arr[Math.floor(rnd() * arr.length)]; };
  const people = [
    // name, PIN, admin, chance of logging each day, start kg, weekly loss kg
    ['Demo Admin', '1111', 'TRUE', 0.9, 78, 0.5],
    ['Asha', '2222', 'FALSE', 1.0, 72, 0.6],
    ['Bina', '3333', 'FALSE', 0.85, 85, 0.4],
    ['Chitra', '4444', 'FALSE', 0.75, 66, 0.3],
    ['Divya', '5555', 'FALSE', 0.9, 91, 0.7],
    ['Esha', '6666', 'FALSE', 0.65, 69, 1.4]
  ];
  writeRows_(sheet_('Members'), people.map(function (p) { return [p[0], p[1], '', p[2], 'TRUE']; }));

  const today = today_();
  const healthy = ['🥗', '🍲', '🥙', '🍛', '🥣', '🐟', '🥑'];
  const treats = ['🍕', '🍔', '🍰', '🍟'];
  const logs = [], weighIns = [], comments = [];
  people.forEach(function (p) {
    let kg = p[4];
    for (let back = 20; back >= 0; back--) {
      const date = addDays_(today, -back);
      if (parseD_(date).getUTCDay() === 2) {                 // Tuesday weigh-in
        weighIns.push([date, p[0], String(Math.round(kg * 100) / 100), '', mondayOf_(date), date + 'T07:30:00', '']);
        kg -= p[5] * (0.6 + rnd() * 0.8);
      }
      if (rnd() > p[3] && back > 0) continue;               // skipped a day
      const meals = [];
      const n = back === 0 ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const ok = rnd() < 0.7;
        meals.push({ id: '', b: ok, e: ok ? pick(healthy) : pick(treats) });
      }
      const water = 3 + Math.floor(rnd() * 8);
      const steps = 2500 + Math.floor(rnd() * 9500);
      const mins = rnd() < 0.5 ? 0 : 15 + Math.floor(rnd() * 50);
      logs.push([date, p[0], water, mins, steps, JSON.stringify(meals),
        date + 'T' + String(8 + Math.floor(rnd() * 13)).padStart(2, '0') + ':15:00', '', '']);
    }
  });
  const recent = logs.filter(function (l) { return l[0] >= addDays_(today, -2); });
  const notes = ['Great job! 💪', 'Love that plate 🥗', 'Keep going!', 'So consistent 👏', 'Inspiring!'];
  recent.forEach(function (l, i) {
    const other = people[(i + 1) % people.length][0];
    if (other === l[1]) return;
    comments.push([Utilities.getUuid(), l[0] + '|' + l[1], other, '👏', l[6]]);
    const third = people[(i + 3) % people.length][0];
    if (i % 2 === 0 && third !== l[1]) comments.push([Utilities.getUuid(), l[0] + '|' + l[1], third, pick(notes), l[6]]);
  });
  writeRows_(sheet_('Logs'), logs);
  writeRows_(sheet_('WeighIns'), weighIns);
  writeRows_(sheet_('Comments'), comments);

  const divya = logs.filter(function (l) { return l[1] === 'Divya'; }).pop();
  if (divya) {
    writeRows_(sheet_('Flags'), [[Utilities.getUuid(), divya[0] + '|Divya', 'Bina',
      'Lots of steps but no exercise minutes? Just checking 🙂', 'open', today + 'T09:00:00', '']]);
  }
  Logger.log('Demo data loaded. Sign in as "Demo Admin" (PIN 1111) or "Asha" (PIN 2222).');
}

function clearDemoData() {
  if (setting_('Demo') !== 'TRUE') throw new Error('This Sheet has real data, so nothing was cleared.');
  clearTabs_();
  writeRows_(sheet_('Members'), [['Example Admin', '1234', '', 'TRUE', 'TRUE']]);
  setSetting_('Demo', 'FALSE');
  Logger.log('Demo data cleared. Add your real members in the Members tab.');
}

function clearTabs_() {
  ['Members', 'Logs', 'WeighIns', 'Comments', 'Flags'].forEach(function (n) {
    const s = sheet_(n);
    if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, SHEETS[n].length).clearContent();
  });
}

// =====================================================================
// Helpers
// =====================================================================
function auth_(a) {
  const name = String((a && a.name) || '').trim();
  const pin = String((a && a.pin) || '').trim();
  const generic = 'Name or PIN not recognised.';
  const m = activeMembers_().find(function (r) { return r.Name.toLowerCase() === name.toLowerCase(); });
  if (!m) throw new Error(generic);   // same message, so outsiders can't tell which names exist

  const props = PropertiesService.getScriptProperties();
  const key = lockKey_(m.Name);
  const now = Date.now();
  const st = JSON.parse(props.getProperty(key) || '{"fails":0,"until":0,"last":0}');
  if (st.until > now) throw new Error(lockMsg_(st));
  if (st.last && now - st.last > 24 * 3600 * 1000) st.fails = 0;          // old mistakes are forgiven
  if (st.until && st.until <= now && st.fails >= LOCK_LONG_AFTER) st.fails = LOCK_SHORT_AFTER;

  if (String(m.PIN).trim() !== pin) {
    st.fails++;
    st.last = now;
    if (st.fails >= LOCK_LONG_AFTER) {
      st.fails = LOCK_LONG_AFTER;
      st.until = now + 24 * 3600 * 1000;
      alertAdmins_(m.Name, '24 hours');
    } else if (st.fails === LOCK_SHORT_AFTER) {
      st.until = now + 15 * 60 * 1000;
      alertAdmins_(m.Name, '15 minutes');
    }
    props.setProperty(key, JSON.stringify(st));
    throw new Error(st.until > now ? lockMsg_(st) : generic);
  }
  if (st.fails || st.until) props.deleteProperty(key);
  return { name: m.Name, isAdmin: String(m.IsAdmin).toUpperCase() === 'TRUE', email: m.Email };
}

function lockKey_(name) { return 'lock_' + String(name).trim().toLowerCase(); }

function lockMsg_(st) {
  return st.fails >= LOCK_LONG_AFTER
    ? 'Too many wrong PINs. This name is locked for 24 hours. Ask the admin to unlock it.'
    : 'Too many wrong PINs. Please try again in 15 minutes.';
}

function locks_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const now = Date.now();
  return activeMembers_().map(function (m) {
    const raw = all[lockKey_(m.Name)];
    if (!raw) return null;
    const st = JSON.parse(raw);
    return st.until > now ? { name: m.Name, until: new Date(st.until).toISOString(), long: st.fails >= LOCK_LONG_AFTER } : null;
  }).filter(function (x) { return x; });
}

function alertAdmins_(name, howLong) {
  const url = ScriptApp.getService().getUrl();
  activeMembers_().forEach(function (m) {
    if (String(m.IsAdmin).toUpperCase() === 'TRUE' && m.Email) {
      try {
        MailApp.sendEmail(m.Email, 'TrimCircle: "' + name + '" locked for ' + howLong,
          'Someone typed the wrong PIN for "' + name + '" too many times, so that name is locked for ' + howLong + '.\n\n' +
          'If it was her, you can unlock it in the Admin tab: ' + url + '\n\nIf it wasn\'t her, consider giving her a new PIN in the Members tab.');
      } catch (e) { /* email quota reached; the lock still works */ }
    }
  });
}

function requireAdmin_(a) {
  const me = auth_(a);
  if (!me.isAdmin) throw new Error('Admins only.');
  return me;
}

function activeMembers_() {
  return rows_('Members').filter(function (r) {
    return r.Name.trim() && String(r.Active).toUpperCase() !== 'FALSE';
  }).map(function (r) { r.Name = r.Name.trim(); return r; });
}

function logView_(r) {
  const meals = parseMeals_(r.MealPhotos);
  const v = {
    key: r.Date + '|' + r.Name, date: r.Date, name: r.Name,
    water: Number(r.Water) || 0, activityMin: Number(r.ActivityMin) || 0, steps: Number(r.Steps) || 0,
    meals: meals.map(function (m) { return { b: !!m.b, id: m.id || '', e: m.e || '' }; }),
    updatedAt: r.UpdatedAt || '', removed: r.Removed === 'TRUE', removedNote: r.RemovedNote || ''
  };
  v.points = dayPoints_(v);
  return v;
}

function parseMeals_(s) {
  try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}

function savePhoto_(dataUrl, name, kind) {
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('That photo could not be read.');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Photo is too large.');
  const blob = Utilities.newBlob(bytes, m[1], today_() + '_' + name + '_' + kind + '_' + Date.now() + '.jpg');
  const folderId = setting_(kind === 'scale' ? 'ScaleFolderId' : 'MealFolderId');
  const f = DriveApp.getFolderById(folderId).createFile(blob);
  // Meal photos: viewable only by someone holding the exact link (the app).
  // Scale photos stay private; only the admin sees them through the app.
  if (kind === 'meal') f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return f.getId();
}

function trashFile_(id) {
  if (!id) return;
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ }
}

function ss_() {
  const active = SpreadsheetApp.getActive();
  if (active) return active;
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : null;
}

function sheet_(name) {
  const ss = ss_();
  if (!ss) throw new Error('Setup has not been run yet.');
  return ss.getSheetByName(name);
}

function rows_(name) {
  const s = sheet_(name);
  const v = s.getDataRange().getDisplayValues();
  const h = v.shift() || [];
  return v.map(function (r, i) {
    const o = { _row: i + 2 };
    h.forEach(function (k, j) { o[k] = String(r[j] == null ? '' : r[j]); });
    return o;
  });
}

function appendRow_(s, vals) {
  const r = s.getLastRow() + 1;
  if (r > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 500);
  writeRow_(s, r, vals);
}

function writeRows_(s, list) {
  if (!list.length) return;
  const r = s.getLastRow() + 1;
  if (r + list.length > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), list.length + 500);
  const rg = s.getRange(r, 1, list.length, list[0].length);
  rg.setNumberFormat('@');
  rg.setValues(list.map(function (row) { return row.map(function (x) { return x == null ? '' : String(x); }); }));
}

function writeRow_(s, r, vals) {
  const rg = s.getRange(r, 1, 1, vals.length);
  rg.setNumberFormat('@');
  rg.setValues([vals.map(function (x) { return x == null ? '' : String(x); })]);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function setting_(key) {
  const r = rows_('Settings').find(function (x) { return x.Key === key; });
  return r ? r.Value : '';
}

function setSetting_(key, value) {
  const r = rows_('Settings').find(function (x) { return x.Key === key; });
  if (r) writeRow_(sheet_('Settings'), r._row, [key, value]); else appendRow_(sheet_('Settings'), [key, value]);
}

function clampInt_(v, lo, hi) {
  const n = Math.floor(Number(v) || 0);
  return Math.max(lo, Math.min(hi, n));
}

function today_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function nowIso_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss"); }
function parseD_(s) { const p = s.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
function fmtD_(d) { return d.toISOString().slice(0, 10); }
function addDays_(s, n) { const d = parseD_(s); d.setUTCDate(d.getUTCDate() + n); return fmtD_(d); }
function mondayOf_(s) { const d = parseD_(s); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return fmtD_(d); }
function daysInMonth_(month) {
  const out = [];
  let d = month + '-01';
  while (d.slice(0, 7) === month) { out.push(d); d = addDays_(d, 1); }
  return out;
}
