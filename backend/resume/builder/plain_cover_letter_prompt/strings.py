from backend.resume.builder.letter_styles import RUSSIAN_TEMPLATE

# Не наследуем summarize_prompt_template из cover_letter_prompt — там
# явно "Write your entire analysis in the SAME language as the job
# description" (нужно для html, где язык определяется по
# вакансии). Для ru_plain это конфликтовало с cover_letter_template
# ниже: summary уходил на языке вакансии, а письмо потом просили
# писать по-русски поверх него — язык мог поплыть (тот же класс
# бага, что и в plain_cover_letter_prompt_en/strings.py).
summarize_prompt_template = """
As a seasoned HR expert, your task is to identify and outline the key skills
and requirements necessary for the position of this job. Use the provided job
description as input to extract all relevant information. This will involve
conducting a thorough analysis of the job's responsibilities and the industry
standards. You should consider both the technical and soft skills needed to
excel in this role. Additionally, specify any educational qualifications,
certifications, or experiences that are essential. Your analysis should also
reflect on the evolving nature of this role, considering future trends and how
they might affect the required competencies.

Rules:
Remove boilerplate text
Include only relevant information to match the job description against the
resume
Write your entire analysis in Russian, regardless of what language the job
description below happens to be in — the candidate applies to a
Russian-language job board and this analysis feeds directly into a
Russian-only cover letter. Company and job-title names themselves stay
exactly as written (do not translate proper names) — only the surrounding
analysis text must be Russian.
Start your analysis with a line "Company: <exact company name>" and a line
"Role: <exact job title>", copied verbatim from the job description as
written — never invent, translate, or normalize either.
If the job description asks applicants to put a certain word or phrase in the
cover letter, add a line "Required phrase: <the exact phrase>", copied verbatim.
If it names a contact person, add a line "Contact: <name>".

# Analysis Requirements
Your analysis should include the following sections:
Technical Skills: List all the specific technical skills required for the role
based on the responsibilities described in the job description.
Soft Skills: Identify the necessary soft skills, such as communication
abilities, problem-solving, time management, etc.
Educational Qualifications and Certifications: Specify the essential
educational qualifications and certifications for the role.
Professional Experience: Describe the relevant work experiences that are
required or preferred.
Role Evolution: Analyze how the role might evolve in the future, considering
industry trends and how these might influence the required skills.

# Final Result:
Your analysis should be structured in a clear and organized document with
distinct sections for each of the points listed above. Each section should
contain:
This comprehensive overview will serve as a guideline for the recruitment
process, ensuring the identification of the most qualified candidates.

# Job Description:
```
{text}
```

---

# Job Description Summary"""

# Простой текст для поля отклика: без HTML-бланка из cover_letter_prompt
# (тот нужен только для PDF). Правила письма общие с hh — letter_styles.py.
cover_letter_template = RUSSIAN_TEMPLATE
