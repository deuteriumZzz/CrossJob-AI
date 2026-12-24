<div align="center">

<h1>CrossJob-AI</h1>

<p><b>A desktop app that applies to jobs for you.</b><br>
It matches openings to your resume, writes the letters and keeps up with recruiters.</p>

[![CI](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml)
[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](requirements.txt)
[![License](https://img.shields.io/badge/license-PolyForm_Noncommercial-8A63D2)](LICENSE)

[Quick start](#quick-start) · [Guide (RU)](docs/GUIDE.md) · [Releases](https://github.com/deuteriumZzz/CrossJob-AI/releases) · [Русский](README.md)

<img src="assets/cover.webp" alt="Home screen at work: GetMatch, Avito, LinkedIn, GeekJob and Habr in turn" width="100%">

</div>

## What it does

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

It can also:

- apply on click, on a schedule or around the clock, with a daily limit and pauses;
- fill in LinkedIn, Google and Yandex forms (if your resume has no answer, it shows you the question);
- pull hh and Telegram chats into one window and draft replies;
- look up HR emails on company websites and write to them through your Gmail.

## Job sources

Applications go out on HeadHunter, Habr Career, GetMatch, GeekJob, Avito and LinkedIn. On LinkedIn the app uses Easy Apply and writes in English. Elsewhere it writes in Russian.

In Telegram channels it finds openings and prepares a message for the recruiter. You send it yourself, or turn on auto-send and let the bot do it.

## What it looks like

<table>
  <tr>
    <td width="50%"><img src="assets/chat.webp" alt="Chats from hh and Telegram in one list"><br>Chats from hh and Telegram. New messages are marked in red.</td>
    <td width="50%"><img src="assets/analytics.webp" alt="Analytics: application funnel"><br>See who viewed your applications, who replied and who invited you.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="assets/agent.webp" alt="LinkedIn settings with the form-filling agent"><br>The Link agent fills in LinkedIn forms and remembers the answers a form accepted.</td>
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

On first launch the app asks for an LLM key, job titles and a job site login. [Gemini](https://aistudio.google.com) and [Groq](https://console.groq.com) both offer free keys. Add your resume in Settings, go back to the home screen and click the scene of a job site to start.

For a trial run, switch off «Отправлять отклики» (send applications) in that site's settings, and the app will search without applying. hh has no such switch: applications go out as soon as you start it.

> [Releases](https://github.com/deuteriumZzz/CrossJob-AI/releases) has macOS and Windows builds, but the latest one (v0.3.3-alpha) is older than this code. Run from source to get the new interface.

Besides Gemini and Groq you can connect ChatGPT, Claude, DeepSeek, OpenRouter and other routers, or your own endpoint. Add two, and the app switches to the second when the first one fails.

## Before you run it

- A job site may restrict your account for automated applications. Start with a small daily limit.
- The app keeps your resume, keys and sessions unencrypted in `data_folder/` on your computer. The LLM receives the text of your resume, the openings and your chats.
- You sign in to the job sites and solve captchas yourself. The app does not store your job site passwords.
- The project is in alpha. Job sites change their pages, and applying may stop working. If you spot a breakage, open an [issue](https://github.com/deuteriumZzz/CrossJob-AI/issues).

## Development

The FastAPI server and job site code live in `backend/`, the plain JS interface in `frontend/`. The interface needs no build step.

```bash
python -m pytest tests -q
black --check . && mypy backend
```

The [guide](docs/GUIDE.md) (in Russian) covers settings, the scheduler and packaging.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Free for noncommercial use. For commercial use, ask the author.
