import React, { useEffect, useMemo, useState } from "react";
import { api, classesApi } from "../api.js";
import { useToast } from "../components/Toast.jsx";
import { DEFAULT_RUBRICS, RUBRIC_TOTAL_TARGET } from "../constants.js";

// `classId`: when given (posting from inside a specific class), the class
// picker is skipped and every assignment created here goes straight to that
// class. When omitted, the teacher picks from their own classes below —
// this is what lets a teacher create multiple classes and post an
// assignment to whichever one they choose from one shared form.
export default function CreateAssignment({ classId, onCreated }) {
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [tests, setTests] = useState(
    "madam|YES\nhello|NO\nlevel|YES\npython|NO\nracecar|YES"
  );
  const [rubrics, setRubrics] = useState(DEFAULT_RUBRICS);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const [myClasses, setMyClasses] = useState(null);
  const [selectedClass, setSelectedClass] = useState(classId || "");

  useEffect(() => {
    if (classId) return; // caller already knows which class this is for
    classesApi.list().then((list) => {
      setMyClasses(list);
      if (list.length === 1) setSelectedClass(list[0].id);
    }).catch(() => setMyClasses([]));
  }, [classId]);

  const total = useMemo(
    () => Math.round(rubrics.reduce((s, r) => s + (Number(r.marks) || 0), 0) * 100) / 100,
    [rubrics]
  );
  const totalOk = Math.abs(total - RUBRIC_TOTAL_TARGET) < 0.001;

  function update(i, key, value) {
    setRubrics((rs) => rs.map((r, j) => (j === i ? { ...r, [key]: key === "marks" ? Number(value) : value } : r)));
  }

  async function submit(e) {
    e.preventDefault();
    if (!selectedClass) {
      toast.error("Choose which class this assignment is for.");
      return;
    }
    if (!totalOk) {
      toast.error(`Rubric total must be exactly ${RUBRIC_TOTAL_TARGET} marks (currently ${total}).`);
      return;
    }
    const cases = tests
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => {
        const i = x.indexOf("|");
        return { input: i < 0 ? x : x.slice(0, i).trim(), expected: i < 0 ? "" : x.slice(i + 1).trim() };
      })
      .filter((x) => x.expected !== "");

    if (!cases.length) {
      toast.error("Add at least one hidden test case (format: input|expected).");
      return;
    }

    setBusy(true);
    try {
      await api("/assignments", {
        method: "POST",
        body: JSON.stringify({ title, description: desc, class_id: selectedClass, due_date: new Date(dueDate).toISOString(), test_cases: cases, rubrics }),
      });
      toast.success("Assignment published successfully.");
      setTitle("");
      setDesc("");
      onCreated?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel create-panel">
      <div className="panel-head">
        <div>
          <span className="tag-index">TEACHER AUTHORING</span>
          <h2>New programming assignment</h2>
        </div>
        <div className={`total-chip ${totalOk ? "ok" : "warn"}`}>{total} / {RUBRIC_TOTAL_TARGET} marks</div>
      </div>

      {!classId && myClasses && myClasses.length === 0 && (
        <div className="info-banner warn-banner">
          You don't have any classes yet — create a class first, then come back here to post an assignment to it.
        </div>
      )}

      <form onSubmit={submit} className="stack-form">
        <input placeholder="Assignment title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <div className="form-grid-2">
          {!classId && (
            <div>
              <label>Class</label>
              <select value={selectedClass} onChange={(e) => setSelectedClass(e.target.value ? Number(e.target.value) : "")} required>
                <option value="">Select a class…</option>
                {(myClasses || []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.section ? ` — ${c.section}` : ""}</option>
                ))}
              </select>
            </div>
          )}
          <div><label>Due date & time</label><input type="datetime-local" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required /></div>
        </div>
        <textarea
          placeholder="Problem statement — explain the task, input, output and constraints"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          required
        />

        <label>
          Hidden test cases <small>one per line: input | expected output</small>
        </label>
        <textarea className="mono-area" value={tests} onChange={(e) => setTests(e.target.value)} required />

        <div className="info-banner">
          The teacher does not choose a language. Students pick their implementation language in
          the coding workspace.
        </div>

        <div className="rubric-editor">
          <div className="rubric-editor-head">
            <div>
              <b>Evaluation rubric</b>
              <small>Predefined criteria are provided as defaults; adjust weights for this assignment.</small>
            </div>
            <span className={totalOk ? "ok-text" : "warn-text"}>Total: {total}</span>
          </div>
          {rubrics.map((r, i) => (
            <div className="rubric-edit-row" key={i}>
              <div>
                <input value={r.name} onChange={(e) => update(i, "name", e.target.value)} placeholder="Criterion name" />
                <input
                  value={r.description}
                  onChange={(e) => update(i, "description", e.target.value)}
                  placeholder="Description"
                />
              </div>
              <input
                className="mark-input"
                type="number"
                min="0"
                step="0.5"
                value={r.marks}
                onChange={(e) => update(i, "marks", e.target.value)}
              />
            </div>
          ))}
        </div>

        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Publishing…" : "Publish assignment"}
        </button>
      </form>
    </div>
  );
}
