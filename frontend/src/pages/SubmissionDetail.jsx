import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useToast } from "../components/Toast.jsx";
import { PageLoader, ScoreBar, TestSummary, PerfStats } from "../components/ui.jsx";
import { LANG_META } from "../constants.js";

export default function SubmissionDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [score, setScore] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  const isTeacher = user?.role === "teacher";

  useEffect(() => {
    setData(null);
    setLoadError("");
    api(`/submissions/${id}`)
      .then((x) => {
        setData(x);
        setScore(x.final_score);
        setComment(x.teacher_comment || "");
      })
      .catch((e) => setLoadError(e.message));
  }, [id]);

  async function save() {
    setSaving(true);
    try {
      await api(`/submissions/${id}/review`, { method: "PUT", body: JSON.stringify({ score, comment }) });
      setData((d) => ({ ...d, final_score: Number(score), teacher_comment: comment, status: "teacher_approved" }));
      toast.success("Final score approved.");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  }

  function back() {
    navigate(isTeacher ? "/submissions" : "/results");
  }

  if (loadError) {
    return (
      <section className="state-page">
        <h2>Couldn't load this submission</h2>
        <p className="muted-text">{loadError}</p>
        <button className="btn btn-primary" onClick={back}>
          ← Back
        </button>
      </section>
    );
  }
  if (!data) return <PageLoader label="Loading submission…" />;

  const ev = data.evaluation || {};
  const tests = ev.test_results || [];

  return (
    <section>
      <button className="btn-back" onClick={back}>
        ← Back
      </button>
      <div className="detail-head">
        <div>
          <span className="tag-index">SUBMISSION DETAILS</span>
          <h1>{data.assignment}</h1>
          <p className="muted-text">
            {data.student} · {LANG_META[data.language]?.name || data.language}
          </p>
        </div>
        <div className="detail-score-chip">
          <small>Current score</small>
          <b>{data.final_score}/10</b>
        </div>
      </div>

      {data.flag_reason && (
        <div className="malpractice-banner">
          <b>⚠ Auto-submitted — possible malpractice:</b> {data.flag_reason}
        </div>
      )}

      <div className="detail-grid">
        <div className="panel">
          <h2>Student code</h2>
          <pre className="code-preview">{data.code}</pre>
        </div>
        <div className="panel">
          <h2>AI evaluation</h2>
          <PerfStats runtimeMs={ev.runtime_ms} memoryKb={ev.memory_kb} />
          <p className="feedback-text">{data.feedback}</p>
          <div className="score-bar-grid">
            {(ev.rubric_items || []).map((x) => (
              <ScoreBar key={x.rubric} name={x.rubric} marks={x.marks} maxMarks={x.max_marks} reason={x.reason} />
            ))}
          </div>
        </div>
      </div>

      {tests.length > 0 && (
        <div className="panel">
          <h2>{isTeacher ? "Hidden test case results (full detail)" : "Hidden test case results"}</h2>
          {!isTeacher && (
            <p className="muted-text" style={{ marginBottom: 14 }}>
              Test inputs and expected outputs stay hidden — this mirrors a real online judge.
            </p>
          )}
          <TestSummary tests={tests} detailed={isTeacher} />
        </div>
      )}

      {isTeacher ? (
        <div className="panel review-panel">
          <h2>Teacher decision</h2>
          <label>Final score (out of 10)</label>
          <input type="number" min="0" max="10" step="0.5" value={score} onChange={(e) => setScore(e.target.value)} />
          <label>Teacher comment</label>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Optional feedback for the student"
          />
          <button className="btn btn-primary" disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Approve final score"}
          </button>
        </div>
      ) : (
        data.teacher_comment && (
          <div className="panel review-panel">
            <h2>Teacher feedback</h2>
            <p>{data.teacher_comment}</p>
          </div>
        )
      )}
    </section>
  );
}
