import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext.jsx";

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isStudent = user?.role === "student";

  return (
    <section className="dashboard">
      <div className="welcome-card">
        <div className="welcome-text">
          <span className="tag-index">WORKSPACE</span>
          <h1>Welcome back, {user?.name}</h1>
          <p>
            {isStudent
              ? "Solve programming challenges, run your code as many times as you need, and submit when you're ready."
              : "Create language-independent assignments, customize evaluation rubrics, and review student submissions."}
          </p>
          <button className="btn btn-primary" onClick={() => navigate("/classes")}>
            {isStudent ? "Go to your classes" : "Go to your classes"}
          </button>
        </div>
        <div className="welcome-glyph">
          {"</>"}
          <small>TEST · EVALUATE · IMPROVE</small>
        </div>
      </div>

      <div className="feature-grid">
        <div className="feature-card">
          <span className="feature-icon">⌘</span>
          <h2>Multi-language workspace</h2>
          <p>Students choose Python, C, C++, Java or JavaScript for each assignment.</p>
        </div>
        <div className="feature-card">
          <span className="feature-icon">▶</span>
          <h2>Unlimited practice runs</h2>
          <p>Run against custom input as many times as needed before submitting.</p>
        </div>
        <div className="feature-card">
          <span className="feature-icon">✓</span>
          <h2>Rubric-based evaluation</h2>
          <p>Automated correctness combines with quality, readability, efficiency and practice feedback.</p>
        </div>
      </div>
    </section>
  );
}
