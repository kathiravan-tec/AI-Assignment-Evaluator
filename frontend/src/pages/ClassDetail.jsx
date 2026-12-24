import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, classesApi } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useToast } from "../components/Toast.jsx";
import { EmptyState, PageLoader } from "../components/ui.jsx";
import CreateAssignment from "./CreateAssignment.jsx";

export default function ClassDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const isTeacher = user?.role === "teacher";

  const [cls, setCls] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [tab, setTab] = useState("stream");
  const [loadError, setLoadError] = useState("");
  const [extending, setExtending] = useState(null);
  const [newDue, setNewDue] = useState("");

  const loadClass = useCallback(() => {
    classesApi.detail(id).then(setCls).catch((e) => setLoadError(e.message));
  }, [id]);
  const loadAssignments = useCallback(() => {
    api(`/assignments?class_id=${id}`).then(setAssignments).catch((e) => toast.error(e.message));
  }, [id, toast]);

  useEffect(() => { setCls(null); setAssignments(null); setLoadError(""); loadClass(); loadAssignments(); }, [loadClass, loadAssignments]);

  if (loadError) {
    return (
      <section className="state-page">
        <h2>Couldn't open this class</h2>
        <p className="muted-text">{loadError}</p>
        <button className="btn btn-primary" onClick={() => navigate("/classes")}>← Back to classes</button>
      </section>
    );
  }
  if (!cls || !assignments) return <PageLoader label="Loading class…" />;

  return (
    <section>
      <button className="btn-back" onClick={() => navigate("/classes")}>← Classes</button>

      <div className="class-banner-head">
        <div>
          <span className="tag-index">CLASSROOM</span>
          <h1>{cls.name}</h1>
          <p>
            {cls.section ? `${cls.section} · ` : ""}
            {isTeacher ? `${cls.student_count} student${cls.student_count === 1 ? "" : "s"}` : `Teacher: ${cls.teacher_name}`}
          </p>
        </div>
        {isTeacher && (
          <div className="class-code-chip" title="Share this with your students so they can join">
            <span>Class code</span>
            <b>{cls.join_code}</b>
          </div>
        )}
      </div>

      {isTeacher && (
        <div className="class-tabs">
          <button className={tab === "stream" ? "active" : ""} onClick={() => setTab("stream")}>Assignments</button>
          <button className={tab === "people" ? "active" : ""} onClick={() => setTab("people")}>
            People · {cls.students?.length ?? cls.student_count}
          </button>
        </div>
      )}

      {(!isTeacher || tab === "stream") && (
        <>
          {isTeacher && <CreateAssignment classId={cls.id} onCreated={() => { loadAssignments(); loadClass(); }} />}

          {assignments.length === 0 ? (
            <EmptyState
              title="No assignments here yet"
              hint={isTeacher ? "Post one above — it will only be visible to students in this class." : "Check back once your teacher publishes a challenge for this class."}
            />
          ) : (
            <div className="assignment-grid">
              {assignments.map((a) => (
                <div className="assignment-card" key={a.id}>
                  <div className="assignment-card-top">
                    <span className="id-badge">#{a.id}</span>
                    <span className="muted-text">{a.test_case_count} hidden test cases</span>
                  </div>
                  <h2>{a.title}</h2>
                  <p className="clamp-3">{a.description}</p>
                  <div className="rubric-tag-row">
                    {(a.rubrics || []).map((r) => (
                      <span key={r.id} className="rubric-tag">{r.name} · {r.max_marks}</span>
                    ))}
                  </div>
                  <div className="due-row">Due: <b>{a.due_date ? new Date(a.due_date).toLocaleString() : "No deadline"}</b></div>

                  {isTeacher ? (
                    <>
                      <div className="submission-count-row">
                        <span className="status-pill good">{a.submitted_count} submitted</span>
                        <span className="status-pill bad">{a.not_submitted_count} not submitted</span>
                        <span className="muted-text">of {a.total_students} student{a.total_students === 1 ? "" : "s"}</span>
                      </div>
                      <button className="btn btn-primary btn-block" onClick={() => navigate(`/assignments/${a.id}/roster`)}>
                        View submissions →
                      </button>
                      <div className="extend-box">
                        <button className="btn btn-secondary btn-block" onClick={() => { setExtending(extending === a.id ? null : a.id); setNewDue(""); }}>
                          {extending === a.id ? "Cancel" : "Extend due date / reopen attempts"}
                        </button>
                        {extending === a.id && (
                          <div className="extend-form">
                            <input type="datetime-local" value={newDue} onChange={(e) => setNewDue(e.target.value)} />
                            <button
                              className="btn btn-primary"
                              disabled={!newDue}
                              onClick={async () => {
                                try {
                                  await api(`/assignments/${a.id}/extend`, { method: "PUT", body: JSON.stringify({ due_date: new Date(newDue).toISOString() }) });
                                  toast.success("Due date extended and attempts reopened.");
                                  setExtending(null);
                                  loadAssignments();
                                } catch (e) { toast.error(e.message); }
                              }}
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <button className="btn btn-primary btn-block" disabled={!a.can_attempt} onClick={() => navigate(`/assignments/${a.id}`)}>
                      {a.locked ? "✓ Finished — waiting for extension" : !a.can_attempt ? "Deadline passed" : a.has_submission ? "Continue →" : "Open challenge →"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {isTeacher && tab === "people" && (
        <div className="table-card">
          <table>
            <thead><tr><th>Name</th><th>Email</th></tr></thead>
            <tbody>
              {(cls.students || []).map((s) => (
                <tr key={s.id}><td>{s.name}</td><td>{s.email}</td></tr>
              ))}
              {(cls.students || []).length === 0 && (
                <tr><td colSpan={2} className="muted-text">No students have joined with this code yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
