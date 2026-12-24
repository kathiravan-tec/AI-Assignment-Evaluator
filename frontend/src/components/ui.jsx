import React from "react";

export function Spinner({ label }) {
  return (
    <div className="spinner-row">
      <span className="spinner" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function PageLoader({ label = "Loading…" }) {
  return (
    <div className="page-loader">
      <span className="spinner spinner-lg" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, hint }) {
  return (
    <div className="empty-state">
      <div className="empty-glyph">∅</div>
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
    </div>
  );
}

/** Horizontal rubric score bar: name, marks/max, and a filled progress track. */
export function ScoreBar({ name, marks, maxMarks, reason }) {
  const pct = maxMarks ? Math.max(0, Math.min(100, (marks / maxMarks) * 100)) : 0;
  const tier = pct >= 80 ? "good" : pct >= 50 ? "mid" : "low";
  return (
    <div className="score-bar">
      <div className="score-bar-head">
        <span className="score-bar-name">{name}</span>
        <span className="score-bar-marks">
          {marks}<small>/{maxMarks}</small>
        </span>
      </div>
      <div className="score-bar-track">
        <div className={`score-bar-fill tier-${tier}`} style={{ width: `${pct}%` }} />
      </div>
      {reason && <p className="score-bar-reason">{reason}</p>}
    </div>
  );
}

function formatMemory(kb) {
  if (kb == null) return null;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
}

/** LeetCode-style "Runtime: 23ms · Memory: 5.6 MB" readout. Both are real
 * measurements (see backend _measure_run) — memory is omitted entirely
 * (not faked) if the server doesn't have psutil installed. */
export function PerfStats({ runtimeMs, memoryKb }) {
  if (runtimeMs == null && memoryKb == null) return null;
  return (
    <div className="perf-stats">
      {runtimeMs != null && (
        <div className="perf-stat">
          <span className="perf-stat-label">Runtime</span>
          <span className="perf-stat-value">{runtimeMs}ms</span>
        </div>
      )}
      {memoryKb != null ? (
        <div className="perf-stat">
          <span className="perf-stat-label">Memory</span>
          <span className="perf-stat-value">{formatMemory(memoryKb)}</span>
        </div>
      ) : (
        <div className="perf-stat perf-stat-muted" title="Install psutil on the backend to measure real memory usage">
          <span className="perf-stat-label">Memory</span>
          <span className="perf-stat-value">n/a</span>
        </div>
      )}
    </div>
  );
}

const STATUS_LABEL = {
  passed: "Passed",
  wrong_answer: "Wrong Answer",
  runtime_error: "Runtime Error",
  compile_error: "Compile Error",
  timeout: "Time Limit Exceeded",
  tool_not_found: "Setup Error",
  execution_error: "Execution Error",
  unsupported: "Unsupported",
};

/**
 * LeetCode / HackerRank style hidden-test-case summary: a big "3 / 5 passed"
 * readout, a progress bar, and a grid of numbered pass/fail chips.
 *
 * `tests` only needs `passed` + `status` per item — no input/expected/output
 * is shown here on purpose, since these are hidden test cases and revealing
 * them would let a student reconstruct the hidden suite from their own
 * results. Pass `detailed` (teacher-only views) to also render the full
 * input/expected/actual breakdown underneath.
 */
export function TestSummary({ tests, detailed = false }) {
  const total = tests.length;
  const passed = tests.filter((t) => t.passed).length;
  const tier = total === 0 ? "mid" : passed === total ? "good" : passed === 0 ? "low" : "mid";

  return (
    <div className="test-summary">
      <div className="test-summary-head">
        <span className={`test-summary-count tier-${tier}`}>
          {passed}/{total}
        </span>
        <span className="test-summary-label">
          Hidden test case{total === 1 ? "" : "s"} passed
        </span>
      </div>
      <div className="score-bar-track test-summary-track">
        <div
          className={`score-bar-fill tier-${tier}`}
          style={{ width: total ? `${(passed / total) * 100}%` : "0%" }}
        />
      </div>

      <div className="test-chip-grid">
        {tests.map((t, i) => (
          <div key={i} className={`judge-chip ${t.passed ? "pass" : "fail"}`}>
            <span className="judge-chip-num">{i + 1}</span>
            <span className="judge-chip-status">{STATUS_LABEL[t.status] || t.status || (t.passed ? "Passed" : "Failed")}</span>
            {t.time_ms != null && <span className="judge-chip-perf">{t.time_ms}ms{t.memory_kb != null ? ` · ${formatMemory(t.memory_kb)}` : ""}</span>}
          </div>
        ))}
      </div>

      {/* The hidden input/expected output stay hidden (that's the point of a
          hidden test), but a runtime/compile error is about the student's OWN
          code failing to run at all -- that's essential debugging information,
          not "the answer", so it's always shown in full when present. */}
      {tests.some((t) => t.error) && (
        <div className="error-detail-list">
          {tests.map((t, i) =>
            t.error ? (
              <div className="error-detail-block" key={i}>
                <div className="error-detail-head">
                  Test {i + 1} — {STATUS_LABEL[t.status] || t.status}
                </div>
                <pre>{t.error}</pre>
              </div>
            ) : null
          )}
        </div>
      )}

      {detailed && (
        <div className="test-list detailed">
          {tests.map((t, i) => (
            <div className={`test-row ${t.passed ? "pass" : "fail"}`} key={i}>
              <b>{t.passed ? "✓ PASS" : "✕ FAIL"}</b>
              <span>Test {i + 1}</span>
              <span className="test-detail">Input: {t.input ?? "—"}</span>
              <span className="test-detail">Expected: {t.expected ?? "—"}</span>
              <span className="test-detail">Actual: {t.stdout || t.stderr || "No output"}</span>
              <span className="test-detail">
                {t.time_ms != null ? `${t.time_ms}ms` : "—"}{t.memory_kb != null ? ` · ${formatMemory(t.memory_kb)}` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
