<div align="center">

<h1>CrossJob-AI</h1>

<p><b>Приложение, которое откликается на вакансии за вас.</b><br>
Подбирает их под ваше резюме, пишет письма и ведёт переписку с HR.</p>

[![CI](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/deuteriumZzz/CrossJob-AI/actions/workflows/ci.yml)
[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](requirements.txt)
[![License](https://img.shields.io/badge/license-PolyForm_Noncommercial-8A63D2)](LICENSE)

[Быстрый старт](#быстрый-старт) · [Гайд](docs/GUIDE.md) · [Релизы](https://github.com/deuteriumZzz/CrossJob-AI/releases) · [English](README.en.md)

<img src="assets/cover.webp" alt="Главный экран во время работы: GetMatch, Авито, LinkedIn, GeekJob и Хабр по очереди" width="100%">

</div>

## Что умеет

Вы загружаете резюме и задаёте фильтры. CrossJob собирает вакансии и отдаёт их нейросети, а та сравнивает каждую с резюме и ставит оценку от 1 до 10. К подходящим приложение пишет письмо по фактам из резюме. У отсеянных показывает причину.

```mermaid
flowchart LR
    A[Вакансии] --> B[Ваши фильтры]
    B --> C[Оценка 1–10]
    C -->|подходит| D[Письмо]
    C -->|нет| X[Причина отказа]
    D --> E[Отклик]
    E --> F[Чат, анкета,<br>собеседование]
```

Ещё оно умеет:

- откликаться по кнопке, по расписанию или круглосуточно, с дневным лимитом и паузами;
- заполнять анкеты LinkedIn, Google и Яндекса (если ответа нет в резюме, покажет вопрос вам);
- собирать чаты hh и Telegram в одно окно и готовить черновики ответов;
- искать почту HR на сайтах компаний и писать им через ваш Gmail.

## Площадки

Отклики уходят на HeadHunter, Хабр Карьеру, GetMatch, GeekJob, Авито и LinkedIn. На LinkedIn приложение подаётся через Easy Apply и пишет по-английски.

В Telegram-каналах оно находит вакансии и готовит сообщение для HR. Отправляете его вы, а если включите автоотправку, то бот.

## Как это выглядит

<table>
  <tr>
    <td width="50%"><img src="assets/chat.webp" alt="Общение: чаты hh и Telegram в одном списке"><br>Чаты hh и Telegram. Красным отмечены новые сообщения.</td>
    <td width="50%"><img src="assets/analytics.webp" alt="Аналитика: воронка откликов"><br>Сколько откликов посмотрели, на сколько ответили и куда позвали.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="assets/agent.webp" alt="Настройки LinkedIn: агент, который заполняет анкеты"><br>Агент Линк заполняет анкеты LinkedIn и запоминает ответы, которые форма приняла.</td>
  </tr>
</table>

<sub>Компании, переписка и цифры на картинках вымышленные.</sub>

## Быстрый старт

Нужны Python 3.13 и Google Chrome.

```bash
git clone https://github.com/deuteriumZzz/CrossJob-AI.git
cd CrossJob-AI
python3.13 -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt -r requirements-desktop.txt
python -m backend.desktop
```

При первом запуске приложение попросит ключ нейросети, должности и вход на площадку. Бесплатный ключ дают [Gemini](https://aistudio.google.com) и [Groq](https://console.groq.com). Добавьте резюме в настройках, вернитесь на главную и нажмите на сцену площадки, чтобы начать.

Для первой пробы выключите «Отправлять отклики» в настройках площадки: приложение будет искать без отправки. На hh такого переключателя нет, там отклики уходят сразу после запуска.

> В [релизах](https://github.com/deuteriumZzz/CrossJob-AI/releases) есть сборки для macOS и Windows, но последняя (v0.3.3-alpha) старше этого кода. Чтобы увидеть новый интерфейс, запускайте из исходников.

Кроме Gemini и Groq можно подключить ChatGPT, Claude, DeepSeek, OpenRouter и другие роутеры или свой адрес. Добавьте две нейросети, и при сбое первой приложение перейдёт на вторую.

## Прежде чем запускать

- Площадка может ограничить ваш аккаунт за автоматические отклики. Начните с небольшого дневного лимита.
- Резюме, ключи и входы хранятся на вашем компьютере в папке `data_folder/` без шифрования. Нейросеть получает тексты резюме, вакансий и переписки.
- На площадки вы входите сами, и капчу тоже решаете сами. Пароли от площадок приложение не сохраняет.
- Проект в альфе. Площадки меняют сайты, и отклики могут перестать работать. Если заметили поломку, напишите в [Issues](https://github.com/deuteriumZzz/CrossJob-AI/issues).

## Разработка

Сервер на FastAPI и код площадок лежат в `backend/`, интерфейс на чистом JS в `frontend/`. Собирать интерфейс не нужно.

```bash
python -m pytest tests -q
black --check . && mypy backend
```

Настройки, планировщик и сборку приложения описывает [гайд](docs/GUIDE.md).

## Лицензия

[PolyForm Noncommercial 1.0.0](LICENSE). Для некоммерческих целей бесплатно, для коммерческих спросите автора.
