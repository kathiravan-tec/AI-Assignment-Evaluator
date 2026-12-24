import React from "react";
import { ScoreBar, TestSummary, PerfStats } from "../components/ui.jsx";

export default function EvaluationPanel({ result, onExit }) {
  const ev = result.evaluation || {};
  const items = ev.rubric_items || [];
  const tests = result.test_results || [];

  return (
    <div className="evaluation-panel">
      <div className="evaluation-head">
        <div>
          <span className="tag-index">SUBMISSION FEEDBACK</span>
          <h2>Evaluation complete</h2>
          <p className="source-note">
            <span className={`source-badge ${ev.source === "llm" ? "llm" : "offline"}`}>
              {ev.source === "llm" ? "AI-powered evaluation" : "AI evaluation unavailable"}
            </span>
          </p>
        </div>
        <div className="score-hero-wrap">
          <div className="score-hero">
            <b>{result.score}</b>
            <small>/ {ev.max_score || 10}</small>
          </div>
          <PerfStats runtimeMs={ev.runtime_ms} memoryKb={ev.memory_kb} />
        </div>
      </div>

      {tests.length > 0 && (
        <>
          <div className="result-test-head">
            <h3 className="section-label">Test cases</h3>
            {onExit && <button className="result-exit" onClick={onExit}>← Back to assignments (you can return later)</button>}
          </div>
          <TestSummary tests={tests} />
        </>
      )}

      {ev.feedback && (
        <>
          <h3 className="section-label">Feedback</h3>
          <p className="feedback-text">{ev.feedback}</p>
        </>
      )}

      <h3 className="section-label">Rubric-wise marks</h3>
      <div className="score-bar-grid">
        {items.map((x) => (
          <ScoreBar key={x.rubric} name={x.rubric} marks={x.marks} maxMarks={x.max_marks} reason={x.reason} />
        ))}
      </div>
    </div>
  );
}
