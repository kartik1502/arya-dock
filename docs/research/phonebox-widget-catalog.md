# PhoneBox Widget & Template Catalog (Source Snapshot)

> Generated from `E:/phonebox` at commit `de505ff0` on 2026-12-20 for the Arya Dock porting study.
> Source of truth: `agent/PhoneBox.Agent/widgets.json` and `agent/PhoneBox.Agent/templates.json`.

Totals: **167 widgets**, **36 templates**, **479 catalog options**, across **8 categories**.

## Category summary

| Category | Widgets | Share |
|---|---:|---:|
| Control Deck | 65 | 38.9% |
| Computer | 35 | 21.0% |
| Web & data | 24 | 14.4% |
| Time | 15 | 9.0% |
| Personal | 12 | 7.2% |
| AI & code | 9 | 5.4% |
| Weather & sky | 5 | 3.0% |
| Layout | 2 | 1.2% |

## Widget catalog

### Control Deck (65)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `audio-mixer` | 🎚️ Application mixer | 6?4 | 2?2 | 5 | title, application, layout, routeOutput, meterStyle |
| `app-volume` | 🎚️ Application volume | 6?4 | 2?2 | 4 | title, application, layout, meterStyle |
| `device-volume` | 🔊 Device volume | 6?4 | 2?2 | 4 | title, device, layout, meterStyle |
| `audio-balance` | ↔️ Channel balance | 6?4 | 2?2 | 3 | title, device, meterStyle |
| `equalizer` | 🎚️ Equalizer | 8?4 | 4?3 | 2 | title, control |
| `audio-meter` | 📶 Audio levels | 6?4 | 2?2 | 3 | title, device, meterStyle |
| `panic-mute` | 🔇 Emergency mute | 6?4 | 2?2 | 1 | title |
| `mics-camera-off` | 🚫 Mics off, camera off | 6?4 | 2?2 | 1 | title |
| `microphone` | 🎙️ Microphone | 6?4 | 2?2 | 3 | title, device, layout |
| `audio-inputs` | 🎙️ Microphone selection | 6?4 | 2?2 | 5 | title, role, layout, devices, labels |
| `audio-outputs` | 🎧 Output selection | 6?4 | 2?2 | 5 | title, role, layout, devices, labels |
| `audio-devices` | 🎧 Audio devices | 6?6 | 3?3 | 6 | title, role, layout, outputDevices, inputDevices, labels |
| `push-to-talk` | 🎙️ Push to talk | 6?4 | 2?2 | 2 | title, device |
| `audio-profiles` | 🎛️ Audio profiles | 6?4 | 2?2 | 1 | title |
| `audio-ducking` | 🔉 Audio ducking | 6?4 | 2?2 | 2 | title, level |
| `media-sources` | 🎵 Media sources | 6?4 | 2?2 | 1 | title |
| `media-remote` | ⏯️ Media remote | 6?4 | 2?2 | 4 | title, hideTitle, player, showSources |
| `media-seek` | ⏩ Playback position | 6?4 | 2?2 | 2 | title, player |
| `media-modes` | 🔀 Shuffle and repeat | 6?4 | 2?2 | 2 | title, player |
| `media-sleep` | 🌙 Music sleep timer | 6?4 | 2?2 | 3 | title, player, minutes |
| `brightness` | ☀️ Display brightness | 6?4 | 2?2 | 2 | title, device |
| `power-plans` | ⚡ Power plans | 6?4 | 2?2 | 1 | title |
| `desktops` | 🖥️ Virtual desktops | 6?4 | 2?2 | 1 | title |
| `system-keys` | 🔒 Lock and displays | 6?4 | 2?2 | 1 | title |
| `power-controls` | ⏻ Power controls | 6?4 | 2?2 | 5 | title, showSleep, showRestart, showShutdown, showHibernate |
| `pc-listen` | 🎧 Listen to PC audio | 6?4 | 2?2 | 2 | title, keepPlaying |
| `app-dock` | 🚀 Application dock | 6?4 | 2?2 | 2 | title, ids |
| `hotkeys` | ⌨️ Keyboard shortcuts | 6?4 | 2?2 | 2 | title, ids |
| `macro-pad` | 🧩 Macro pad | 6?4 | 2?2 | 2 | title, ids |
| `window-layouts` | 🪟 Window layouts | 6?4 | 2?2 | 1 | title |
| `project-launcher` | 📂 Project launcher | 6?4 | 2?2 | 2 | title, ids |
| `snippets` | 📝 Text snippets | 6?4 | 2?2 | 2 | title, ids |
| `presentation` | 📽️ Presentation remote | 6?4 | 2?2 | 1 | title |
| `display-profiles` | 🖥️ Display profiles | 6?4 | 2?2 | 1 | title |
| `focus-profile` | 🎯 Focus profiles | 6?4 | 2?2 | 1 | title |
| `meeting-controls` | 📞 Meeting controls | 6?4 | 2?2 | 1 | title |
| `discord-controls` | 🎮 Discord controls | 6?4 | 2?2 | 1 | title |
| `meeting-profile` | 📞 Meeting profiles | 6?4 | 2?2 | 1 | title |
| `task-runner` | 🛠️ Build and test | 6?4 | 2?2 | 1 | title |
| `dev-servers` | 💻 Development servers | 6?4 | 2?2 | 5 | title, layout, customColors, runningColor, stoppedColor |
| `services` | ⚙️ Computer services | 6?4 | 2?2 | 1 | title |
| `workflow-runner` | 🐙 GitHub workflows | 6?4 | 2?2 | 1 | title |
| `script-pad` | ▶️ Script pad | 6?4 | 2?2 | 2 | title, ids |
| `soundboard` | 🎵 Soundboard | 6?4 | 2?2 | 1 | title |
| `radio` | 📻 Internet radio | 6?4 | 2?2 | 3 | title, view, ids |
| `playlists` | 🎶 Playlists | 6?4 | 2?2 | 1 | title |
| `audio-routing` | 🔀 Application routing | 6?4 | 2?2 | 1 | title |
| `external-mixer` | 🎛️ External mixer | 6?4 | 2?2 | 1 | title |
| `midi-pad` | 🎹 MIDI pad | 6?4 | 2?2 | 1 | title |
| `osc-pad` | 🎚️ OSC pad | 6?4 | 2?2 | 1 | title |
| `meeting-status` | 🔴 Meeting status | 6?4 | 2?2 | 1 | title |
| `obs-mixer` | 🎛️ OBS mixer | 6?4 | 2?2 | 3 | title, control, layout |
| `obs-scenes` | 🎛️ OBS scenes | 6?4 | 2?2 | 2 | title, control |
| `obs-sources` | 🎛️ OBS sources | 6?4 | 2?2 | 2 | title, control |
| `obs-recording` | 🎛️ OBS recording and stream | 6?4 | 2?2 | 2 | title, control |
| `obs-replay` | 🎛️ OBS replay buffer | 6?4 | 2?2 | 2 | title, control |
| `obs-transition` | 🎛️ OBS transition | 6?4 | 2?2 | 2 | title, control |
| `obs-camera` | 🎛️ OBS virtual camera | 6?4 | 2?2 | 2 | title, control |
| `media-queue` | 🎛️ Spotify queue | 6?4 | 2?2 | 3 | title, covers, controls |
| `spotify-library` | 🎶 Spotify library | 6?5 | 4?4 | 2 | title, covers |
| `plex-queue` | 🎛️ Plex queue | 6?4 | 4?4 | 1 | title |
| `phone-queue` | 🎛️ Phone queue | 6?4 | 3?3 | 1 | title |
| `plex-playlists` | 🎶 Plex playlists | 6?4 | 3?3 | 2 | title, ids |
| `media-favorites` | 🎛️ Spotify favorites | 6?4 | 2?2 | 1 | title |
| `meeting-timer` | 🎛️ Meeting timer | 6?4 | 2?2 | 3 | title, minutes, timerId |

