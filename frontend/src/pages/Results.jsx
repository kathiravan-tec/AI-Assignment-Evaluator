import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useToast } from "../components/Toast.jsx";
import { EmptyState, PageLoader } from "../components/ui.jsx";
import { LANG_META } from "../constants.js";

export default function Results() {
  const [list, setList] = useState(null);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    api("/submissions/mine")
      .then(setList)
      .catch((e) => toast.error(e.message));
  }, [toast]);

  if (list === null) return <PageLoader label="Loading your submissions…" />;

  return (
    <section>
      <div className="page-title">
        <span className="tag-index">MY RESULTS</span>
        <h1>Submission history</h1>
        <p>Every submitted solution and its current score.</p>
      </div>

      {list.length === 0 ? (
        <EmptyState title="No submissions yet" hint="Solve an assignment to see your results here." />
      ) : (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>Assignment</th>
                <th>Language</th>
                <th>Score</th>
                <th>Status</th>
                <th>Submitted</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id}>
                  <td>{x.assignment}</td>
                  <td>{LANG_META[x.language]?.name || x.language}</td>
                  <td>
                    <b>{x.score}/10</b>
                  </td>
                  <td>
                    {x.flag_reason ? (
                      <span className="status-pill warn" title={x.flag_reason}>⚠ Auto-submitted</span>
                    ) : (
                      <span className="status-pill">{x.status}</span>
                    )}
                  </td>
                  <td>{new Date(x.created_at).toLocaleString()}</td>
                  <td>
                    <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/submissions/${x.id}`)}>
                      View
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
