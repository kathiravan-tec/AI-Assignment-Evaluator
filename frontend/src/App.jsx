import React from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";
import { PageLoader } from "./components/ui.jsx";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Assignments from "./pages/Assignments.jsx";
import Classes from "./pages/Classes.jsx";
import ClassDetail from "./pages/ClassDetail.jsx";
import Coding from "./pages/Coding.jsx";
import Results from "./pages/Results.jsx";
import TeacherSubmissions from "./pages/TeacherSubmissions.jsx";
import AssignmentRoster from "./pages/AssignmentRoster.jsx";
import SubmissionDetail from "./pages/SubmissionDetail.jsx";

/**
 * Guards every real page behind a valid session.
 *
 * This is the key fix for the old "reload wipes everything" bug: instead of
 * clearing the session on every mount, we wait for `checking` to resolve
 * (AuthContext validates the localStorage token against /api/auth/me) and
 * only redirect to /login if that check actually fails. A reload on
 * /assignments/7 or /submissions/12 now re-validates the session and stays
 * on that same URL instead of bouncing back to a blank dashboard.
 */
function RequireAuth({ children }) {
  const { user, checking } = useAuth();
  const location = useLocation();

  if (checking) return <PageLoader label="Restoring your session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

function RedirectIfAuthed({ children }) {
  const { user, checking } = useAuth();
  if (checking) return <PageLoader label="Loading…" />;
  if (user) return <Navigate to="/dashboard" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <RedirectIfAuthed>
            <Login />
          </RedirectIfAuthed>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <RedirectIfAuthed>
            <ForgotPassword />
          </RedirectIfAuthed>
        }
      />

      {/*
        The coding workspace is deliberately OUTSIDE the shared Layout/topbar
        below. Nesting it under Layout meant the site's own Dashboard /
        Classes / Log out nav links sat visibly above the "locked" test at
        all times -- a one-click escape hatch that bypassed the whole
        fullscreen/warning system entirely, since an in-app link click
        never fires a visibilitychange, blur, or fullscreen-exit event.
        A real proctored test screen shouldn't share chrome with the rest
        of the app at all, so it gets its own route with no nav bar.
      */}
      <Route
        path="/assignments/:id"
        element={
          <RequireAuth>
            <Coding />
          </RequireAuth>
        }
      />

      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/classes" element={<Classes />} />
        <Route path="/classes/:id" element={<ClassDetail />} />
        <Route path="/assignments" element={<Assignments />} />
        <Route path="/assignments/:id/roster" element={<AssignmentRoster />} />
        <Route path="/results" element={<Results />} />
        <Route path="/submissions" element={<TeacherSubmissions />} />
        <Route path="/submissions/:id" element={<SubmissionDetail />} />
      </Route>

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