### Computer (35)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `stat` | 📈 Metric tile | 3?2 | 2?1 | 5 | metric, netMinKBps, details, drive, cpuCore |
| `gauge` | ⏲️ Gauge | 2?3 | 2?2 | 3 | metric, drive, cpuCore |
| `chart` | 📊 Chart | 6?3 | 3?2 | 4 | metrics, netMinKBps, drive, cpuCore |
| `meters` | 💾 Memory & disks | 6?3 | 3?2 | 0 | ? |
| `gpu` | 🎮 GPU details | 4?4 | 3?2 | 1 | adapter |
| `topprocs` | 🔥 Top processes | 4?3 | 2?2 | 1 | sort |
| `processes` | ⚙️ Processes | 12?6 | 4?3 | 2 | allowKill, groupByApp |
| `media` | 🎵 Now playing | 6?4 | 4?2 | 11 | source, align, artworkFit, showVolume, volume, listen, keepPlaying, lyrics, silenceSpeakers, skipButtons, localFileArt |
| `lyrics` | 🎤 Synced lyrics | 6?4 | 3?2 | 8 | title, lookup, plain, style, offset, playerOffsets, autoHide, giveTo |
| `games` | 🕹️ Games | 12?6 | 4?3 | 8 | title, covers, chart, hardware, lows, totals, period, picker |
| `volume` | 🔊 Volume | 2?3 | 2?2 | 0 | ? |
| `spectrum` | 📶 Spectrum bars | 6?3 | 2?1 | 8 | source, bars, style, color, segments, peaks, falloff, title |
| `shortcuts` | 🎛️ Shortcut grid | 12?6 | 2?1 | 2 | columns, ids |
| `button` | 🔘 Big button | 3?2 | 1?1 | 3 | id, cover, showLabel |
| `trackpad` | 🖱️ Trackpad | 6?6 | 3?3 | 12 | control, sensitivity, acceleration, doubleTapDrag, holdDuration, scrollSpeed, naturalScroll, inertialScroll, scrollBar, scrollBarWidth, haptics, scrollHaptics |
| `numpad` | 🔢 Numpad | 4?5 | 2?3 | 1 | control |
| `docker` | 🐳 Docker | 4?4 | 3?2 | 4 | title, filter, stopped, control |
| `discord` | 💬 Discord | 4?5 | 3?2 | 4 | channels, notifications, control, layout |
| `discord-bar` | 🔊 Discord current channel | 12?1 | 2?1 | 5 | autoHide, control, callButtons, backgroundMode, backgroundColor |
| `discord-chat` | 🗨️ Discord quick view | 6?4 | 3?2 | 1 | control |
| `discord-pings` | 📣 Discord ping ticker | 12?1 | 4?1 | 2 | text, autoHide |
| `clipboard` | 📋 Clipboard history | 4?4 | 3?2 | 3 | title, record, paste |
| `computer-time` | ⌛ Computer time | 6?4 | 3?1 | 3 | period, count, chart |
| `steam` | 👥 Steam friends | 6?5 | 3?2 | 1 | offline |
| `steam-activity` | 🔔 Steam friend activity | 6?4 | 3?2 | 0 | ? |
| `steam-library` |  Game library | 6?4 | 3?2 | 9 | title, favorites, games, onlyFavorites, limit, storeCovers, allowLaunch, allowLaunchOthers, confirm |
| `apps` | 🧩 All apps | 6?4 | 3?2 | 4 | title, search, confirm, pinned |
| `obs` | 🎬 OBS Studio | 4?4 | 3?2 | 2 | scenes, control |
| `app-console` | 🎛️ App console | 6?4 | 3?3 | 2 | control, dial |
| `dictate` | 🎙️ Dictation | 4?3 | 2?2 | 5 | control, enter, keys, language, offline |
| `command` | 💻 Command | 4?2 | 2?1 | 4 | title, command, commandUnix, interval |
| `batteries` | 🎧 Device batteries | 4?3 | 3?1 | 3 | title, phone, low |
| `onair` | 🔴 On air | 3?2 | 2?1 | 3 | source, key, text |
| `rules` | ⚡ Rules | 4?4 | 3?2 | 1 | title |
| `chargecare` | 🔋 Battery care | 3?3 | 2?2 | 0 | ? |

