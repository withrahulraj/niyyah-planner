# Niyyah planner

A private daily, weekly and yearly planner for a Muslim's day, with a reading section
(Qur'an with Bangla translation and tafsir, hadith, duas, your own PDF books).
It is an installable web app (PWA): no account, no server, no ads, and it works offline.

Live: https://withrahulraj.github.io/niyyah-planner/

## Install (no coding)
- **Android:** open the link in Chrome › **Install app** (or ⋮ › Add to Home screen).
- **iPhone / iPad:** Safari › Share › **Add to Home Screen**.
- **Windows / Mac:** Chrome or Edge › install icon in the address bar.

## What it does
- **Dashboard (home):** today's salah, streaks (salah, perfect day, Qur'an, reading, tasks,
  hadith, dua and dhikr, each habit), reading progress, hadith of the day, goals, and a
  7/30/90-day performance view.
- **Today:** intention, salah, Qur'an and reading pages, tasks, habits, life in balance,
  Friday (Jumu'ah) box, reflection, notes. Swipe between days, plan tomorrow, move
  unfinished tasks to the next day.
- **Week / Year:** weekly planning with salah and habit trackers; yearly goals by life area
  and month by month.
- **Goals:** books per year, daily Qur'an and reading targets, your own goals with +1, habits.
- **Read:** Qur'an by mushaf page (604 pages) with Arabic, Bangla translation and Bangla
  tafsir for each ayah; hadith collections; duas with a tasbih counter; "My library" for your
  own PDFs with a page-by-page reader. Everything you tick feeds today's counts and streaks.
- **Backup:** download or share a backup file (Google Drive via the share menu on phones),
  automatic backup into a folder on a computer (Chrome/Edge), restore from a file.

## Your data
All planner data stays on the device (localStorage, plus IndexedDB for PDF files and the
backup folder handle). Nothing is uploaded. PDF files are not part of the backup file.

## Sources used by the reading section (loaded on demand, cached for offline use)
| Content | Source | Terms |
|---|---|---|
| Qur'an Arabic (Uthmani, Hafs) and Bangla translations | [fawazahmed0/quran-api](https://github.com/fawazahmed0/quran-api) via jsDelivr | free API, no key |
| Bangla tafsir (Abu Bakr Zakaria, Ahsanul Bayaan, Ibn Kathir, Fathul Majid) | [spa5k/tafsir_api](https://github.com/spa5k/tafsir_api) via raw.githubusercontent.com | MIT repository; content from QUL / Quran.com |
| Hadith (Bangla and Arabic) | [fawazahmed0/hadith-api](https://github.com/fawazahmed0/hadith-api) via jsDelivr | free API, no key |
| Duas | Qur'an verses (loaded from the Qur'an source) and sahih hadith, each with its reference | — |
| PDF rendering | [pdf.js](https://mozilla.github.io/pdf.js/) 3.11.174 from cdnjs | Apache 2.0 |

Copyrighted works (for example Tafsir Saidi or Maududi's books) are not included.
Users can add their own copies as PDFs in My library.

## Code structure
No build step. Plain files served as they are:

```
index.html            page shell: header, tab bars, script and style tags
manifest.webmanifest  install settings (name, icons, start page)
sw.js                 service worker: offline app files + cache of reading sources
css/app.css           all styles (frosted-glass theme, light and dark)
js/duas.js            dua list (DUA_CATS, DUAS)
js/reader.js          reading section: Qur'an, hadith, duas/tasbih, PDF library
js/app.js             core: storage, planner views, dashboard, streaks, render, events
icons/                app icons
```

Scripts load in the order duas.js, reader.js, app.js and share top-level names.

### Data model (`localStorage["niyyah-planner.v1"]`)
`{ docs: { [id]: doc }, lastExport, lastAuto }`. Each doc carries `t` (last change, ms).

| id | contents |
|---|---|
| `day-YYYY-MM-DD` | intention, salah {f,d,a,m,i}, quran, read, hadith, dhikr, duas {id:true}, tasks [{text,done}], habits {habitId:true}, balance, jumuah, grateful, win, improve, notes |
| `week-YYYY-MM-DD` (week start) | intention, deen, quran, top, second, todo, follow, notes, win, improve |
| `year-YYYY` | intention, word, areas {area:[goals]}, months {1..12:{focus,goals,review}} |
| `settings` | habits [{id,name,target}], weekStart |
| `goals` | booksTarget, books [{text,done}], readDaily, quranDaily, custom [{id,name,current,target,unit}] |
| `qlog` | pages {page: date read}, last |
| `hlog` | read {"book:number": date} |
| `lib` | books [{id,name,pages,read {page:date},last,done}] (files in IndexedDB `files`) |

### How to extend
- **New page:** add its id to `ROUTES` in app.js, write a `vName()` function that returns
  HTML, add it to the dispatch in `render()`, and add a link in index.html's nav.
- **Async content:** return a placeholder in the view, then fill it in `afterRender()` (reader.js).
- **New streak:** write a predicate `d => boolean` and add a `streakTile()` in `vDash()`.
- **New dua:** add an object to `DUAS` in js/duas.js (keep ids stable).
- **Editable fields:** inputs with `data-doc` and `data-path` save automatically.
- **Releasing a change:** bump `VERSION` in app.js and `CACHE` in sw.js so phones fetch
  the new files, then push to both `main` and `gh-pages` (the site serves `gh-pages`).

### Converting to a native app later
The app is a self-contained PWA, so it can be wrapped as is (for example with Capacitor,
or a Trusted Web Activity / PWABuilder for Android). Keep the data model above so existing
backup files stay compatible.

## Reminders (v3.1)

`js/remind.js` adds a Reminders page (`#reminders`, bell icon in the header):

- **Salah:** prayer times worked out on the device from the city or location (methods: Karachi, MWL, ISNA, Umm al-Qura; Asr Hanafi or Shafi). No server or API.
- **Own reminders:** daily, chosen weekdays, or once on a date. Presets: plan tomorrow, Qur'an, adhkar, Surah Kahf on Friday.
- **Delivery:** while the app is open or in the background it shows a system notification (through the service worker) and an in-app banner with snooze. A web app with no push server can't wake itself when fully closed, so the page also exports an `.ics` calendar file (salah for 30 days, own reminders as weekly repeats) and a Google Calendar link per reminder. The phone's calendar then reminds even when the app is closed.
- Reminder settings are the `rem` doc and go into backups. Which reminders already fired is kept per device in localStorage.
- A native wrapper later (Claude Code, e.g. Capacitor) can replace the calendar step with real scheduled local notifications (`@capacitor/local-notifications`) using the same `dueOn(date)` list.
