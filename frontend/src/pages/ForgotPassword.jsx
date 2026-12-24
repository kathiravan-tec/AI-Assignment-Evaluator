import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";

// A 3-step wizard, all on one page/route (no more emailed link to click):
//   1. Enter account email -> a 6-digit code is emailed to it.
//   2. Enter that code -> verified against the server, which hands back a
//      short-lived reset ticket (never the code itself, so it can't be
//      replayed against the final step).
//   3. Choose + confirm a new password, submitted with that ticket.
export default function ForgotPassword() {
  const navigate = useNavigate();
  const [step, setStep] = useState("email"); // 'email' | 'code' | 'password' | 'done'
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submitEmail(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await api("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
      setNotice(d.message);
      // The server sends the OTP to the account email. The code is never
      // returned to the browser; the user must enter the code from their
      // mailbox.
      if (d.can_verify) setStep("code");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await api("/auth/verify-reset-code", { method: "POST", body: JSON.stringify({ email, code }) });
      setResetToken(d.reset_token);
      setStep("password");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(e) {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      await api("/auth/reset-password", { method: "POST", body: JSON.stringify({ token: resetToken, password }) });
      setStep("done");
      setTimeout(() => navigate("/login", { replace: true }), 2000);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-aside">
        <div className="login-aside-inner">
          <span className="tag-index">ACCOUNT RECOVERY</span>
          <h1>Forgot your password?</h1>
          <p>
            {step === "email" && "Enter the email address on your account and we'll send a reset code to it."}
            {step === "code" && "Enter the 6-digit code we sent to your email."}
            {step === "password" && "Choose a new password for your account."}
            {step === "done" && "All set — redirecting you to sign in."}
          </p>
        </div>
      </div>

      <div className="login-form-side">
        <div className="login-box">
          <div className="brand-mark">&lt;/&gt;</div>
          <h2>Reset your password</h2>
          <p className="sub">
            {step === "email" && "Step 1 of 3 — verify your email"}
            {step === "code" && "Step 2 of 3 — enter your code"}
            {step === "password" && "Step 3 of 3 — set a new password"}
            {step === "done" && "Done"}
          </p>

          {error && <div className="info-banner warn-banner">{error}</div>}

          {step === "email" && (
            <form onSubmit={submitEmail} className="stack-form">
              {notice && <div className="info-banner">{notice}</div>}
              <input
                type="email"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
                required
              />
              <button className="btn btn-primary btn-wide" disabled={busy || !email.trim()}>
                {busy ? "Sending…" : "Send reset code"}
              </button>
              <Link className="btn-back" to="/login">← Back to sign in</Link>
            </form>
          )}

          {step === "code" && (
            <form onSubmit={submitCode} className="stack-form">
              {notice && <div className="info-banner">{notice}</div>}
              <input
                className="otp-input"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
              />
              <button className="btn btn-primary btn-wide" disabled={busy || code.length !== 6}>
                {busy ? "Verifying…" : "Verify code"}
              </button>
              <button type="button" className="btn-back" onClick={() => setStep("email")}>← Use a different email</button>
            </form>
          )}

          {step === "password" && (
            <form onSubmit={submitPassword} className="stack-form">
              <input
                type="password"
                placeholder="New password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                required
              />
              <input
                type="password"
                placeholder="Confirm new password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
              <button className="btn btn-primary btn-wide" disabled={busy}>
                {busy ? "Resetting…" : "Reset password"}
              </button>
            </form>
          )}

          {step === "done" && (
            <div className="stack-form">
              <div className="info-banner">Password reset — redirecting you to sign in…</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