### Web & data (24)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `stocks` | 📈 Stocks | 3?3 | 2?2 | 3 | mode, chartGrid, colours |
| `guba` | 💬 Stock forum | 3?3 | 2?2 | 2 | code, count |
| `mail` | ✉️ Mail | 4?3 | 2?1 | 2 | accounts, folders |
| `slack` | 💼 Slack | 6?4 | 3?2 | 2 | text, toast |
| `html` | 🧩 Custom HTML | 3?2 | 1?1 | 5 | html, url, transparent, swipe, spectrum |
| `trello` | 🗂️ Task board | 5?5 | 3?2 | 4 | boards, showDone, noDue, open |
| `ha` | 🏠 Home Assistant | 6?3 | 2?2 | 3 | title, items, control |
| `ha-voice` | 🎙️ Home Assistant voice | 6?4 | 1?1 | 5 | title, control, language, offline, tts |
| `hadash` | 🏡 Home Assistant dashboard | 12?6 | 3?2 | 4 | dashboard, kiosk, address, transparent |
| `push` | 📡 Pushed value | 3?2 | 1?1 | 7 | key, title, initialValue, style, unit, min, max |
| `klipper` | 🖨️ Klipper printer | 4?3 | 2?2 | 3 | printer, file, temps |
| `bambu` | 🖨️ Bambu Lab printer | 4?3 | 2?2 | 4 | printer, file, temps, camera |
| `truenas` | 🗄️ TrueNAS | 4?3 | 2?2 | 2 | show, server |
| `octoprint` | 🖨️ OctoPrint printer | 4?3 | 2?2 | 3 | printer, file, temps |
| `jellyfin` | 🎬 Jellyfin | 6?4 | 3?2 | 4 | playing, resume, latest, limit |
| `websites` | 🌐 Website status | 4?3 | 2?1 | 3 | sites, times, autoHide |
| `mqtt` | 🛰️ MQTT | 4?3 | 2?2 | 4 | title, keys, actions, control |
| `inbox` | 📬 Notifications | 4?3 | 2?2 | 2 | autoHide, giveTo |
| `feeds` | 🗞️ News feeds | 6?4 | 3?2 | 7 | title, category, feed, showSource, showTime, lines, open |
| `hackernews` | 📰 Hacker News | 6?4 | 3?2 | 0 | ? |
| `exchange` | 💱 Exchange rates | 4?3 | 2?2 | 5 | base, symbols, cbr, bcra, banrep |
| `crypto` | 🪙 Crypto prices | 4?3 | 2?2 | 2 | coins, currency |
| `image` | 🖼️ Image | 4?3 | 1?1 | 4 | url, minutes, fit, caption |
| `camera` | 📹 Camera | 4?3 | 2?2 | 5 | camera, fit, caption, enlarge, control |

