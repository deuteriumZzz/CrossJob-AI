<div align="center">

![CrossJob-AI](assets/banner.svg)

### Finds work for you: applications on job boards, Telegram vacancies within seconds, and your own company base with Gmail outreach

[![CI](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-blue.svg)](LICENSE)
[![Python 3.13+](https://img.shields.io/badge/Python-3.13%2B-3776AB?logo=python&logoColor=white)](requirements.txt)
[![Platform](https://img.shields.io/badge/OS-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)](docs/GUIDE.md#сборка-в-exe-macos-и-windows)
[![Guide](https://img.shields.io/badge/📖_Guide-docs%2FGUIDE.md-2ea44f)](docs/GUIDE.md)

[🇷🇺 Русский](README.md) · [🇬🇧 English](README.en.md)

</div>

---

> The full setup guide ([docs/GUIDE.md](docs/GUIDE.md)) is in Russian for now. This README covers the same ground in English; the dashboard itself is in Russian.

**CrossJob-AI** is a personal job-search assistant with a clear dashboard. It takes over the
routine: finds vacancies, scores how well you fit each one, writes a cover letter for every
vacancy, and keeps the conversation going. Decisions stay with you: messages to HR and emails
to companies go out only after you press the button.

## Download

Current alpha release: **[v0.3.3-alpha](https://github.com/deuteriumZzz/CrossJob-AI/releases/tag/v0.3.3-alpha)**.

- [Download for macOS](https://github.com/deuteriumZzz/CrossJob-AI/releases/download/v0.3.3-alpha/CrossJob-AI-macOS.zip)
- [Download for Windows](https://github.com/deuteriumZzz/CrossJob-AI/releases/download/v0.3.3-alpha/CrossJob-AI-Windows.zip)
- [All releases and release notes](https://github.com/deuteriumZzz/CrossJob-AI/releases)

This is an experimental alpha. Read the warnings on the release page before using it.

## Table of contents

- [Three ways to reach an employer](#three-ways-to-reach-an-employer)
- [Features](#features)
- [Platforms](#platforms)
- [Chances of landing a job, by platform](#chances-of-landing-a-job-by-platform-2026)
- [Quick start](#quick-start)
- [First run: what to expect](#first-run-what-to-expect)
- [Dashboard](#dashboard)
- [Building a company base with AI](#building-a-company-base-with-ai)
- [Outreach without getting Gmail blocked](#outreach-without-getting-gmail-blocked)
- [Letters that read like a human wrote them](#letters-that-read-like-a-human-wrote-them)
- [What the AI does and by which rules](#what-the-ai-does-and-by-which-rules)
- [Data & safety](#data--safety)
- [Limits & anti-ban](#limits--anti-ban)
- [Configuration](#configuration)
- [How smart are the models](#how-smart-are-the-models)
- [Development](#development)
- [License](#license)

## Three ways to reach an employer

Use one of them or all at once.

| | How it works | What you do |
|---|---|---|
| **1. Job boards** | On a schedule, the bot searches 10 platforms, an LLM scores resume fit (1–10), writes a cover letter and applies by itself — or only shows what it found | Turn platforms on and pick a mode: "Applies by itself" or "Search only" |
| **2. Telegram parser** | Listens to channels non-stop. After a quick keyword check, one LLM request checks whether a post is a vacancy matching your target role and selected work format; matching posts are forwarded to Saved Messages/your chosen chat and show up in Conversations with a draft reply within seconds | Open Conversations and send the prepared draft — the message goes to HR from your personal account |
| **3. Your own company base and outreach** | The base fills itself — from the "🏢 Company sites" channel and the Telegram parser (only people you actually wrote to, plus the application email from LLM-verified vacancies) — plus your own lists (Excel, CSV, PDF, open datasets such as [careerLauncher](https://github.com/byborh/careerLauncher)). Outreach writes a personal email to every company and sends it from your Gmail with your resume attached — one by one, during working hours, like a person would | Upload a list, review the emails, press "Start sending" |

The third way end to end: **companies land in the Base → "Outreach" writes the emails → the app sends them in daily batches → replies show up in the Inbox**.

## Features

**Search and applications**
- 🔍 Search by your positions and cities on 10 platforms, blacklists for companies, words (checked against both the title and the description, works equally in Russian and English) and locations, a "US/Europe only" remote filter.
- 🎯 Fit scoring: an LLM gives a 1–10 score and explains what's missing; weak matches don't burn an application.
- 🚀 Auto-apply or "Search only" mode, daily limits, pauses between applications; one vacancy posted on several platforms gets one application.
- 🧪 "Check platforms without sending anything" — a dry run to see what the bot would find.
- 🔝 Scheduled bump of your hh resume.

**Telegram parser**
- ⚡ A persistent connection to channels: a vacancy arrives within seconds, not once every N hours; new channels are picked up on the fly, and the parser joins channels your account isn't in yet.
- 📨 Matching posts land in Conversations with a draft reply and a choice of resume (your own PDFs for different roles); in Telegram they are forwarded to Saved Messages or your chosen chat. Whom you already wrote to is shown in the card: "писали 30.09" (written on) or "в очереди рассылки" (queued for outreach).
- 🎯 Role filtering uses the positions in Settings → What I'm looking for. One LLM request checks that the post is a real vacancy and that its role matches at least one target position. You can add experience with Claude Code/Codex as an optional bonus in Telegram settings; it does not replace the target role.
- 🏠 Work format comes from Settings → What I'm looking for. If remote is selected, the parser only forwards posts the LLM confirms as remote; office, hybrid, and unspecified formats are dropped. If the LLM is unavailable, a post cannot pass a selected-format filter. This check applies to Telegram and does not modify website parsers.
- 📇 Only real contacts from posts reach the company base: the person you wrote to from the app (in Telegram or by email), and the application email from a post the LLM confirmed as a vacancy (a channel footer like "Ads: ads@…" is ignored). Other @usernames and addresses stay in the post card and don't clutter the Base. "🚫 Don't contact this company" works even for a contact that isn't in the Base yet.
- 🧹 Candidate posts are cut by built-in stop words: "ищу работу" (looking for a job), "рассмотрю предложения", "Обо мне" (about me), #резюме, #resume, #ищу, #opentowork. The word "резюме" or "CV" inside a vacancy ("send your CV") doesn't cut the post. Add your own stop words in Settings → Telegram parser.
- 🤖 When no work format is selected, an unavailable LLM may let a post through as unverified, without auto-messaging or saving its email to the Base. With a selected format, the check is strict and unverified posts are dropped.

**Companies and outreach**
- 🗂 Company base: a sortable table with statuses (not contacted / draft / written / replied / bounced / do not contact), the source of each contact and its history. The base only grows — it never deletes anything by itself.
- 🔄 Statuses update by themselves, wherever an email was sent from: outreach, the Telegram parser or the Inbox. A company you already wrote to won't get a second email from outreach, even if you wrote from the app while its draft was waiting to be sent; replies and bounces are picked up from Gmail.
- 🏢 "Company sites" collects companies with matching vacancies (Greenhouse, Lever, Ashby, Workable, We Work Remotely, HN "Who is hiring") into the base and looks for an HR email: in the vacancy text, on the company website, via Hunter.
- 📥 Import your own list: Excel, CSV, Markdown, PDF, Word, TXT. Tables are read by column headers, a table in a PDF — by cell positions, without an LLM; free text is split by an LLM, but an email is taken only if it's literally in the file. Domains are checked for MX, complaint and accessibility inboxes (accessibility@, fraud@…) are dropped, and everything is shown in a preview before saving. Where to get a list — [a prompt for AI](#building-a-company-base-with-ai).
- 📚 Thousands of companies: pages of 50/100/200, "Select all matching the filter", filters by status, source, a specific file and whether there's an email, search.
- ✉️ Outreach: a personal email for every company (who I am → why you → 2–3 achievements → a call, 150–180 words), addressing HR by name. Companies in Russia and the CIS (a .ru/.by/.kz… domain or a Russian vacancy) get Russian, everyone else gets English. Emails are written in batches sized to the daily limit; the next batch is prepared automatically. New companies in the Base join the running campaign's queue and get their email first — they're the most current. Each new batch waits for your "🚀 Send all" — or turn on "The bot sends new batches by itself" (you always review a campaign's first batch).
- 🛡 Sending without getting Gmail blocked: mailbox warm-up, working hours, random pauses, a stop on bounces — [details](#outreach-without-getting-gmail-blocked). A follow-up in the same thread to anyone silent for 7+ days.
- 🧹 Duplicate companies are merged by website or email domain (several HR people at one company — one card and one email), Excel export, a daily backup.

**Conversations and replies**
- 📬 Inbox: invitations, HR questions and email replies in plain words; "Important" by default, rejections in a separate filter.
- ✍️ Draft replies to HR in Telegram and in hh chat for your approval, an optional hh chat auto-reply.
- 🎤 Interview prep: a brief on the vacancy, a practice trainer with feedback on your answers, a calendar event.

**Analytics**
- 📊 7-day results per source: sent, replied, interviews, response rate.
- The funnel up to an offer, skills demand vs. your resume, market salaries, what's missing most often, blacklist candidates.

## Platforms

| Platform | Search | Apply | Verified live |
|---|---|---|---|
| **HeadHunter** | ✅ browser, SMS login | ✅ auto-apply, application statuses, chat auto-reply, resume bump | ✅ |
| **Habr Career** | ✅ Habr Account form (captcha/2FA in Chrome) | ✅ one-click apply | ✅ 2026-08-28 |
| **GetMatch** | ✅ form login: email/Telegram + code | ✅ apply + cover letter in the modal | ✅ 2026-09-30: search, login, apply, letter |
| **geekjob** | ✅ | ✅ best-effort, letter replaces geekjob's default template | ✅ 2026-09-30: login, apply, letter |
| **Telegram channels** | ⚡ real-time Telegram parser + scheduled search | draft replies in Conversations, optional auto-messages | ✅ |
| **LinkedIn** | ✅ remote, by country | ✅ Easy Apply, an LLM answers the screening questions | ✅ 2026-08-23 |
| **Avito Rabota** | ✅ SMS login, "Remote only" filter | ✅ one-click apply ("Откликнуться"), the letter goes to the employer chat | ✅ 2026-09-29: a real application was sent and recorded |
| **🏢 Company sites** | ✅ company career pages (Greenhouse, Lever, Ashby, Workable), We Work Remotely, HN "Who is hiring" | doesn't apply — adds companies with an HR email to the Base for one-button outreach | ✅ 2026-09-24 |

You connect platforms once in the settings login form or a browser window (Habr Career, GeekJob and GetMatch use site forms; Habr may open Chrome only for captcha/2FA; LinkedIn and Avito open Chrome); the session is remembered after that. Passwords are never saved. Per-platform details are in [GUIDE.md](docs/GUIDE.md) (RU).

## Chances of landing a job, by platform (2026)

The table above is about what the bot can do. This one is about the platforms themselves, based on public 2026 statistics; the estimate is approximate.

| Platform | Chance | Why |
|---|---|---|
| HeadHunter | 🟢 High | The largest database in Russia — 70M resumes ([Similarweb](https://www.similarweb.com/ru/website/hh.ru/competitors/), July 2026) |
| Habr Career | 🟢 High (IT) | A clear platform built for IT: company ratings and salaries |
| Telegram channels | 🟢 High | Direct contact with HR, no middlemen; over 60% of marketers find jobs via Telegram ([vc.ru](https://vc.ru/hr___/2878466-luchshie-telegram-kanaly-dlya-udalyonnoy-rabotyi)) |
| GetMatch | 🟡 Medium-high (IT) | Open salaries, but ~92 applications per listing ([vc.ru](https://vc.ru/id5887884/2870166-saity-dlya-poiska-raboty-v-it)) |
| LinkedIn | 🟡 Medium | 3–13% response to direct applications, 85% of hires come through networking ([Zippia](https://www.zippia.com/advice/linkedin-statistics/)) |
| geekjob | 🟡 Medium-low | A niche platform, 15–20 IT listings a month ([hrtime.ru](https://hrtime.ru/material/geekjob-ploshchadka-rabotaet-ili-net-59698/)) |

## Quick start

**The ready-made app** (macOS/Windows) — [download a release](#download) and open it. On first launch, a wizard on the Home page walks you through: resume → LLM key → platforms → Telegram → Gmail → "▶ Start".

**From source:**

```bash
git clone https://github.com/deuteriumZzz/CrossJob-AI.git
cd CrossJob-AI
pip install -r requirements.txt -r requirements-desktop.txt
python -m backend.desktop
```

The dashboard in a regular browser (listens on `127.0.0.1` only):

```bash
uvicorn backend.api.app:app
```

Without the UI — a console menu or a scheduled run:

```bash
python -m backend.cli                    # menu
python -m backend.cli --auto headhunter  # or geekjob / getmatch / telegram / linkedin / habr_career / avito / all
python -m backend.cli --daemon           # built-in scheduler instead of cron
```

On first run without a `data_folder/`, it's created from the `data_folder_example/` template. Step by step — in the [full guide](docs/GUIDE.md) (RU).

## First run: what to expect

Platforms connect in different ways on first use: **Habr Career, GeekJob and GetMatch** use the site login form in settings without opening Chrome (Habr opens Chrome only for captcha/2FA), **HeadHunter** uses phone + SMS, and **LinkedIn / Avito** open a real Chrome window that you use as usual.

- **What to do in the form or window.** GeekJob emails a one-time code, GetMatch sends a code to Telegram or email, Habr asks for your Habr Account email and password; log in by hand in Chrome for LinkedIn/Avito. Passwords are never saved. Details per platform — in [GUIDE.md](docs/GUIDE.md#шаг-4-первый-запуск) (RU).
- **It's one-time.** After the first login, the session is saved locally — no need to log in again on later runs until the site expires the session.
- **If a window looks stuck or shows a captcha** — solve it by hand right in that window and lift the platform pause in its settings (the "Resume" button in the platform drawer) — the platform was put on a 24h pause for exactly this case.
- **How to tell the first run went well.** The log (the "Logs" tab, or `log/app.log`) will show a line like `[avito] funnel: found=84 already_seen=1 low_fit=17 applied=1 dry_run=0` — how many vacancies it found, how many it scored, and how many made it to an application. New vacancies show up under "Vacancies".

## Dashboard

Five sections, each with one job:

| Section | What's there |
|---|---|
| **Home** | A live scene per platform: sent today, filtered out, start and stop with a click. The 24/7 mode takes the platforms in turn |
| **Conversations** | hh and Telegram chats, employer questionnaires, drafts of replies to HR — everything that waits for your decision |
| **Companies** | The base of companies and HR, emails and outreach via Gmail |
| **Analytics** | The application funnel by platform and day |
| **Settings** | Vacancy selection, letters, limits, LLM providers, resumes, and a tab for each platform |

- The app sends nothing on its own. "Отклики 24/7" in the menu starts search and applications on the platforms; a platform card on the Home page runs that platform only. The chat agent is started in "Общение", the "Сайты" card on the Home page starts the email and form agents together, and "Компании" has a button for each. Chats, counters, Telegram vacancies and new companies update without it.
- A "Now" line in the menu, visible from any page: 🔄 sending (7 of 25 today, next in ~9 min), ⏸ outreach is waiting (evening, weekend, daily limit), ⛔ stopped — with a "what to do" button. File parsing and platform checks show there too.
- Changes are visible right away: "Base updated: +N companies", new rows are highlighted for a couple of seconds, numbers on the cards count up smoothly.
- Settings save themselves; keys and passwords have their own button.
- The "?" button — a short "How to use" guide.
- Light and dark theme, works on narrow screens too.
- ♿ Accessibility: keyboard navigation with a visible focus ring, dialogs and tabs marked up with ARIA (`role="dialog"`, `role="tablist"`), text passes WCAG AA contrast in both themes. A consistent SVG icon set and design-system tokens instead of colors picked ad hoc.

## Building a company base with AI

You can ask an AI for a list of companies with HR addresses, but **only in a mode with web search**: ChatGPT → Deep Research or Claude → Research. A plain chat without search invents addresses like `hr@company.com` — those emails bounce, and a wave of bounces hurts your Gmail sender reputation.

1. Open an AI with web search and paste the prompt below, changing what's in [brackets]. The same prompt (in Russian) is in the dashboard: **Companies → Base → "Where to get a company list?"** with a "Copy" button.
2. Ask it to save the table as an Excel or CSV file (or paste it into Google Sheets → "File → Download → CSV"). A table in a PDF works too.
3. Upload the file: **Companies → Base → "📥 Upload file"**.

```text
Find [30] IT companies that are currently hiring [Python developers] [remotely in Europe], and the public addresses they use for job applications.

Rules:
1. Use web search. Take emails only from official pages: the company website (Careers, Jobs, Contact pages), the vacancy page, the company's official profile.
2. Don't guess or build addresses from a pattern (e.g. hr@company.com). If no address is published, leave the cell empty.
3. Don't take addresses for complaints, accessibility or special requests (accessibility@, accommodations@, fraud@, eeo@).
4. For every row, give the link to the page where the email is published.

Answer with a single table and no text around it, columns in this order:
Company | Website | Email | Name | Position | Vacancy | Link | Source
"Position" is the job title of the person in the "Name" column; "Link" is the vacancy link, if any; "Source" is the page where the email is published.
```

**What happens on upload.** The bot reads the columns by their headers (English or Russian), checks that each domain has a mail server, drops complaint and accessibility inboxes, merges duplicates with what's already in the Base, and shows a preview — nothing is saved until you press "Add". The HR name and position go into the greeting, the vacancy into the letter, the source into the contact card.

**What gets imported and what doesn't.** Import fills the **company Base for outreach**. Vacancies from the file are saved in the company card and the email is written around them, but they don't appear under "Vacancies" and aren't used for auto-apply on the platforms.

**Ready-made open lists.** For example, [careerLauncher](https://github.com/byborh/careerLauncher) — public application addresses at tech companies, each with its source (the `data/companies.md` file, ODC-BY license — credit the source). Download it and upload it like any other file.

## Outreach without getting Gmail blocked

Outreach goes out through your personal Gmail, so it's built to look like emails from a real person, not spam. Everything is configured in **Settings → Email and letters → 🛡 Mailbox protection**.

| Protection | How it works | Default |
|---|---|---|
| **Daily limit** | At most N emails a day (up to 300) | 30 |
| **Mailbox warm-up** | Day one — 15 emails, then +5 for every day emails went out, until it reaches your limit. A sudden jump from zero to hundreds of emails is the main spam signal | on |
| **Sending hours** | Only during the set hours; in the evening and on weekends the bot waits and resumes by itself | weekdays, 9:00–19:00 |
| **Human-like pauses** | The day's remaining emails are spread across the remaining working time, ±50% at random, sometimes with a 10–25 minute break | — |
| **Stop on bounces** | N bounces in a day (addresses that don't exist) — sending stops until tomorrow and the app shows a warning. N is configurable (1–30); keep bounces under 3–5% of the day's emails | 3 |
| **Gmail rejected the password** | Outreach stops right away instead of wasting the remaining emails; a new password in settings lifts the stop | — |

**How many emails a day is safe.** A regular Gmail account technically allows about 500 emails a day, but for emails to strangers 30–50 is reasonable. Go to 80–100 only on a mailbox that has been sending and getting replies for several weeks. Warm-up gets you to your limit gradually — don't turn it off on a new mailbox.

The LLM writes emails in batches sized to the daily limit: a list of a thousand companies doesn't turn into a thousand LLM requests at once, and emails don't go stale while they wait in line. How many days the whole campaign will take, warm-up included, is shown in "Outreach".

## Letters that read like a human wrote them

Everything sent to an employer is written by the rules of the [humanizer](https://github.com/blader/humanizer) skill (based on Wikipedia's "Signs of AI writing"), extended with Russian marker words: no "not just X, but Y", dash chains, templated triplets, inflated significance, promotional tone or chatbot leftovers; only facts from the resume.

Then a second pass, as in the skill itself: the code looks for remaining tells, and if there are any, the LLM rewrites the text once, keeping every fact. This covers outreach emails, Telegram messages to HR, cover letters, hh chat replies and text answers in hh questionnaires.

The name in the subject and signature comes from the same PDF resume that goes out as the attachment.

## What the AI does and by which rules

CrossJob uses an LLM only where it can't do without one: scoring a vacancy, writing a text, understanding an HR reply. Each task has its own prompt — the full text is in the code (linked), here's what it means.

| What the AI does | What it gets | Main rules | Prompt |
|---|---|---|---|
| Vacancy score, 1–10 | resume, vacancy, its salary and your expectations | 2–4 "what's missing" points; the score drops hard if the level is above yours, required skills are missing or the salary is below your expectations | [fit_scoring.py](backend/jobs/fit_scoring.py) |
| Cover letter for an application | resume, vacancy | their main problem → 2–3 examples from the resume with numbers → honestly name one gap → why this particular company; under 250 words, in the vacancy's language, no placeholders like "[Company Name]" | [plain_cover_letter_prompt*](backend/resume/builder/) |
| First message to HR (Telegram parser buttons) | resume, vacancy text | the 2–3 main requirements and an example from the resume for each; no clichés; in the post's language | [message_writer.py](backend/outreach/message_writer.py) |
| Email to a company (outreach) | resume, company, website, vacancy, HR name, "focus" from your file | greeting by name, 3 paragraphs, 150–180 words, a call at the end; Russian for Russia and the CIS, English for everyone else | [message_writer.py](backend/outreach/message_writer.py) |
| Reading an HR reply | the message text | invitation / question / rejection / other — this is how replies are sorted in the Inbox | [reply_classifier.py](backend/outreach/reply_classifier.py) |
| Reply in hh chat | resume, the employer's message | first decides whether a reply is needed at all (statuses and hh automation — no); if a fact is missing, says so plainly, especially about salary and experience | [reply_answerer.py](backend/outreach/reply_answerer.py) |
| Employer questionnaire on hh | resume, vacancy, questions | picks options only from those offered, verbatim; text answers are short, first person; submitted only after your "yes" | [forms_agent.py](backend/outreach/forms_agent.py) |
| LinkedIn Easy Apply questions | resume, profile, question | short, facts only, always in English | [dynamic_form.py](backend/platforms/linkedin/dynamic_form.py) |
| Reading a Telegram post | the post text | company, role, salary — only what's written; contacts are found by code, not by the AI | [post_parser.py](backend/platforms/telegram/post_parser.py) |
| Interview prep and trainer | resume, vacancy, what's missing | questions with answer points from the resume; the only thing known about the company is its name — "check the company website"; answers scored 1–10 | [preparation.py](backend/interview/preparation.py) |
| Interview to calendar | the HR message | only an exact date and time; "sometime next week" creates no event | [calendar.py](backend/interview/calendar.py) |
| Resume audit | resume, vacancy | an honest recruiter review, an ATS check, experience rewritten with the Google XYZ formula; no numbers — a [ЗАПОЛНИТЬ] ("fill in") mark instead of invented figures | [resume_review.py](backend/platforms/headhunter/resume_review.py) |
| Positions to search for | resume | 2–4 titles, the way job sites phrase them | [profile.py](backend/resume/profile.py) |
| "Written by a human" check | the finished text | if AI tells remain — one rewrite keeping every fact; if it comes out 1.6× longer, the original stays | [anti_ai_rules.py](backend/resume/builder/anti_ai_rules.py) |

**What the AI never does**
- **Never invents facts about you.** Experience, years, numbers and skills come only from your resume. If a number is missing, it writes [ЗАПОЛНИТЬ] ("fill in") or an honest "no data".
- **Never invents addresses.** Emails and Telegram contacts are found in the text by code; from a file, an address is taken only if it's literally there.
- **Never invents facts about a company** — only what's in the vacancy and the data.
- **Never sends anything on its own.** Emails, messages to HR and questionnaires go out after you press the button. The app sends by itself only platform applications in "Applies by itself" mode and outreach emails you've already reviewed.
- **Your data is seen only by the LLM provider you chose** (Settings → LLM provider) with your own key: the resume and vacancy text go to it just for the task at hand.

## Data & safety

- **Everything is stored on your computer** in `data_folder/`: the company base (`output/contact_book.json`), outreach, applications, conversations, drafts. None of it goes into git.
- **The Base only grows** — companies, contacts and history are never deleted by themselves, only by hand (with "Undo").
- **A backup copy** of the whole Base and the other files is made automatically once a day in `data_folder/backups/`; copies from the last 7 days are kept — in case a file gets corrupted or something was deleted by mistake.
- **Nothing reaches HR without your action** — Telegram messages, outreach emails and follow-ups go out only on a button press. The app sends by itself only platform applications in "Applies by itself" mode.
- **The app never types passwords:** you log in to the platforms and to Telegram yourself; for Gmail it's a Google app password, not your main password.
- Cover letters for applications are kept for 7 days.

## Limits & anti-ban

These limits are our own pacing settings, not official platform numbers. They change in **Settings → Limits** without a restart; every run logs a per-platform funnel (found / already seen / filtered out / applied).

| Platform | Daily limit | Per run | Protection |
|---|---|---|---|
| HeadHunter | 15 (±70–100% at random) | 5 | 24h pause on a captcha or ban |
| LinkedIn | 8 (±70–100%) | 5 | No official API — see the caveat in [GUIDE.md](docs/GUIDE.md) (RU) |
| Habr Career, Avito | the shared daily limit or the platform's own | 5 | 24h pause on a captcha or ban |
| geekjob, GetMatch | none of their own — the per-run limit | 5 | 24h pause on a captcha or ban |
| Telegram | 15 cold messages a day (if auto-messages are on) | — | Personal account |
| Email outreach | `email_daily_limit` (30 by default) with warm-up from 15 a day | one by one, random pauses across the working day | Sending hours, stop on bounces (3 a day by default) — see [Outreach without getting Gmail blocked](#outreach-without-getting-gmail-blocked) |

Plus `apply_once_at_company` (never apply to the same company twice) and a shared ceiling `limits.total_daily_application_limit`.

## Configuration

Almost everything is configured in the dashboard. If you prefer files:

- **`data_folder/secrets.yaml`** — LLM keys (`llm_api_keys`, 14 providers; each has its model preselected; your own router such as TokenRouter is added in Settings), `telegram: {api_id, api_hash}` from [my.telegram.org](https://my.telegram.org/apps), email `email: {address, app_password}`, optional `hunter_api_key`.
- **`data_folder/work_preferences.yaml`** — positions, work formats, locations, blacklists, filters; a block per platform (`schedule_enabled`, `interval_hours`, `auto_apply`, its own `positions`/`locations`, limits); `telegram:` (`channels`, `watch_enabled`, `watch_keywords`, `watch_stop_words`, `llm_vacancy_filter`, `role_bonus`, greeting); `headhunter.auto_bump_resume`, `headhunter.auto_reply`; `direct:` ("Company sites" and email: `schedule_enabled`, `companies`, `wwr`, `hn`, `email_daily_limit`, `warmup`, `send_from`, `send_to`, `weekdays_only`, `follow_up_days`); `excluded_remote_regions`.
- **Resumes** — `data_folder/resume.pdf` (Russian), `resume_linkedin.pdf` (English). Copies under the original file names live in `data_folder/telegram/`: that is the name HR sees. Change them in **Settings → My resumes**; it applies at once to letters, platforms, Telegram and forms.
- **Logs** — `log/app.log` (10 MB rotation, one week), visible in **Settings → Logs**.

Every field is described in [GUIDE.md](docs/GUIDE.md) (RU).

## How smart are the models

Each provider has one preselected model: inexpensive and good at letters and scoring. Compared on the [Artificial Analysis Intelligence Index](https://artificialanalysis.ai/leaderboards/models), checked on 2026-08-29 — a snapshot at the time of checking.

![How smart are the models we use](assets/llm-intelligence.en.svg)

## Development

```bash
pip install -r requirements.txt -r requirements-desktop.txt
black --check .
isort --check backend tests scripts
flake8 --select=E,F --extend-ignore=E203,E226,E501,E704,E731 backend tests scripts
mypy backend
python -m pytest tests/ -q
```

The same checks run in CI on every push and PR to `main` ([ci.yml](.github/workflows/ci.yml)).

| Where | What |
|---|---|
| `frontend/` | The UI, no build step: `index.html`, `css/`, `js/` (`core/` — shell, `home/` — Home and its scenes, `applications/` — Conversations and Analytics, `settings/` — Settings), `assets/`, `data/` |
| `backend/api/` | The local server: `routers/` — endpoints, `services/` — the work behind them, `schemas/` — request formats |
| `backend/platforms/` | One folder per platform, plus `common/` — login, pacing, request limits |
| `backend/outreach/` | Emails to companies, HR drafts, questionnaires, mailbox protection (`mail_guard.py`) |
| `backend/jobs/`, `contacts/`, `resume/`, `interview/` | Vacancies and application history, the company base, resume and letters, interview prep |
| `backend/ai/` | LLM providers, the fallback chain, usage accounting |
| `backend/scheduling/` | The scheduler and the shared platform runner |
| `backend/core/`, `browser/` | Settings, logs, files; launching Chrome |
| `backend/cli/`, `desktop/` | Entry points: console and the windowed app |
| `scripts/`, `tests/` | One-off commands and tests |

`tests/test_architecture.py` checks what may depend on what.

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — Dmitry Vologdin, 2026. Use, modification and forks are permitted for any noncommercial purpose; embedding it in a commercial product or paid service is not.
