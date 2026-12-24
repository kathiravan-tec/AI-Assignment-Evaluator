# OpenRouter AI setup

This project uses OpenRouter for LLM-based assignment evaluation. OpenRouter provides an OpenAI-compatible chat API and currently offers a free-model router named `openrouter/free`. The free router selects from available free models.

## 1. Create an API key

Create a key from the OpenRouter dashboard:

https://openrouter.ai/settings/keys

Keep the key private. Do not commit it to Git or put it in screenshots.

## 2. Configure `backend/.env`

```env
JWT_SECRET_KEY=change-this-secret
OPENROUTER_API_KEY=your_key_here
OPENROUTER_MODEL=openrouter/free
OPENROUTER_SITE_URL=http://localhost:5173
OPENROUTER_APP_NAME=AI Assignment Evaluator

GCC_PATH=
GPP_PATH=
JAVAC_PATH=
JAVA_PATH=
NODE_PATH=
```

## 3. Install dependencies

```bash
pip install -r requirements.txt
```

The project uses the existing `requests` package to call OpenRouter, so a separate Gemini SDK is not required.

## 4. How evaluation works

The compiler/test runner executes the student's code and produces the authoritative test evidence. OpenRouter then receives the assignment, teacher rubric, complete submitted code, and actual test results and generates individualized rubric reasons and overall feedback.

OpenRouter does **not** execute the student's program.

## 5. Free-tier limitation

OpenRouter's Free plan currently lists free models and a 50-request/day rate limit. Free model availability can change, so `openrouter/free` is used rather than hard-coding one free model.
