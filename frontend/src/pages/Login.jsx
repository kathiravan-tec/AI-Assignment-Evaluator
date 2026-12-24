import React, { useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useToast } from "../components/Toast.jsx";

export default function Login() {
  const [mode, setMode] = useState("signin"); // 'signin' | 'register'
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "student" });
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const returnTo = location.state?.from?.pathname || "/dashboard";

  function switchMode(next) {
    setMode(next);
    setForm((f) => ({ ...f, password: "" }));
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "register") {
        await api("/auth/register", { method: "POST", body: JSON.stringify(form) });
        toast.success("Account created — please sign in to continue.");
        switchMode("signin");
      } else {
        const d = await api("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email: form.email, password: form.password }),
        });
        login(d.token, d.user);
        navigate(returnTo, { replace: true });
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-aside">
        <div className="login-aside-inner">
          <span className="tag-index">PLATFORM</span>
          <h1>Grade code the way you'd want yours graded.</h1>
          <p>
            Automated tests confirm correctness. LLM-assisted rubric scoring evaluates
            quality, readability and practices. The instructor always has the final say.
          </p>
          <ul className="login-points">
            <li>Multi-language workspace — Python, C, C++, Java, JavaScript</li>
            <li>Unlimited practice runs before you submit</li>
            <li>Rubric-wise, criterion-level feedback on every submission</li>
          </ul>
        </div>
      </div>

      <div className="login-form-side">
        <div className="login-box">
          <div className="brand-mark">&lt;/&gt;</div>
          <h2>AI Assignment Evaluator</h2>
          <p className="sub">Intelligent programming assessment platform</p>

          <div className="tabs">
            <button type="button" className={mode === "signin" ? "active" : ""} onClick={() => switchMode("signin")}>
              Sign in
            </button>
            <button type="button" className={mode === "register" ? "active" : ""} onClick={() => switchMode("register")}>
              Create account
            </button>
          </div>

          <form onSubmit={submit} className="stack-form">
            {mode === "register" && (
              <input
                placeholder="Full name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            )}
            <input
              type="email"
              placeholder={mode === "register" ? "yourname@gmail.com" : "Email address"}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              pattern={mode === "register" ? "^[a-zA-Z0-9._%+-]+@gmail\\.com$" : undefined}
              title={mode === "register" ? "Please use a real Gmail address" : undefined}
              required
            />
            {mode === "register" && (
              <p className="field-hint">A real Gmail address is required — it's how we'll send you a reset code if you ever forget your password.</p>
            )}
            <input
              type="password"
              placeholder="Password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
            />
            {mode === "signin" && (
              <Link className="forgot-password-link" to="/forgot-password">
                Forgot password?
              </Link>
            )}
            {mode === "register" && (
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="student">Student</option>
                <option value="teacher">Teacher</option>
              </select>
            )}
            <button className="btn btn-primary btn-wide" disabled={busy}>
              {busy
                ? mode === "register"
                  ? "Creating…"
                  : "Signing in…"
                : mode === "register"
                ? "Create account"
                : "Sign in"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