### Time (15)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `clock` | 🕒 Clock | 6?4 | 2?1 | 6 | status, providers, weather, date, blinkColon, align |
| `analog` | 🕰️ Analog clock | 3?4 | 2?2 | 4 | seconds, numbers, zone, label |
| `worldclock` | 🌍 World clocks | 12?2 | 2?1 | 1 | zones |
| `calendar` | 📅 Calendar | 4?4 | 3?3 | 0 | ? |
| `progress` | 📆 Time progress | 4?3 | 2?2 | 0 | ? |
| `countdown` | ⏳ Countdown | 4?2 | 2?1 | 2 | label, target |
| `pomodoro` | 🍅 Pomodoro | 4?4 | 2?2 | 9 | focus, break, longEvery, longBreak, sequence, rounds, sound, soundVolume, tapToStart |
| `focushistory` | 📈 Focus history | 7?4 | 3?2 | 0 | ? |
| `timer` | ⏲️ Quick timer | 3?3 | 2?2 | 5 | label, presets, color, sound, soundVolume |
| `alarm` | ⏰ Next alarm | 4?2 | 2?2 | 2 | title, countdown |
| `water-intake` | 💧 Water intake | 4?3 | 3?3 | 3 | goalMl, reminderMinutes, sound |
| `stopwatch` | ⏱️ Stopwatch | 4?3 | 2?2 | 0 | ? |
| `wordclock` | 🔤 Word clock | 6?3 | 3?2 | 0 | ? |
| `nextup` | ⏭️ Next up | 4?3 | 3?2 | 4 | title, calendars, autoHide, giveTo |
| `prayer-times` | 🕌 Prayer times | 4?3 | 3?2 | 6 | method, asr, highLat, sunrise, lat, lon |

