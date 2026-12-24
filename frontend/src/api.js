// api.js
// -------------------------------------------------------------
// One place for every network call + session (token) handling.
//
// Fixes vs the previous version:
//  - Session is restored from localStorage and *validated* against the
//    server (/api/auth/me) instead of being wiped on every page load.
//  - A 401 response (expired/invalid token) is treated specially:
//    the stale session is cleared and the caller is told to redirect
//    to /login, instead of surfacing a raw, confusing error string.
//  - Every error path returns a plain, readable message string.
// -------------------------------------------------------------

export const API_BASE = "http://127.0.0.1:5000/api";

export class AuthError extends Error {}

export function getToken() {
  return localStorage.getItem("token");
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem("user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSession(token, user) {
  localStorage.setItem("token", token);
  localStorage.setItem("user", JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
}

export async function api(path, opts = {}) {
  const token = getToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(opts.headers || {}),
  };

  let res;
  try {
    res = await fetch(API_BASE + path, { ...opts, headers });
  } catch (networkErr) {
    throw new Error(
      "Could not reach the server. Make sure the backend (python app.py) is running on http://127.0.0.1:5000."
    );
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    /* empty/non-JSON body is fine for some responses */
  }

  if (res.status === 401) {
    clearSession();
    throw new AuthError(data.error || "Your session has expired. Please sign in again.");
  }

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data;
}

// ---- Classes (Google-Classroom-style) ---------------------------------
export const classesApi = {
  list: () => api("/classes"),
  detail: (id) => api(`/classes/${id}`),
  create: (data) => api("/classes", { method: "POST", body: JSON.stringify(data) }),
  join: (code) => api("/classes/join", { method: "POST", body: JSON.stringify({ code }) }),
};

/** Validates a locally stored session against the server. Returns the user, or null. */
export async function restoreSession() {
  const token = getToken();
  const cachedUser = getStoredUser();
  if (!token || !cachedUser) return null;
  try {
    const d = await api("/auth/me");
    setSession(token, d.user); // refresh cached copy in case it changed
    return d.user;
  } catch {
    clearSession();
    return null;
  }
}
