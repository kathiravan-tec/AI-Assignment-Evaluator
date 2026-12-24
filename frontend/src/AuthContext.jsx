import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { restoreSession, setSession, clearSession, getStoredUser } from "./api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Seed synchronously from localStorage so there's no flash of the login
  // page on reload; restoreSession() then confirms it's still valid.
  const [user, setUser] = useState(() => getStoredUser());
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    restoreSession().then((u) => {
      if (!cancelled) {
        setUser(u);
        setChecking(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback((token, u) => {
    setSession(token, u);
    setUser(u);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, checking, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