### Personal (12)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `agenda` | 📆 Agenda | 4?4 | 2?1 | 8 | title, days, calendars, location, showCountdown, showEndTime, autoHide, giveTo |
| `note` | 📝 Note | 4?3 | 2?1 | 2 | text, color |
| `checklist` | ✅ Checklist | 4?4 | 2?2 | 3 | title, items, daily |
| `counter` | 🔢 Counter | 2?3 | 2?2 | 4 | label, step, daily, color |
| `pet` | 💧 Pet | 3?3 | 2?2 | 14 | sprites, caption, color, eyeColor, mouthColor, reactAi, reactPc, cpuHigh, reactCi, reactQuota, reactMusic, sleepAfter, sound, soundVolume |
| `breathe` | 🫁 Breathe | 4?4 | 2?2 | 1 | pattern |
| `quote` | 💬 Quote | 4?2 | 2?1 | 2 | minutes, quotes |
| `label` | 🔤 Title | 6?1 | 1?1 | 1 | text |
| `battery` | 🔋 Phone battery | 2?3 | 2?2 | 0 | ? |
| `phoneapps` | 📱 Apps (this device) | 6?4 | 3?2 | 4 | title, only, search, confirm |
| `pcswitch` | 🖥️ Computers | 4?2 | 2?1 | 1 | title |
| `photos` | 🖼️ Photo frame | 6?4 | 2?2 | 4 | interval, fit, shuffle, filename |

### AI & code (9)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `quotas` | ✳️ AI quotas | 12?6 | 4?3 | 6 | providers, layout, sessionDetails, rotate, pageSize, rotateInterval |
| `codexbar` | 🧭 CodexBar | 12?6 | 4?3 | 7 | providers, layout, showOverview, sessionDetails, rotate, pageSize, rotateInterval |
| `llama-swap` | 🦙 llama-swap | 4?5 | 3?3 | 0 | ? |
| `quotaring` | 🎯 Quota ring | 3?3 | 2?2 | 5 | provider, layout, limit, limit2, limit3 |
| `sessions` | 🤖 AI sessions | 7?6 | 3?2 | 6 | layout, workBuddyHistory, workBuddyApprovals, vibeApprovals, autoHide, giveTo |
| `github` | 🐙 GitHub | 5?6 | 3?3 | 7 | notifications, countToReview, countMyPrs, countNeedsMe, countCiFailed, countMentions, layout |
| `gitea` | 🍵 Gitea | 5?6 | 3?3 | 1 | notifications |
| `github-stars` | ⭐ GitHub stars | 4?3 | 2?1 | 2 | repos, changes |
| `hermes-office` | ☿ Hermes office | 12?6 | 4?3 | 5 | show, view, tasks, boards, rows |

### Weather & sky (5)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `weather` | ⛅ Weather | 4?2 | 2?1 | 1 | humidity |
| `forecast` | 🌦️ Forecast | 6?3 | 3?2 | 1 | mode |
| `sun` | 🌅 Sun & moon | 4?3 | 3?2 | 0 | ? |
| `air` | 🍃 Air quality | 4?2 | 2?1 | 0 | ? |
| `moon` | 🌙 Moon | 4?2 | 3?2 | 0 | ? |

### Layout (2)

| Type | Name | Default size | Min size | Options | Option keys |
|---|---|---|---|---:|---|
| `stack` | 🗂️ Smart Stack | 6?4 | 3?2 | 3 | widgets, interval, showDots |
| `pagebuttons` | 🧭 Page buttons | 6?2 | 1?1 | 3 | title, ids, labels |

## Templates

