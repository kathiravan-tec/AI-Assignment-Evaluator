# Real Password Reset Email Setup

The Forgot Password flow now works like a normal production-style password reset:

1. User clicks **Forgot password**.
2. User enters the email registered on the account.
3. The backend generates a random 6-digit OTP.
4. The OTP is emailed to that address through SMTP.
5. The user enters the OTP in the application.
6. If the OTP matches and is still valid (10 minutes), the backend issues a short-lived reset ticket.
7. The user enters and confirms a new password.
8. The password is updated securely using the existing password hash, and the user is returned to Login.

The OTP is **never returned in the API response** and is not shown in the browser.

## Gmail setup (recommended for local testing)

1. Use a Gmail account that will act as the application's sender.
2. Turn on **2-Step Verification** for that Google account.
3. Create a **Google App Password** for the application.
4. Copy `.env.example` to `.env` in the `backend` folder if `.env` does not exist.
5. Set:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-sender@gmail.com
SMTP_PASSWORD=your-16-character-google-app-password
SMTP_FROM=your-sender@gmail.com
```

6. Restart the Flask backend after changing `.env`.
7. Use an account registered with a real email address and test **Forgot password**.

The sender account does not have to be the same as the recipient. For example, a Gmail sender can send the reset code to a student's Gmail, Outlook, Yahoo, or college email address.

## Important

- Do **not** put your normal Gmail password in `SMTP_PASSWORD`.
- Do **not** commit `backend/.env` to Git or share it publicly.
- If SMTP is not configured, the application now shows a clear configuration error instead of displaying the OTP on the page.
- OTPs expire after 10 minutes and are single-use.
- After OTP verification, the reset ticket expires after 15 minutes.
