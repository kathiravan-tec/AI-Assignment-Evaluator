import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useToast } from "../components/Toast.jsx";
import { EmptyState, PageLoader } from "../components/ui.jsx";
import { LANG_META } from "../constants.js";

export default function TeacherSubmissions() {
  const [list, setList] = useState(null);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    api("/submissions")
      .then(setList)
      .catch((e) => toast.error(e.message));
  }, [toast]);

  if (list === null) return <PageLoader label="Loading submissions…" />;

  return (
    <section>
      <div className="page-title">
        <span className="tag-index">TEACHER REVIEW</span>
        <h1>Student submissions</h1>
        <p>Inspect automated results, rubric feedback and approve the final score.</p>
      </div>

      {list.length === 0 ? (
        <EmptyState title="No student submissions yet" />
      ) : (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Class</th>
                <th>Assignment</th>
                <th>Language</th>
                <th>AI / rubric</th>
                <th>Final</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id}>
                  <td>{x.student}</td>
                  <td>{x.class_name || "—"}</td>
                  <td>{x.assignment}</td>
                  <td>{LANG_META[x.language]?.name || x.language}</td>
                  <td>{x.ai_score}/10</td>
                  <td>{x.score}/10</td>
                  <td>
                    {x.flag_reason ? (
                      <span className="status-pill warn" title={x.flag_reason}>⚠ Auto-submitted (malpractice)</span>
                    ) : (
                      <span className="status-pill">{x.status}</span>
                    )}
                  </td>
                  <td>
                    <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/submissions/${x.id}`)}>
                      Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
