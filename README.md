# Habits

**Habits, timers and statistics on your own server.** One tap on your phone logs a glass of water, a timer tracks your reading, and the charts show whether it adds up to anything. Your data stays in your own database, not in someone else's cloud.

![Main screen with habit tiles, daily score, ranking and calendar](docs/desktop.png)

The interface is available in **English and Polish**.

## Features

- **Different kinds of habits.** Done or not done, an amount (glasses, kilometres, push-ups), or time with a timer that keeps counting after you close the app.
- **Daily, weekly, monthly and yearly goals.** With a yearly goal, such as cycling 1000 km, you see what this month requires and whether you are ahead of the plan or behind it.
- **Just counting.** Log things that have no goal, such as coffees, and see daily and monthly averages, times of day and how today, this week, month and year compare with the previous ones.
- **Bad habits and long timers.** Track the time since your last cigarette or count the days without coffee: when it last happened, how often it happens and how far you are from your record.
- **Statistics that grow with your history.** One tap on a habit opens them. Streaks, records, a calendar heatmap, trends, year-over-year comparison and links between habits.
- **Public dashboards.** Share chosen habits with a secret link. Guests can only look, and you can set an expiry date, turn the link off or replace it.
- **Two looks.** Classic with colorful tiles, or technical with a table, thin lines and hatched charts. Choose one in Settings.
- **Phone and desktop.** Installs as an app (PWA), works offline and sends your changes once the connection is back. On iPhone there is also a widget that runs in the free Scriptable app. It works in CarPlay too, so you can log a habit with one tap in the car.
- **Privacy.** A single password-protected account, login attempt limits, no third-party scripts and no tracking. You can download a full backup at any time.

![Long timer statistics: every run as a dot, with a line of successive records](docs/statistics.png)

<img src="docs/phone.png" alt="Main screen on a phone" width="300">

The technical look:

![Main screen in the technical look: habits as rows of a table with a chart of the last 30 days](docs/technical.png)

The screenshots show made-up data.

## Requirements

- PHP 8.0 or newer with `pdo_mysql` and `mbstring`
- MariaDB or MySQL
- HTTPS

It is plain PHP and vanilla JavaScript. There is no Composer, npm, Docker or build step, so ordinary shared hosting is enough.

## Installation

1. Create an empty database in your hosting panel and enable an SSL certificate for the domain.
2. [Download the files](https://github.com/nessip/Habits/archive/refs/heads/main.zip), unzip them and upload everything to your site's root folder, usually `public_html`. Include the hidden `.htaccess` files (there is one in `lib/` too). A subfolder works as well. The server doesn't need `docs/`, `README.md`, `LICENSE` and `.gitignore`, but they do no harm. If your host put its own `index.php` or `index.html` there, delete it.
3. Open the site right away. The installer uses your browser's language (Polish or English) and has a switch at the top. It asks for a code, which it has just saved on the server in `lib/install-code.php`. Copy the text after `//`, enter your database details and choose a password for the app. The installer creates the tables and then locks itself.
4. Check that `https://your-domain/lib/schema.sql` returns a 403 error. If you can see the file, your server ignores `.htaccess` (plain nginx does, for example), and you need to block `lib/` and `config.php` in the server configuration.

## Updating

Upload the new files over the old ones and leave `config.php` in place. The database updates itself the first time you open the app and keeps your data. Open phones and computers switch to the new version on their own.

## Adding it to your phone or computer

- **Android, and Chrome or Edge on a computer:** open Settings and press **Install**.
- **iPhone:** in Safari, tap Share and then Add to Home Screen.

### iPhone widget

**Settings → Set up widget** walks you through it. You need iOS 17 or newer and the free [Scriptable](https://apps.apple.com/app/id1405459188) app. The widget's + button adds an entry without opening the app.

- In the widget's Parameter field, type a habit name, or several separated by commas.
- iOS decides when a widget refreshes, usually every quarter of an hour or less often. Tapping + refreshes it at once.
- The widget also shows up in CarPlay, and its + button works there.
- The script contains a key that can only read today's status and add entries. Don't share it. Changing your password, logging out other devices or turning the widget off disables the key.

## Public dashboards

**Settings → Manage dashboards** creates a link that shows the habits you choose to anyone who has it, without logging in. A dashboard is read only.

- The same habit can be on several dashboards. Editing a dashboard keeps its link.
- A link can work until a chosen date. You can turn it off and on again, or replace it, which stops the old one at once. An open page disappears within a minute.
- Times of entries are hidden by default, and the server doesn't send them at all. The exception is a long timer, which is made of its start and end times.
- The list shows how many times a link was opened. Your own visits don't count while you are logged in.
- After loading a backup, the dashboards are off and have new links. Changing your password doesn't turn links off.

## Language

Switch between English and Polish in Settings. The choice applies to all your devices. Habit names and units stay as you typed them.

The code is written in English. The Polish texts are in `js/pl.js` and `lib/pl.php`, keyed by the English ones.

## Backup and password

- **Backup:** **Settings → Download backup** saves a JSON file with everything, which you can load again later. CSV export is there too.
- **Forgotten password:** add the line `'reset_password' => 'new password',` to `config.php`, log in with it and remove the line. All devices are logged out, and each reset password works only once.
- **Sessions** end after 90 days without use, and after a year at most.
- **Failed logins:** after 8 wrong passwords, login is blocked for 15 minutes. A device you have used before has its own limit, so strangers can't lock you out of it.

## How results are calculated

- The daily score covers daily habits and habits set for chosen weekdays. Weekly, monthly and yearly goals have their own counters.
- A day, week or month in progress doesn't lower your score while the goal can still be reached.
- A skipped day doesn't break a streak.
- For a yearly goal, whatever is missing is spread evenly over the remaining months. Get ahead and later months ask for less, fall behind and they ask for more.
- Changing a goal applies from today, unless you choose to apply it to the whole history.
- Counts without a goal, bad habits and long timers don't count towards the daily score. A bad habit can be turned into a count, or back, without losing entries. Bad habits are hidden from the main screen by default.
- Charts appear once there is enough data for them. A habit's statistics show which ones are coming next, and when.

## Project structure

| Path | What it does |
| --- | --- |
| `api.php` | API |
| `install.php` | Installer |
| `lib/` | Database, login, saving data, widget API |
| `lib/schema.sql` | Database tables, with comments |
| `js/logic.js` | Calculations: goals, streaks, scores |
| `js/store.js` | Offline work and sync |
| `js/app.js`, `editor.js`, `stats.js`, `track.js`, `visits.js` | Screens |
| `js/*charts.js` | Charts |
| `js/design.js`, `css/theme.css` | Technical look |
| `js/widget.js` | iPhone widget script |
| `public.html`, `lib/share.php`, `js/shares.js`, `js/guest.js` | Public dashboards |
| `js/i18n.js`, `pl.js`, `lib/lang.php`, `pl.php` | Language selection and Polish texts |
| `sw.php` | Service worker |

## Credits

Idea, direction and everyday testing: [nessip](https://github.com/nessip). Most of the code was written by [Claude](https://claude.com/product/claude-code), Anthropic's AI assistant. In other words, this is a vibe coding project.

## License

[MIT](LICENSE). The bundled Chakra Petch font is under the [SIL Open Font License](fonts/OFL.txt).
