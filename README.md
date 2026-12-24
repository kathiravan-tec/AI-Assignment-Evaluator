# AI Assignment Evaluator

A full-stack classroom application for creating classes and assignments, collecting student code submissions, running test cases, and generating AI-assisted feedback through OpenRouter. Teachers can review submissions and results. Students can work in an in-browser coding workspace. The project also includes role-based access, exam-session monitoring, and a password-reset flow.

> This repository is provided for learning and local demonstration. Do not deploy it to the public internet with the demo accounts or development configuration unchanged.

## Features

- Separate teacher and student roles
- Class and assignment management
- Student code submissions and an in-browser coding editor
- Test case execution and submission results
- AI-assisted feedback through OpenRouter
- Exam-session monitoring for tab and fullscreen changes
- Password reset by one-time email code when SMTP is configured
- Local SQLite database with sample data created by the seed script

## Technology

- Frontend: React, Vite, CodeMirror
- Backend: Python, Flask, Flask-SQLAlchemy, Flask-JWT-Extended
- Database: SQLite by default
- AI feedback: OpenRouter API

## Requirements

- Windows 10 or 11
- Python 3.10 or newer
- Node.js 20.19 or newer (npm is included with Node.js)
- Internet access for installing packages and using OpenRouter
- An OpenRouter API key for AI evaluation
- Optional compilers/runtimes if you want to execute submissions in those languages: GCC/G++, a Java JDK, and Node.js

Check that Python, Node.js, npm, and Git are available in PowerShell:

```powershell
py --version
node --version
npm --version
git --version
```

Git is only needed to clone the repository. If you downloaded the ZIP, you can skip the Git check.

## Download the project ZIP

On GitHub, open the green **Code** button and choose **Download ZIP**. Extract the downloaded ZIP. Open the extracted `AI-Assignment-Evaluator` project folder. It should contain `backend`, `frontend`, `docs`, and this `README.md`.

Do not try to run the ZIP while it is still compressed. Extract it first.

## Configure the backend `.env` file

The backend needs a private configuration file named `.env`. It is intentionally not included in GitHub or the ZIP because it may contain API keys, email passwords, and other private settings. The project includes a safe template named `backend/.env.example` instead.

Open PowerShell in the project folder, then run:

```powershell
cd backend
Copy-Item .env.example .env
notepad .env
```

Notepad opens the new `backend/.env` file. Set the values you need, save the file, and close Notepad.

### Required for AI-assisted evaluation

Create an OpenRouter API key in your OpenRouter account. Put it after `OPENROUTER_API_KEY=` in `backend/.env`:

```dotenv
OPENROUTER_API_KEY=put_your_own_key_here
OPENROUTER_MODEL=openrouter/free
```

Replace `put_your_own_key_here` with your actual key. Do not include quotation marks. Keep your key private. Never paste it into GitHub, the README, screenshots, or a public message. If you do not configure a key, the app can start, but AI-assisted evaluation will not work.

### Other `.env` settings

- `JWT_SECRET_KEY`: replace `change-this-secret` with a long private random value. This is used to sign login tokens.
- `FRONTEND_URL`: leave as `http://localhost:5173` for local use.
- `OPENROUTER_SITE_URL` and `OPENROUTER_APP_NAME`: the template values are fine for local use.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`: optional. Fill these only if you want password-reset codes sent by email. For Gmail, use a Google App Password, not your normal Gmail password. Keep it private.
- `GCC_PATH`, `GPP_PATH`, `JAVAC_PATH`, `JAVA_PATH`, and `NODE_PATH`: optional paths to installed language tools. If the tools are already available on your Windows PATH, leave these blank.

The `.env` file is ignored by Git. Do not remove that protection or commit this file. Each person who downloads the project should create their own `.env` from `.env.example` and enter their own private values.

## Install and run the project

Run the backend and frontend in two separate PowerShell windows. Keep the backend window running while you use the website.

### 1. Install backend packages and create the local demo database

In the first PowerShell window, change to the backend folder inside the extracted project. For example, if you extracted it to Downloads:

```powershell
cd "$env:USERPROFILE\Downloads\AI-Assignment-Evaluator-main\backend"
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
notepad .env
```

Set your `.env` values as described above, save and close Notepad. If you already made the `.env` file in the previous section, do not copy it again; just edit it with `notepad .env`.

Create the local SQLite database and sample accounts:

```powershell
.\.venv\Scripts\python.exe seed.py
```

Start the backend server:

```powershell
.\.venv\Scripts\python.exe app.py
```

Leave this window open. The backend API runs at `http://127.0.0.1:5000`.

### 2. Install frontend packages and start the website

Open a second PowerShell window and change to the frontend folder inside the same extracted project. For example:

```powershell
cd "$env:USERPROFILE\Downloads\AI-Assignment-Evaluator-main\frontend"
npm ci
npm run dev
```

Open the local URL that Vite prints in PowerShell. It is usually `http://localhost:5173`.

To stop either server, click its PowerShell window and press **Ctrl+C**.

## Local demo accounts

After running `seed.py`, use either local demo account to sign in:

| Role | Email | Password |
| --- | --- | --- |
| Teacher | `teacher@example.com` | `Teacher@123` |
| Student | `student@example.com` | `Student@123` |

These accounts are for local demonstration only. Change the passwords if you use the app beyond a local demo. Never reuse these credentials for another service.

## Troubleshooting

- **`py` is not recognized:** install Python and enable the option to add Python to PATH, then reopen PowerShell.
- **`npm` is not recognized:** install Node.js 20.19 or newer, then reopen PowerShell.
- **AI feedback fails:** check that `OPENROUTER_API_KEY` in `backend/.env` is valid and that the account can make requests to the selected model.
- **Password reset email fails:** check the SMTP settings. For Gmail, use an App Password. Email setup is optional for the rest of the app.
- **Code execution fails for one language:** install its compiler/runtime and ensure it is on PATH, or set its matching path variable in `backend/.env`.
- **The site cannot reach the API:** make sure the backend window is still running at `http://127.0.0.1:5000`.

## More setup notes

- `docs/OPENROUTER_SETUP.md` has additional OpenRouter notes.
- `docs/PASSWORD_RESET_EMAIL_SETUP.md` has additional email setup notes.
- `docs/VIVA.md` contains project explanation notes.

## Security and privacy

Never publish your real OpenRouter key, email password, private student submissions, or personal database. The local `.env` and SQLite database are excluded from the repository. If a secret is accidentally published, revoke or rotate it immediately.
