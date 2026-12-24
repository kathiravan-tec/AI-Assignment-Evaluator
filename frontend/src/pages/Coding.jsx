import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import CodeMirror from "@uiw/react-codemirror";
import { vscodeDark } from "@uiw/codemirror-theme-vscode";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { keymap, EditorView } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { api } from "../api.js";
import { useToast } from "../components/Toast.jsx";
import { PageLoader, PerfStats } from "../components/ui.jsx";
import { LANG_META } from "../constants.js";
import EvaluationPanel from "./EvaluationPanel.jsx";

function languageExtension(lang) {
  switch (lang) {
    case "python": return python();
    case "java": return java();
    case "javascript": return javascript();
    case "c":
    case "cpp":
    default: return cpp();
  }
}

export default function Coding() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [assignment, setAssignment] = useState(null);
  const [loadError, setLoadError] = useState("");

  // Which languages the *server* actually has a compiler/runtime for.
  // null while unknown = don't block anything yet (fail open, not closed).
  const [langAvailability, setLangAvailability] = useState(null);

  const [lang, setLang] = useState("python");
  const [code, setCode] = useState(LANG_META.python.template);
  const [input, setInput] = useState("madam");
  const [consoleText, setConsoleText] = useState("");
  const [runPerf, setRunPerf] = useState(null);
  const [status, setStatus] = useState("Ready");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [tab, setTab] = useState("console");
  const [problemTab, setProblemTab] = useState("description");

  // --- Test Console / Test Result panel: resizable + maximize/minimize ---
  // 'normal' = user-resizable via the drag handle (height in consoleHeight)
  // 'max'    = expands to fill nearly the whole editor pane
  // 'min'    = collapses to just the tab bar, maximizing editor space
  const DEFAULT_CONSOLE_HEIGHT = 260;
  const [consoleHeight, setConsoleHeight] = useState(DEFAULT_CONSOLE_HEIGHT);
  const [consoleMode, setConsoleMode] = useState("normal");
  const editorPaneRef = useRef(null);
  const draggingRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const submittingRef = useRef(false); // guards against a rapid double-click firing two submits

  function startResize(e) {
    e.preventDefault();
    draggingRef.current = true;
    setIsDragging(true);
    setConsoleMode("normal");
    document.body.style.cursor = "row-resize";
    window.addEventListener("mousemove", onResizeMove);
    window.addEventListener("mouseup", stopResize);
  }
  function onResizeMove(e) {
    if (!draggingRef.current || !editorPaneRef.current) return;
    const rect = editorPaneRef.current.getBoundingClientRect();
    const fromBottom = rect.bottom - e.clientY;
    const clamped = Math.min(Math.max(fromBottom, 90), rect.height - 160);
    setConsoleHeight(clamped);
  }
  function stopResize() {
    draggingRef.current = false;
    setIsDragging(false);
    document.body.style.cursor = "";
    window.removeEventListener("mousemove", onResizeMove);
    window.removeEventListener("mouseup", stopResize);
  }
  useEffect(() => () => stopResize(), []); // clean up listeners if the component unmounts mid-drag

  function toggleMaximize() {
    setConsoleMode((m) => (m === "max" ? "normal" : "max"));
  }
  function toggleMinimize() {
    setConsoleMode((m) => (m === "min" ? "normal" : "min"));
  }
  const consoleStyle =
    consoleMode === "min" ? { height: 44 } : consoleMode === "max" ? { height: "calc(100% - 54px)" } : { height: consoleHeight };

  // Real syntax highlighting + editor behavior (proper Tab/Shift+Tab indent,
  // bracket matching, undo history, active-line highlight) comes from
  // CodeMirror itself now instead of a hand-rolled textarea key handler.
  // Ctrl+Enter (Run) and Ctrl+S (mark saved) are added as a small custom
  // keymap; `runRef` avoids the extensions array needing to be rebuilt
  // (and the editor state reset) every time `run` changes identity.
  const runRef = useRef(() => {});
  useEffect(() => {
    runRef.current = run;
  });

  // Blocking copy/cut/paste as a React onCopy/onPaste on a wrapper div is
  // NOT enough: CodeMirror 6 registers its own clipboard handlers directly
  // on its editable DOM node, and those fire (and can stop the event) before
  // a handler on an ancestor ever sees it during bubbling. Intercepting via
  // CodeMirror's own `domEventHandlers` extension runs inside CM's own event
  // pipeline, ahead of its default clipboard handling, so `preventDefault`
  // here reliably blocks the paste/copy instead of just reacting after the
  // fact. The keydown check is a second layer for Ctrl/Cmd+C/V/X directly.
  const clipboardNoticeRef = useRef(() => {});
  useEffect(() => {
    clipboardNoticeRef.current = (action) => toast.error(`${action} is disabled in the code editor — type your own code for this test.`);
  });
  const noCopyPasteExtension = useMemo(
    () =>
      EditorView.domEventHandlers({
        copy(event) { event.preventDefault(); event.stopPropagation(); clipboardNoticeRef.current("Copy"); return true; },
        cut(event) { event.preventDefault(); event.stopPropagation(); clipboardNoticeRef.current("Cut"); return true; },
        paste(event) { event.preventDefault(); event.stopPropagation(); clipboardNoticeRef.current("Paste"); return true; },
        contextmenu(event) { event.preventDefault(); return true; },
        drop(event) { event.preventDefault(); return true; },
        keydown(event) {
          const mod = event.ctrlKey || event.metaKey;
          const k = event.key.toLowerCase();
          if (mod && (k === "c" || k === "v" || k === "x")) {
            event.preventDefault(); event.stopPropagation();
            clipboardNoticeRef.current(k === "c" ? "Copy" : k === "x" ? "Cut" : "Paste");
            return true;
          }
          return false;
        },
      }),
    []
  );

  const editorExtensions = useMemo(
    () => [
      languageExtension(lang),
      indentUnit.of("    "), // 4-space indent width for Tab / auto-indent
      noCopyPasteExtension,
      keymap.of([
        indentWithTab,
        { key: "Mod-Enter", run: () => { runRef.current(); return true; } },
        { key: "Mod-s", run: () => { setStatus("Saved"); return true; }, preventDefault: true },
      ]),
    ],
    [lang, noCopyPasteExtension]
  );

  useEffect(() => {
    setAssignment(null);
    setLoadError("");
    setLockdownStarted(false);
    setInFullscreen(false);
    setViolations(0);
    setShowWarning(false);
    setAutoFinishing(false);
    excursionActiveRef.current = false;
    leavingRef.current = false;
    violationsRef.current = 0;
    autoFinishTriggeredRef.current = false;
    api(`/assignments/${id}`)
      .then(setAssignment)
      .catch((e) => setLoadError(e.message));
  }, [id]);

  // --- Proctoring / lockdown mode -----------------------------------
  // Honest limit, worth stating plainly: NO web page, in ANY browser, can
  // actually block Alt+Tab (or Cmd+Tab, or the Windows/Meta key, or
  // Ctrl+Alt+Delete). Those are intercepted by the operating system itself
  // before the browser -- let alone a page running inside one -- ever sees
  // the keystroke; this is a deliberate OS/browser security boundary that
  // exists precisely so a website can never trap a user on a page. That is
  // also why a real lockdown tool like Safe Exam Browser is a separate
  // native application installed with elevated permissions, not a browser
  // tab. What a page CAN do:
  //   1. Best-effort request the Keyboard Lock API (Chromium only, and only
  //      while fullscreen) to capture a handful of in-browser shortcuts
  //      (Escape, Ctrl+W/T/N...) -- it explicitly excludes OS-level
  //      app-switching keys, so it does not and cannot cover Alt+Tab either.
  //   2. Reliably DETECT that the student left (tab hidden, window blurred,
  //      fullscreen exited) via the Page Visibility / focus / Fullscreen
  //      APIs, immediately after the fact, and respond with a clear warning
  //      and a blocking overlay until they return.
  // 2 warnings are given; the 3rd detected attempt auto-submits whatever
  // code currently exists, finishes the attempt (flagged for the teacher),
  // and sends the student back to the dashboard -- no further chances.
  const MAX_STRIKES = 3;
  const [lockdownStarted, setLockdownStarted] = useState(false);
  const [inFullscreen, setInFullscreen] = useState(false);
  const [violations, setViolations] = useState(0);
  // The warning overlay is intentionally its OWN state, separate from
  // `inFullscreen`. Earlier this only showed when the browser itself had
  // exited fullscreen -- but Alt+Tab to a different application often
  // leaves the browser's own fullscreen flag untouched (only the Page
  // Visibility API's "hidden" fires), so the overlay never appeared even
  // though the student had genuinely left. Now ANY detected excursion shows
  // the overlay and keeps it up until the student explicitly clicks back
  // in, regardless of what fullscreen happens to report.
  const [showWarning, setShowWarning] = useState(false);
  const [autoFinishing, setAutoFinishing] = useState(false);
  // Guards one "excursion" (however many of the events below fire for it)
  // from being counted/warned about more than once, until acknowledged.
  const excursionActiveRef = useRef(false);
  // True while the student is deliberately ending the test (Finish Test /
  // Back). Exiting fullscreen or losing focus at that point is OUR doing,
  // not a tab-switch, so it must never count as a strike.
  const leavingRef = useRef(false);
  // Synchronous strike counter -- `violations` (state) is for display only;
  // this ref is what the 3rd-strike decision is based on, so it can never
  // be stale across two excursions that land in the same tick.
  const violationsRef = useRef(0);
  const autoFinishTriggeredRef = useRef(false);

  async function releaseKeyboardLock() {
    try { if (navigator.keyboard?.unlock) navigator.keyboard.unlock(); } catch (e) { /* no-op */ }
  }

  async function startLockdown() {
    leavingRef.current = false;
    try {
      await document.documentElement.requestFullscreen();
      setInFullscreen(true);
    } catch (e) {
      toast.error("Your browser blocked fullscreen — you can still continue, but try allowing it for the full proctored experience.");
    }
    // Best-effort only: reserves a handful of in-browser shortcuts while in
    // fullscreen on Chromium-based browsers. Unsupported browsers, and OS
    // app-switching keys like Alt+Tab, silently fall through untouched.
    try {
      if (navigator.keyboard?.lock) {
        await navigator.keyboard.lock(["Escape", "Tab", "ControlLeft", "ControlRight", "KeyW", "KeyT", "KeyN"]);
      }
    } catch (e) { /* unsupported or blocked, fail silently */ }
    setLockdownStarted(true);
  }

  function exitLockdown() {
    leavingRef.current = true;
    releaseKeyboardLock();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setLockdownStarted(false);
  }

  // Called both when re-entering fullscreen from the overlay AND as the
  // "I'm back" acknowledgment -- clicking it is what actually dismisses the
  // warning, not the mere fact that the tab became visible again.
  async function resumeFullscreen() {
    try {
      await document.documentElement.requestFullscreen();
      setInFullscreen(true);
    } catch (e) {
      // Not fatal: the student may just be back on the same tab without
      // ever having lost fullscreen (e.g. an Alt+Tab excursion), in which
      // case this simply has nothing to do.
    }
    excursionActiveRef.current = false;
    setShowWarning(false);
  }

  // Whenever the student leaves the locked view -- tab switch, Alt+Tab /
  // Cmd+Tab to another window, minimizing, or exiting fullscreen with
  // Escape -- this fires. Strikes 1 and 2 show a blocking warning overlay
  // that stays up until they explicitly click back in (it does NOT
  // auto-clear just because visibility/fullscreen happens to look normal
  // again, since that's exactly the case -- Alt+Tab to another app -- that
  // silently failed to warn before). The 3rd strike auto-submits instead.
  function warnExcursion() {
    if (leavingRef.current) return;
    if (excursionActiveRef.current) return;
    excursionActiveRef.current = true;
    violationsRef.current += 1;
    const count = violationsRef.current;
    setViolations(count);
    if (count >= MAX_STRIKES) {
      if (!autoFinishTriggeredRef.current) {
        autoFinishTriggeredRef.current = true;
        autoFinishForMalpractice(count);
      }
      return;
    }
    setShowWarning(true);
    const remaining = MAX_STRIKES - count;
    toast.error(`⚠ Warning ${count} of ${MAX_STRIKES - 1}: switching tabs or windows is not allowed. ${remaining} more attempt${remaining === 1 ? "" : "s"} and your test will be auto-submitted and finished.`);
  }

  // The 3rd strike: auto-submit whatever code currently exists in the
  // editor, immediately finish the attempt (flagged for the teacher and
  // folded into the AI feedback as a possible malpractice case), and send
  // the student back to the dashboard. No confirmation, no further chances.
  async function autoFinishForMalpractice(count) {
    setShowWarning(true);
    setAutoFinishing(true);
    const reason = `Student attempted to switch tabs / left the locked fullscreen test view ${count} times.`;
    try {
      const r = await api("/submissions", {
        method: "POST",
        body: JSON.stringify({ assignment_id: assignment.id, language: lang, code, flag_reason: reason }),
      });
      setResult(r);
      try {
        await api(`/assignments/${assignment.id}/finish`, { method: "POST" });
      } catch (e) {
        // Already finished by some other race -- the flagged submission
        // above is what actually matters for the malpractice record.
      }
      toast.error("Test auto-submitted and finished: repeated tab switching was detected and flagged for your teacher.");
    } catch (e) {
      toast.error(`Auto-submit failed (${e.message}). Please contact your teacher immediately.`);
    } finally {
      exitLockdown();
      navigate("/dashboard");
    }
  }

  useEffect(() => {
    if (!lockdownStarted) return undefined;
    function onVisibility() {
      if (document.hidden) warnExcursion();
    }
    function onFullscreenChange() {
      setInFullscreen(!!document.fullscreenElement);
      if (!document.fullscreenElement) warnExcursion();
    }
    function onBlur() {
      warnExcursion();
    }
    // Best-effort early warning: on some OS/browser combinations the
    // keydown for Alt+Tab's "Tab" reaches the page before the OS finishes
    // switching focus away; when it does, this fires immediately. It will
    // NOT catch every Alt+Tab (most are intercepted by the OS before any
    // page ever sees them) -- the blur/visibility handlers above are what
    // actually catch it reliably, just slightly after the fact.
    function onKeyDown(e) {
      if (e.altKey && e.key === "Tab") {
        e.preventDefault();
        warnExcursion();
      }
    }
    function onBeforeUnload(e) {
      e.preventDefault();
      e.returnValue = "";
    }
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [lockdownStarted]);

  // Make sure we don't leave the browser stuck in fullscreen / keyboard-lock
  // if the student navigates away by some other route while still "locked".
  useEffect(() => () => {
    releaseKeyboardLock();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);

  function blockClipboard(e) {
    e.preventDefault();
    toast.error("Copy, cut and paste are disabled in the code editor during this test.");
  }

  useEffect(() => {
    fetchLanguages();
  }, []);

  function fetchLanguages() {
    return api("/languages")
      .then((list) => {
        const map = {};
        list.forEach((l) => (map[l.id] = l));
        setLangAvailability(map);
        return map;
      })
      .catch(() => setLangAvailability(null)); // silently degrade — don't block coding
  }

  const [showLangDiagnostics, setShowLangDiagnostics] = useState(false);

  async function recheckLanguages() {
    toast.info("Rechecking with the server…");
    const map = await fetchLanguages();
    if (map?.[lang]?.available === false) {
      toast.error(`${LANG_META[lang].name} is still unavailable on this server.`);
    } else if (map) {
      toast.success("Language availability refreshed.");
    }
  }

  const currentLangInfo = langAvailability?.[lang];
  const currentLangBlocked = currentLangInfo && currentLangInfo.available === false;

  function changeLanguage(v) {
    setLang(v);
    setCode(LANG_META[v].template);
    setConsoleText("");
    setRunPerf(null);
    setResult(null);
    setStatus("Ready");
  }

  async function run() {
    setRunning(true);
    setTab("console");
    setStatus("Running…");
    setConsoleText("");
    setRunPerf(null);
    try {
      const r = await api("/execute", { method: "POST", body: JSON.stringify({ language: lang, code, input }) });
      const statusLabel = {
        passed: "Accepted",
        compile_error: "Compile Error",
        runtime_error: "Runtime Error",
        timeout: "Time Limit Exceeded",
        tool_not_found: "Compiler / Runtime Not Installed",
        execution_error: "Execution Error",
        unsupported: "Unsupported Language",
      }[r.status] || r.status;
      const diagnostic = (r.stderr || "").trim();
      const output = (r.stdout || "").trimEnd();
      if (r.status === "passed") {
        setConsoleText(output ? output : "Program executed successfully but produced no output. Check whether your code prints the required result.");
      } else if (diagnostic) {
        setConsoleText(`${statusLabel}\n\n${diagnostic}`);
      } else {
        setConsoleText(`${statusLabel}\n\n${output || "The program did not produce output."}`);
      }
      setStatus(statusLabel);
      setRunPerf({ time_ms: r.time_ms, memory_kb: r.memory_kb });
    } catch (e) {
      setConsoleText(e.message);
      setStatus("Error");
    } finally {
      setRunning(false);
    }
  }

  async function submit() {
    if (submittingRef.current) return; // blocks a rapid double-click from firing twice
    submittingRef.current = true;
    setRunning(true);
    setTab("feedback");
    setStatus("Submitting and evaluating…");
    try {
      const r = await api("/submissions", {
        method: "POST",
        body: JSON.stringify({ assignment_id: assignment.id, language: lang, code }),
      });
      setResult(r);
      setStatus("Submitted and evaluated");
      toast.success("Submitted. You can keep editing and submit again, or click Finish Test when you're done.");
    } catch (e) {
      // A 409 here means the attempt was already finished (e.g. finished in
      // another tab) -- send them to view that final result instead of a
      // generic failure.
      if (e.status === 409 && e.data?.submission_id) {
        toast.error("This assignment was already finished.");
        navigate(`/submissions/${e.data.submission_id}`);
        return;
      }
      toast.error(e.message);
      setConsoleText(`Submission failed\n\n${e.message}`);
      setStatus("Submission failed");
      setTab("console");
    } finally {
      setRunning(false);
      submittingRef.current = false;
    }
  }

  const [finishing, setFinishing] = useState(false);

  async function finishTest() {
    if (!result) {
      toast.error("Submit at least once before finishing.");
      return;
    }
    // No confirm() popup: the native dialog steals focus / drops fullscreen,
    // which used to be counted as a 3rd tab-switch and auto-submitted the test.
    // Mark the exit as intentional BEFORE anything can blur or leave fullscreen.
    leavingRef.current = true;
    setFinishing(true);
    try {
      await api(`/assignments/${assignment.id}/finish`, { method: "POST" });
      toast.success("Test finished — your latest submission was sent to your teacher.");
      exitLockdown();
      navigate(assignment.class_id ? `/classes/${assignment.class_id}` : "/assignments");
    } catch (e) {
      // Finish failed and we're still in the test: resume normal proctoring.
      leavingRef.current = false;
      toast.error(e.message);
    } finally {
      setFinishing(false);
    }
  }

  function leaveWithoutFinishing() {
    exitLockdown();
    navigate(assignment?.class_id ? `/classes/${assignment.class_id}` : "/assignments");
  }

  if (loadError) {
    return (
      <section className="state-page">
        <h2>Couldn't open this assignment</h2>
        <p className="muted-text">{loadError}</p>
        <button className="btn btn-primary" onClick={() => navigate("/assignments")}>
          ← Back to assignments
        </button>
      </section>
    );
  }
  if (!assignment) return <PageLoader label="Loading challenge…" />;
  if (!assignment.can_attempt) return <section className="state-page"><h2>{assignment.locked ? "Assignment finished" : "Deadline passed"}</h2><p className="muted-text">{assignment.locked ? "You already clicked Finish Test for this assignment. You can attempt it again only if the teacher extends the due date." : "Ask your teacher to extend the due date."}</p><button className="btn btn-primary" onClick={leaveWithoutFinishing}>← Back to assignments</button></section>;

  if (!lockdownStarted) {
    return (
      <section className="state-page start-gate">
        <span className="tag-index">PROCTORED CHALLENGE</span>
        <h2>{assignment.title}</h2>
        <p className="muted-text">
          This challenge runs in a locked, fullscreen workspace. Once you start:
        </p>
        <ul className="start-gate-rules">
          <li>Copy, cut and paste are disabled in the code editor — you must type your own code.</li>
          <li>The window goes fullscreen and stays locked until you click <b>Finish Test</b>.</li>
          <li>Switching tabs or windows (including Alt+Tab) is detected — you'll get <b>2 warnings</b>, then the <b>3rd attempt automatically submits your code and finishes the test</b>, flagged for your teacher.</li>
        </ul>
        <button className="btn btn-primary btn-wide" onClick={startLockdown}>▣ Start Challenge</button>
        <button className="btn-back" onClick={leaveWithoutFinishing}>← Back to assignments</button>
      </section>
    );
  }

  return (
    <section className="coding-page" onContextMenu={(e) => e.preventDefault()}>
      {lockdownStarted && showWarning && (
        <div className="lockdown-overlay">
          <div className="lockdown-card">
            {autoFinishing ? (
              <>
                <span className="tag-index tag-danger">MALPRACTICE FLAGGED</span>
                <h2>Test auto-submitted</h2>
                <p>You switched tabs / left the locked view {MAX_STRIKES} times. Your latest code was auto-submitted and the test finished — this has been flagged for your teacher. Returning you to the dashboard…</p>
              </>
            ) : (
              <>
                <span className="tag-index tag-danger">TEST LOCKED — WARNING {violations} OF {MAX_STRIKES - 1}</span>
                <h2>You left the locked test view</h2>
                <p>
                  Switching tabs, using Alt+Tab, or exiting fullscreen during this proctored test is not allowed.
                  This has happened <b>{violations}</b> time{violations === 1 ? "" : "s"} so far.{" "}
                  {violations >= MAX_STRIKES - 1
                    ? <><b>One more attempt will auto-submit your code and finish the test</b>, flagged as possible malpractice.</>
                    : <>You have <b>{MAX_STRIKES - violations}</b> more attempt{MAX_STRIKES - violations === 1 ? "" : "s"} before that happens.</>}
                </p>
                <button className="btn btn-primary btn-wide" onClick={resumeFullscreen}>↩ I'm back — continue the test</button>
              </>
            )}
          </div>
        </div>
      )}
      <div className="coding-top">
        <button className="btn-back" onClick={leaveWithoutFinishing} title="Leave without finishing — you can come back later">
          ← Assignments
        </button>
        <div className="challenge-title">
          <span className="tag-index">CODING CHALLENGE</span>
          {assignment.due_date && <span className="due-chip">Due {new Date(assignment.due_date).toLocaleString()}</span>}
          <h1>{assignment.title}</h1>
        </div>
        <div className="top-actions">
          <button className="btn-run" disabled={running} onClick={run}>
            ▶ Run
          </button>
          <button className="btn-submit" disabled={running} onClick={submit}>
            {result ? "Submit again" : "Submit"}
          </button>
          <button className="btn-finish" disabled={finishing || !result} onClick={finishTest} title={!result ? "Submit at least once first" : "Locks in your latest submission for grading"}>
            {finishing ? "Finishing…" : "✓ Finish Test"}
          </button>
        </div>
      </div>

      {currentLangBlocked && (
        <div className="lang-warning">
          <b>{LANG_META[lang].name} isn't installed on the server yet.</b>
          <p>{currentLangInfo.hint}</p>
          <p className="lang-warning-sub">
            This is a <b>one-time setup on the computer running the backend</b> — every student
            connects to that same one server, so this isn't something to install per-student.
            Once it's installed there, restart <code>python app.py</code> (a browser refresh
            alone won't pick it up) — Python and JavaScript already work without any extra setup.
            If it's already installed and you've restarted the backend but this still shows,
            set the exact path in <code>backend/.env</code> (e.g. <code>GPP_PATH=...</code>) to
            bypass auto-detection entirely — see "Show details" below for what was searched.
          </p>
          <div className="lang-warning-actions">
            <button type="button" className="lang-recheck-btn" onClick={recheckLanguages}>
              ⟳ Recheck now
            </button>
            <button
              type="button"
              className="lang-recheck-btn ghost"
              onClick={() => setShowLangDiagnostics((v) => !v)}
            >
              {showLangDiagnostics ? "Hide details" : "Show details"}
            </button>
          </div>
          {showLangDiagnostics && currentLangInfo.trace && (
            <pre className="lang-trace">
              {Object.entries(currentLangInfo.trace)
                .map(([tool, steps]) => `${tool}:\n  ${steps.join("\n  ")}`)
                .join("\n\n")}
            </pre>
          )}
        </div>
      )}

      <div className="coding-layout">
        <aside className="problem-pane">
          <div className="problem-tabs">
            <button className={problemTab === "description" ? "active" : ""} onClick={() => setProblemTab("description")}>▣ Description</button>
            <button className={problemTab === "editorial" ? "active" : ""} onClick={() => setProblemTab("editorial")}>Editorial</button>
            <button className={problemTab === "solutions" ? "active" : ""} onClick={() => setProblemTab("solutions")}>Solutions</button>
            <button className={problemTab === "submissions" ? "active" : ""} onClick={() => setProblemTab("submissions")}>Submissions</button>
          </div>

          {problemTab === "description" && (
            <div className="problem-content">
              <span className="tag-index">PROBLEM</span>
              <h2>{assignment.title}</h2>
              <div className="problem-description">{assignment.description}</div>
              <div className="problem-meta">
                <span>Hidden tests: {assignment.test_case_count}</span>
                {assignment.due_date && <span>Due {new Date(assignment.due_date).toLocaleString()}</span>}
              </div>
            </div>
          )}

          {problemTab === "editorial" && (
            <div className="problem-content problem-placeholder">
              <span className="tag-index">EDITORIAL</span>
              <p>Your teacher hasn't published a walkthrough for this assignment yet.</p>
            </div>
          )}

          {problemTab === "solutions" && (
            <div className="problem-content problem-placeholder">
              <span className="tag-index">SOLUTIONS</span>
              <p>
                There's no public solutions bank here on purpose — this is a graded
                assignment your teacher wrote for your class, not a shared problem archive.
              </p>
            </div>
          )}

          {problemTab === "submissions" && (
            <div className="problem-content problem-placeholder">
              <span className="tag-index">SUBMISSIONS</span>
              <p>
                {result
                  ? "You've submitted at least once — check the Test Result tab. You can keep editing and submit again as many times as you like."
                  : "You haven't submitted this assignment yet. Once you click "}
                {!result && <b>Submit</b>}
                {!result && ", your result appears in the Test Result tab. You can submit as many times as you want to fix failing tests — nothing is final until you click "}
                {!result && <b>Finish Test</b>}
                {!result && "."}
              </p>
            </div>
          )}
        </aside>

        <div className="editor-pane" ref={editorPaneRef}>
          <div className="editor-toolbar">
            <div className="editor-language">
              <span className="code-symbol">&lt;/&gt;</span>
              <select value={lang} onChange={(e) => changeLanguage(e.target.value)}>
                {Object.entries(LANG_META).map(([id2, x]) => (
                  <option key={id2} value={id2}>{x.name}{langAvailability?.[id2]?.available === false ? " (unavailable)" : ""}</option>
                ))}
              </select>
              <span className="editor-divider">•</span>
              <span className="editor-auto">Auto</span>
            </div>
            <div className="editor-tools">
              <button type="button" title="Reset starter code" onClick={() => { setCode(LANG_META[lang].template); setStatus("Reset"); }}>↶</button>
              <button type="button" title="Keyboard: Tab = indent, Shift+Tab = unindent">⌘</button>
              <button type="button" title="Keyboard shortcuts" onClick={() => setStatus("Tab indent • Shift+Tab unindent • Ctrl+Enter run • Ctrl+S save")}>?</button>
            </div>
          </div>
          <div
            className="editor-wrap"
            onCopyCapture={blockClipboard}
            onCutCapture={blockClipboard}
            onPasteCapture={blockClipboard}
            onDropCapture={blockClipboard}
            onContextMenuCapture={(e) => e.preventDefault()}
          >
            <CodeMirror
              value={code}
              height="100%"
              theme={vscodeDark}
              extensions={editorExtensions}
              basicSetup={{ autocompletion: true, foldGutter: true }}
              onChange={(value) => setCode(value)}
            />
          </div>

          <div
            className={`resize-handle ${consoleMode !== "normal" ? "disabled" : ""}`}
            onMouseDown={consoleMode === "normal" ? startResize : undefined}
            title={consoleMode === "normal" ? "Drag to resize" : ""}
          >
            <span className="resize-grip" />
          </div>

          <div className={`console console-${consoleMode} ${isDragging ? "no-transition" : ""}`} style={consoleStyle}>
            <div className="console-tabs">
              <button className={tab === "console" ? "selected" : ""} onClick={() => setTab("console")}>
                Test Console
              </button>
              <button className={tab === "feedback" ? "selected" : ""} onClick={() => setTab("feedback")}>
                Test Result
              </button>
              <span className="console-status">{status}</span>
              <div className="console-window-controls">
                <button
                  type="button"
                  title={consoleMode === "min" ? "Restore" : "Minimize"}
                  onClick={toggleMinimize}
                >
                  {consoleMode === "min" ? "▾" : "—"}
                </button>
                <button
                  type="button"
                  title={consoleMode === "max" ? "Restore" : "Maximize"}
                  onClick={toggleMaximize}
                >
                  {consoleMode === "max" ? "⤡" : "⤢"}
                </button>
              </div>
            </div>
            {consoleMode !== "min" &&
              (tab === "console" ? (
                <>
                  <div className="console-input">
                    <label>Custom input</label>
                    <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Enter input for Run" />
                  </div>
                  <pre>{consoleText || "Run your code to see output here."}</pre>
                  {runPerf && <div className="run-perf-row"><PerfStats runtimeMs={runPerf.time_ms} memoryKb={runPerf.memory_kb} /></div>}
                </>
              ) : result ? (
                <EvaluationPanel result={result} onExit={leaveWithoutFinishing} />
              ) : (
                <div className="feedback-empty">Submit your solution to see test results, score and feedback.</div>
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}
