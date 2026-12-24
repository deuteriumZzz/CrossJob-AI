<div align="center">

<h1>CrossJob-AI</h1>

<p><b>Finds jobs, writes the letters and applies for you.</b><br>
A desktop app that runs on your computer: seven job sources, one resume, one window.</p>

[![CI](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml)
[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](requirements.txt)
[![License](https://img.shields.io/badge/license-PolyForm_Noncommercial-8A63D2)](LICENSE)

[Quick start](#quick-start) · [Guide (RU)](docs/GUIDE.md) · [Releases](https://github.com/deuteriumZzz/CrossJob-AI/releases) · [Русский](README.md)

<img src="assets/cover.webp" alt="Home: every job source has its own live scene showing what the bot is doing" width="100%">

</div>

## What it does

- **Screens.** An LLM reads the full posting, compares it with your resume and scores it from 1 to 10. If a job is skipped, you see why.
- **Writes letters.** One per job, using only facts from your resume. In English for LinkedIn, in Russian elsewhere.
- **Applies.** On click, on schedule or around the clock, with daily limits and pauses.
- **Fills in forms.** LinkedIn Easy Apply, Google Forms and Yandex Forms. If it doesn't know an answer, it doesn't make one up.
- **Handles chats.** hh and Telegram conversations in one window, with draft replies.
- **Writes to companies.** Finds HR emails and sends letters through your Gmail.

## Job sources

| Source | Applying | Letter |
|---|---|---|
| HeadHunter | automatic | with the application, then chat |
| Habr Career | automatic | with the application |
| LinkedIn | automatic, Easy Apply | in the form, in English |
| GetMatch | automatic | with the application |
| GeekJob | automatic | with the application |
| Avito Jobs | automatic | in the employer chat |
| Telegram channels | draft or automatic, your choice | direct message |

Plus company websites: the app finds openings, emails and application forms.

## What it looks like

<table>
  <tr>
    <td width="50%"><img src="assets/chat.webp" alt="Chats from hh and Telegram in one list"><br><b>Chats.</b> One list, with the ones waiting for you marked.</td>
    <td width="50%"><img src="assets/analytics.webp" alt="Analytics: application funnel"><br><b>Analytics.</b> From application to offer, by day and by source.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="assets/agent.webp" alt="LinkedIn settings with the form-filling agent"><br><b>Agents.</b> Link fills in LinkedIn forms and remembers the answers that were accepted.</td>
  </tr>
</table>

<sub>Companies, messages and numbers in the pictures are made up. The interface is in Russian.</sub>

## Quick start

You need Python 3.13 and Google Chrome.

```bash
git clone https://github.com/deuteriumZzz/CrossJob-AI.git
cd CrossJob-AI
python3.13 -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt -r requirements-desktop.txt
python -m backend.desktop
```

The app takes it from there:

1. Paste an LLM key. A free one from [Gemini](https://aistudio.google.com) or [Groq](https://console.groq.com) is enough to start.
2. Upload your resume as a PDF.
3. Sign in to the job sources and click the card you want to run.

Keep sending switched off at first: the app will find jobs and write letters without submitting anything.

> Prebuilt macOS and Windows apps are in [Releases](https://github.com/deuteriumZzz/CrossJob-AI/releases). The latest one, v0.3.3-alpha, is older than this code: for the new interface, run from source.

## How it works

```mermaid
flowchart LR
    A[Jobs] --> B[Your filters]
    B --> C[Score 1–10]
    C -->|fits| D[Letter]
    C -->|doesn't| X[Reason shown]
    D --> E[Application]
    E --> F[Chat, form,<br>interview]
```

Use any of five LLM providers: Gemini, Groq, ChatGPT, Claude or DeepSeek. You can also connect OpenRouter, other routers or your own endpoint. If one stops responding, the next one takes over.

## Before you run it

- **Your data stays with you.** Resume, keys and sessions live in `data_folder/` on your computer, unencrypted. The LLM receives the text of your resume, the postings and the chats.
- **You sign in yourself.** Job site passwords are not stored, and captchas are left to you.
- **There is a risk.** Job sites may restrict accounts that apply automatically. Limits and pauses lower that risk but don't remove it. Start small.
- **This is an alpha.** Sites change and things break. Please open an [issue](https://github.com/deuteriumZzz/CrossJob-AI/issues).

## Development

`backend/` is FastAPI and the job sources, `frontend/` is plain JS with no build step, `tests/` holds the tests.

```bash
python -m pytest tests -q
black --check . && mypy backend
```

Setup, scheduler and packaging are covered in the [guide](docs/GUIDE.md) (in Russian).

## License

[PolyForm Noncommercial 1.0.0](LICENSE): free for any noncommercial use. Commercial use needs the author's permission.
