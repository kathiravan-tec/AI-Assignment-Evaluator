import React from "react";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../AuthContext.jsx";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className={`app-shell role-shell-${user?.role || "guest"}`}>
      <header className="topbar">
        <div className="logo">
          <span className="logo-mark">&lt;/&gt;</span>
          <span className="logo-text">AI Assignment Evaluator</span><span className="workspace-badge">{user?.role === "teacher" ? "FACULTY" : "STUDENT"}</span>
        </div>
        <nav className="nav">
          <NavLink to="/dashboard" className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
            Dashboard
          </NavLink>
          <NavLink to="/classes" className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
            Classes
          </NavLink>
          <NavLink to="/assignments" className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
            All assignments
          </NavLink>
          {user?.role === "student" ? (
            <NavLink to="/results" className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
              My Results
            </NavLink>
          ) : (
            <NavLink to="/submissions" className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
              Submissions
            </NavLink>
          )}
        </nav>
        <div className="account-area">
          <span className="account-chip">
            <span className={`role-dot role-${user?.role}`} />
            {user?.name}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>
      <main className="page-fade" key={location.pathname}>
        <Outlet />
      </main>
    </div>
  );
}