| Template | Title | Description | Widget types |
|---|---|---|---|
| `home` | 🏠 Home | Clock, weather, now playing and PC tiles. | clock, media, lyrics, meters, inbox, stat(cpu), stat(gpu), stat(ram), stat(net) |
| `ai` | ✳️ AI quotas | Claude, Codex and Grok usage limits. | quotas |
| `codexbar` | 🧭 CodexBar | AI provider quotas, reset times and burn rates from CodexBar. | quotas |
| `work` | 🤖 Sessions | AI coding sessions and GitHub. | sessions, github |
| `system` | 📊 System | CPU, GPU, memory and network charts. | chart, chart, meters, chart |
| `procs` | ⚙️ Processes | Heaviest apps, end one instance or all. | processes |
| `deck` | 🎛️ Shortcuts | Stream Deck–style keys. | shortcuts |
| `music` | 🎵 Music | Big now-playing card with clock and forecast. | media, clock, forecast |
| `music-visualizer` | 🎶 Music visualizer | Now playing, spectrum bars and synced lyrics. | media, spectrum, lyrics |
| `clock` | 🕰️ Clock | Full-screen clock with world clocks. | clock, worldclock |
| `focus` | 🍅 Focus | Pomodoro timer, note and clock. | pomodoro, note, clock |
| `world` | 🌍 World | World clocks, forecast and calendar. | worldclock, forecast, calendar |
| `dashboard` | 🧭 Dashboard | Gauges, clock, media and a few keys. | clock, gauge(cpu), gauge(gpu), gauge(ram), gauge(gputemp), media, shortcuts |
| `devops` | 🛠️ DevOps | Command widgets, sessions and GitHub. | command, command, gauge(cpu), gauge(ram), sessions, github |
| `feeds` | 📡 Feeds | Values and notifications pushed in through the webhook API. | push, push, push, push, push, inbox |
| `ambient` | 🌅 Ambient | Analog clock, sun & moon, air quality, a quote and the week's weather. | analog, sun, air, quote, forecast |
| `markets` | 💱 Markets | Exchange rates, crypto prices and Hacker News. | exchange, crypto, hackernews |
| `daily` | ✅ Daily | Checklist, time progress, a quick timer, a stopwatch and a counter. | checklist, progress, timer, counter, stopwatch |
| `status` | 🎯 Status | Quota rings, phone battery, top processes, volume and sessions. | quotaring, quotaring, quotaring, battery, topprocs, volume, sessions |
| `calm` | 🫁 Calm | Breathing exercise, a clock face and a quote. | breathe, analog, quote |
| `nightstand` | 🛏️ Nightstand | The time in words, the moon, tomorrow's weather and the phone's battery. | wordclock, moon, chargecare, forecast |
| `planner` | 🗓️ Planner | Next event, this month, the agenda and a daily checklist. | nextup, calendar, agenda, checklist |
| `automation` | ⚡ Automation | Your rules and what they push: on-air sign, webhook values and the notification inbox. | rules, onair, push, push, batteries, inbox |
| `weekend` | 🏖️ Weekend | Weather for the days ahead, music, the moon, the time around the world and a quote. | forecast, media, moon, analog, quote |
| `focuswork` | 🎧 Deep work | A focus timer, what is next on the calendar, the AI sessions and your quota. | pomodoro, nextup, sessions, quotaring, rules |
| `audio-deck` | 🎛️ Audio deck | Audio deck with configurable controls. | audio-mixer, microphone, media-remote |
| `stream-deck` | 🎛️ Streaming deck | Streaming deck with configurable controls. | obs-scenes, obs-mixer, obs-recording |
| `meeting-deck` | 🎛️ Meeting deck | Meeting deck with configurable controls. | meeting-controls, meeting-status, meeting-timer |
| `development-deck` | 🎛️ Development deck | Development deck with configurable controls. | task-runner, dev-servers, docker |
| `music-deck` | 🎛️ Music deck | Music deck with configurable controls. | media-remote, media-queue, soundboard |
| `system-deck` | 🎛️ Computer controls | Computer controls with configurable controls. | app-dock, brightness, audio-profiles |
| `desktop` | 📱 Apps | Launchable apps on this device, tap to open. A good first page when the panel is the home screen. | phoneapps |
| `hermes` | ☿ Hermes | Hermes agents and kanban: who is working, tokens, tasks done and blocked. | hermes-office |
| `second-brain` | 🧠 Second brain | Agenda, today's list, a note, mail and a focus timer on one page. | agenda, checklist, note, mail, pomodoro |
| `weather` | ⛅ Weather | Current weather, sun times, air quality and the daily and hourly forecast. | weather, sun, air, forecast, forecast |
| `truenas` | 🗄️ TrueNAS | A TrueNAS server at a glance: its overview, pools, alerts and disk temperatures. | truenas, truenas, truenas, truenas |

## Notes for porting

- Catalog schema in this snapshot: `type`, `category`, `name`, `icon`, `desc`, `w`, `h`, `minW`, `minH`, `options[]`. There are no `needs`, `keywords`, `group` or `setup` fields yet (planned in PhoneBox `SETTINGS-REDESIGN.md` PR 4).
- Control Deck is the largest category (65 of 167 widgets) and depends heaviest on host-native audio/OS integration; it should be scheduled late and capability-gated.
- Sizes are in PhoneBox grid cells (12 columns ? 6 rows on a phone; tablets can add rows; portrait may repack to 6 columns or use an explicit upright layout).
