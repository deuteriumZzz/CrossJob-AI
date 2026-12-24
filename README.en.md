<div align="center">

<h1>CrossJob-AI</h1>

<p><b>Five AI agents that look for a job for you.</b><br>
They find openings, write letters, fill in forms and reply to recruiters. Everything runs on your computer.</p>

[![CI](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml)
![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_modules-F7DF1E?logo=javascript&logoColor=black)
![macOS | Windows](https://img.shields.io/badge/macOS_|_Windows-555)
[![License](https://img.shields.io/badge/license-PolyForm_Noncommercial-8A63D2)](LICENSE)

[Agents](#agents) · [Features](#key-features) · [Under the hood](#under-the-hood) · [Quick start](#quick-start) · [Guide (RU)](docs/GUIDE.md) · [Releases](https://github.com/deuteriumZzz/CrossJob-AI/releases) · [Русский](README.md)

<img src="assets/cover.webp" alt="Home screen at work: GetMatch, Avito, LinkedIn, GeekJob and Habr in turn" width="100%">

</div>

<table align="center">
  <tr>
    <td align="center" width="180"><h3>7 job sources</h3>plus company sites</td>
    <td align="center" width="180"><h3>5 agents</h3>each with its own job</td>
    <td align="center" width="180"><h3>5 LLM providers</h3>plus routers</td>
    <td align="center" width="180"><h3>949 tests</h3>in the suite</td>
  </tr>
</table>

## How it works

You upload a resume and set your filters. CrossJob collects openings and hands them to an LLM, which compares each one with your resume and scores it from 1 to 10. For a good match the app writes a letter based on facts from your resume. For the rest it shows you the reason it skipped them.

```mermaid
flowchart LR
    A[Jobs] --> B[Your filters]
    B --> C[Score 1–10]
    C -->|fits| D[Letter]
    C -->|doesn't| X[Reason shown]
    D --> E[Application]
    E --> F[Chat, form,<br>interview]
```

## Agents

Five agents share the work. You can start and stop each one, and a log shows what it did.

<table>
  <tr>
    <td width="96" align="center"><img src="assets/agents/scout.webp" width="72" alt=""></td>
    <td><b>Scout finds jobs</b><br>Goes through the job sites in turn, checks openings against your filters and resume, writes a letter and applies. If it skips a job, it records the reason.</td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/agents/kase.webp" width="72" alt=""></td>
    <td><b>Case handles chats</b><br>Reads hh and Telegram chats and drafts replies from your resume. If a recruiter sends a Google or Yandex form, it fills the form in on the chat card. It remembers the answers you add for later forms.</td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/agents/link.webp" width="72" alt=""></td>
    <td><b>Link applies on LinkedIn</b><br>Goes through the Easy Apply steps: attaches your English resume, writes the letter, answers questions about experience and salary. It remembers which answers a form accepted and which it rejected.</td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/agents/postman.webp" width="72" alt=""></td>
    <td><b>Postman writes to companies</b><br>Finds HR emails, prepares a letter with your resume attached and sends it through your Gmail. It starts with a few letters a day to keep your mailbox out of spam lists. It checks for replies and follows up with those who stay silent.</td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/agents/tablet.webp" width="72" alt=""></td>
    <td><b>Tablet fills in forms on company sites</b><br>Takes openings from career pages and enters the data from your resume. By default you press Submit.</td>
  </tr>
</table>

## Job sources

| Source | What the app does |
|---|---|
| HeadHunter | Applies with a letter, answers questions and tests in the application. Bumps your resume every 4 hours and follows up if the employer is silent for two days |
| Habr Career | Applies with a letter, no browser needed |
| GetMatch | Applies with a letter, no browser needed |
| GeekJob | Applies with a letter, can hide recruiting agencies |
| LinkedIn | Fills in Easy Apply in English |
| Avito Jobs | Applies and writes to the employer in chat |
| Telegram | Reads the channels you pick, drops ads and resumes, prepares a message for the recruiter. You send it, or the bot does if you turn that on |
| Company websites | Finds openings on Greenhouse, Lever, Ashby and Workable, plus We Work Remotely and the Hacker News "Who is hiring" thread |

Each source has its own filters and daily limit. Start them one at a time, on a schedule, or all in rotation around the clock.

## Key features

<table>
  <tr>
    <td width="50%" valign="top"><img src="assets/chat.webp" alt="Chats from hh and Telegram"><h3>All conversations in one window</h3>hh and Telegram chats share one list. Case drafts a reply from your resume and fills in Google and Yandex forms inside the chat.</td>
    <td width="50%" valign="top"><img src="assets/analytics.webp" alt="Analytics: application funnel"><h3>A funnel from application to offer</h3>See who viewed your applications, who replied and which source brings invitations. A separate list explains each skipped job.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="assets/agent.webp" alt="LinkedIn settings with the Link agent"><h3>LinkedIn forms without you</h3>Link goes through Easy Apply step by step and checks what the form accepted. If your resume lacks a fact, it asks you once and remembers the answer.</td>
    <td width="50%" valign="top"><img src="assets/settings.webp" alt="Settings: LLM providers and the 24/7 loop"><h3>A 24/7 loop with a backup LLM</h3>Job sites take turns, each with its own filters and daily limit. When the first LLM runs out of quota or stops responding, the request goes to the next one.</td>
  </tr>
</table>

<sub>Companies, messages and numbers on the screens are made up. The interface is in Russian.</sub>

The app also prepares you for interviews (likely questions, talking points from your resume, a calendar event) and points out weak spots in your resume in "Roast".

## Under the hood

```mermaid
flowchart TB
    UI[Interface<br>JS, no build step] <--> API[FastAPI]
    API --> SCH[24/7 scheduler]
    SCH --> P[Job sites]
    SCH --> O[Mail, Telegram,<br>company sites]
    P --> AI[LLMs<br>with a backup]
    O --> AI
    P --> H[HTTP clients]
    P --> CH[Headless<br>Chrome]
```

- Habr Career, GetMatch and GeekJob applications are plain HTTP requests. LinkedIn and Avito need Chrome.
- All processes share one rate limiter. It lengthens pauses after failures and honours `Retry-After` when a site asks to wait.
- If it is unclear whether an application went through, the app marks it for a manual check and does not send it twice.
- The LinkedIn agent rereads each field after typing and stores the answers forms accepted or rejected.
- Postman starts at 15 letters a day and adds 5 at a time, so Gmail does not take the mailing for spam.
- Each `backend/` package depends only on the layers below it. An [architecture test](tests/test_architecture.py) enforces this.
- The app window shows the same local server through pywebview. PyInstaller makes the macOS and Windows builds.

## Quick start

Download the app. You only need Google Chrome.

[**Windows**](https://github.com/deuteriumZzz/CrossJob-AI/releases/latest/download/CrossJob-AI-Windows.zip) · [**Mac, Apple Silicon**](https://github.com/deuteriumZzz/CrossJob-AI/releases/latest/download/CrossJob-AI-macOS.zip) · [**Mac, Intel**](https://github.com/deuteriumZzz/CrossJob-AI/releases/latest/download/CrossJob-AI-macOS-Intel.zip)

The app is unsigned, so the system warns you on first launch. On Windows choose "More info" → "Run anyway". On a Mac open "Privacy & Security" → "Open Anyway".

To run from source with Python 3.13:

```bash
git clone https://github.com/deuteriumZzz/CrossJob-AI.git
cd CrossJob-AI
python3.13 -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt -r requirements-desktop.txt
python -m backend.desktop
```

On first launch the app asks for an LLM key, job titles and a job site login. [Gemini](https://aistudio.google.com) and [Groq](https://console.groq.com) both offer free keys. Add your resume in Settings, go back to the home screen and click the scene of a job site to start.

For a trial run, switch off «Отправлять отклики» (send applications) in that site's settings, and the app will search without applying. hh has no such switch: applications go out as soon as you start it.

Besides Gemini and Groq you can connect ChatGPT, Claude, DeepSeek, OpenRouter and other routers, or your own endpoint. Add two, and the app switches to the second when the first one fails.

## Before you run it

- You sign in to the job sites yourself. The app saves the session (cookies) so you don't have to sign in each time. It does not write the password anywhere.
- Sessions, LLM keys, your Gmail app password and your resume sit unencrypted in `data_folder/` on your computer. Don't share that folder. The LLM receives the text of your resume, the openings and your chats.
- Daily limits, random pauses between applications and a stop when a site refuses requests or shows a captcha protect your account from a ban. You solve the captcha. None of this is a full guarantee, so start with a small limit.
- The project is in alpha. Job sites change their pages, and applying may stop working. If you spot a breakage, open an [issue](https://github.com/deuteriumZzz/CrossJob-AI/issues).

## Development

The server code is in `backend/`, the interface in `frontend/`, the tests in `tests/`.

```bash
python -m pytest tests -q
black --check . && mypy backend
```

The [guide](docs/GUIDE.md) (in Russian) covers settings, the scheduler and packaging.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Free for noncommercial use. For commercial use, ask the author.
