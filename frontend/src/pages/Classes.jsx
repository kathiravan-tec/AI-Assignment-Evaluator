import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { classesApi } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useToast } from "../components/Toast.jsx";
import { EmptyState, PageLoader } from "../components/ui.jsx";

// A handful of gradient "banners" so class cards don't all look identical —
// purely cosmetic, picked deterministically from the class id.
const BANNERS = [
  "linear-gradient(135deg,#3D3487,#6C5CE7)",
  "linear-gradient(135deg,#1F9D74,#3FBF8F)",
  "linear-gradient(135deg,#D97706,#E2A63B)",
  "linear-gradient(135deg,#0E7490,#22B8CF)",
  "linear-gradient(135deg,#B91C63,#E2569B)",
];
function bannerFor(id) {
  return BANNERS[id % BANNERS.length];
}

function CreateClassModal({ onClose, onCreated }) {
  const [name, setName] = useState("");
  const [section, setSection] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const c = await classesApi.create({ name: name.trim(), section: section.trim() });
      toast.success(`Class created — join code ${c.join_code}`);
      onCreated(c);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal-card" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Create a class</h2>
        <form className="stack-form" onSubmit={submit}>
          <div>
            <label>Class name</label>
            <input autoFocus placeholder="e.g. Data Structures — Sem 3" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label>Section / batch (optional)</label>
            <input placeholder="e.g. Section A" value={section} onChange={(e) => setSection(e.target.value)} />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
              {busy ? "Creating…" : "Create class"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function JoinClassModal({ onClose, onJoined }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function submit(e) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    try {
      const c = await classesApi.join(code.trim());
      toast.success(`Joined ${c.name}`);
      onJoined(c);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal-card" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Join a class</h2>
        <p className="muted-text">Ask your teacher for the class code, then enter it below.</p>
        <form className="stack-form" onSubmit={submit}>
          <input
            autoFocus
            className="mono-area join-code-input"
            placeholder="e.g. 7F3KQD"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={12}
            required
          />
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !code.trim()}>
              {busy ? "Joining…" : "Join"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Classes() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const isTeacher = user?.role === "teacher";
  const [list, setList] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);

  const load = useCallback(() => {
    classesApi.list().then(setList).catch((e) => toast.error(e.message));
  }, [toast]);

  useEffect(load, [load]);

  if (list === null) return <PageLoader label="Loading classes…" />;

  return (
    <section>
      <div className="page-title classes-title-row">
        <div>
          <span className="tag-index">CLASSROOM</span>
          <h1>{isTeacher ? "Your classes" : "Your classes"}</h1>
          <p>
            {isTeacher
              ? "Create a class, share its code with your students, then post assignments to it."
              : "Join a class with the code your teacher gave you to see its assignments."}
          </p>
        </div>
        <div className="classes-title-actions">
          {isTeacher ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>+ Create class</button>
          ) : (
            <button className="btn btn-primary" onClick={() => setShowJoin(true)}>+ Join class</button>
          )}
        </div>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title={isTeacher ? "No classes yet" : "You haven't joined a class yet"}
          hint={isTeacher ? "Create your first class to start posting assignments." : "Ask your teacher for a class code and join it above."}
        />
      ) : (
        <div className="class-grid">
          {list.map((c) => (
            <div className="class-card" key={c.id} onClick={() => navigate(`/classes/${c.id}`)}>
              <div className="class-card-banner" style={{ background: bannerFor(c.id) }}>
                <h2>{c.name}</h2>
                {c.section && <span>{c.section}</span>}
              </div>
              <div className="class-card-body">
                <div className="class-card-meta">
                  {isTeacher ? (
                    <span>{c.student_count} student{c.student_count === 1 ? "" : "s"}</span>
                  ) : (
                    <span>Teacher: {c.teacher_name}</span>
                  )}
                  <span>{c.assignment_count} assignment{c.assignment_count === 1 ? "" : "s"}</span>
                </div>
                {isTeacher && (
                  <div className="class-card-code" title="Share this code with your students">
                    Code <b>{c.join_code}</b>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {showCreate && (
        <CreateClassModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); load(); }}
        />
      )}
      {showJoin && (
        <JoinClassModal
          onClose={() => setShowJoin(false)}
          onJoined={() => { setShowJoin(false); load(); }}
        />
      )}
    </section>
  );
}
