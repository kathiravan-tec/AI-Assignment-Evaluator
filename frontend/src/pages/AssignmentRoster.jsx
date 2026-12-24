import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useToast } from "../components/Toast.jsx";
import { PageLoader } from "../components/ui.jsx";

export default function AssignmentRoster() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("all"); // all | submitted | missing

  useEffect(() => {
    setData(null);
    setLoadError("");
    api(`/assignments/${id}/roster`).then(setData).catch((e) => setLoadError(e.message));
  }, [id]);

  if (loadError) {
    return (
      <section className="state-page">
        <h2>Couldn't load submissions</h2>
        <p className="muted-text">{loadError}</p>
        <button className="btn btn-primary" onClick={() => navigate(-1)}>← Back</button>
      </section>
    );
  }
  if (!data) return <PageLoader label="Loading submissions…" />;

  const rows = data.students.filter((s) =>
    filter === "all" ? true : filter === "submitted" ? s.submitted : !s.submitted
  );

  return (
    <section>
      <button className="btn-back" onClick={() => navigate(-1)}>← Back</button>
      <div className="page-title">
        <span className="tag-index">TEACHER REVIEW</span>
        <h1>{data.assignment.title}</h1>
        <p>{data.assignment.class_name ? `Class: ${data.assignment.class_name}` : "No class assigned"}</p>
      </div>

      <div className="roster-summary">
        <div className="roster-stat">
          <b>{data.total_students}</b>
          <span>Students</span>
        </div>
        <div className="roster-stat good">
          <b>{data.submitted_count}</b>
          <span>Submitted</span>
        </div>
        <div className="roster-stat bad">
          <b>{data.not_submitted_count}</b>
          <span>Not submitted</span>
        </div>
      </div>

      <div className="roster-filters">
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All ({data.students.length})</button>
        <button className={filter === "submitted" ? "active" : ""} onClick={() => setFilter("submitted")}>Submitted ({data.submitted_count})</button>
        <button className={filter === "missing" ? "active" : ""} onClick={() => setFilter("missing")}>Not submitted ({data.not_submitted_count})</button>
      </div>

      <div className="table-card">
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Email</th>
              <th>Status</th>
              <th>Score</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.student_id}>
                <td>{s.name}</td>
                <td>{s.email}</td>
                <td>
                  {s.submitted ? (
                    s.flag_reason ? (
                      <span className="status-pill warn" title={s.flag_reason}>⚠ Auto-submitted (malpractice)</span>
                    ) : (
                      <span className="status-pill good">{s.finished ? "Finished" : "Submitted (in progress)"}</span>
                    )
                  ) : (
                    <span className="status-pill bad">Not submitted</span>
                  )}
                </td>
                <td>{s.score != null ? `${s.score}/10` : "—"}</td>
                <td>
                  {s.submission_id && (
                    <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/submissions/${s.submission_id}`)}>
                      Review
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="muted-text">No students match this filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
