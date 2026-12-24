import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useToast } from "../components/Toast.jsx";
import { EmptyState, PageLoader } from "../components/ui.jsx";
import CreateAssignment from "./CreateAssignment.jsx";

export default function Assignments() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [list, setList] = useState(null);
  const isTeacher = user?.role === "teacher";
  const [extending, setExtending] = useState(null);
  const [newDue, setNewDue] = useState("");

  const load = useCallback(() => {
    api("/assignments")
      .then(setList)
      .catch((e) => toast.error(e.message));
  }, [toast]);

  useEffect(load, [load]);

  if (list === null) return <PageLoader label="Loading assignments…" />;

  return (
    <section>
      <div className="page-title">
        <span className="tag-index">ASSIGNMENTS</span>
        <h1>{isTeacher ? "Create & manage assignments" : "Choose a challenge"}</h1>
        <p>
          {isTeacher
            ? "Publish problems without restricting students to one language."
            : "Pick an assignment and open the coding workspace."}
        </p>
      </div>

      {isTeacher && <CreateAssignment onCreated={load} />}

      {list.length === 0 ? (
        <EmptyState title="No assignments yet" hint={isTeacher ? "Publish one above to get started." : "Check back once your teacher publishes a challenge."} />
      ) : (
        <div className="assignment-grid">
          {list.map((a) => (
            <div className="assignment-card" key={a.id}>
              <div className="assignment-card-top">
                <span className="id-badge">#{a.id}</span>
                <span className="muted-text">{a.test_case_count} hidden test cases</span>
              </div>
              {a.class_name && <span className="class-name-tag">{a.class_name}</span>}
              <h2>{a.title}</h2>
              <p className="clamp-3">{a.description}</p>
              <div className="rubric-tag-row">
                {(a.rubrics || []).map((r) => (
                  <span key={r.id} className="rubric-tag">
                    {r.name} · {r.max_marks}
                  </span>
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
                    <button className="btn btn-secondary btn-block" onClick={() => { setExtending(extending===a.id?null:a.id); setNewDue(""); }}>
                      {extending===a.id ? "Cancel" : "Extend due date / reopen attempts"}
                    </button>
                    {extending===a.id && <div className="extend-form"><input type="datetime-local" value={newDue} onChange={e=>setNewDue(e.target.value)} /><button className="btn btn-primary" disabled={!newDue} onClick={async()=>{try{await api(`/assignments/${a.id}/extend`,{method:"PUT",body:JSON.stringify({due_date:new Date(newDue).toISOString()})});toast.success("Due date extended and attempts reopened.");setExtending(null);load();}catch(e){toast.error(e.message)}}}>Save</button></div>}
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
    </section>
  );
}
