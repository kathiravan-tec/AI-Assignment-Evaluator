# Viva Quick Notes

**Project:** LLM-Assisted Intelligent Programming Assignment Evaluation System Using Rubric-Based Assessment and Automated Feedback.

**Core idea:** Automated test cases verify functional correctness; rubric-based LLM assistance evaluates qualitative aspects such as code quality, readability, efficiency and programming practices; the teacher reviews the final score.

**Rubric:** A predefined marking guide containing criteria and maximum marks.

**Research gap:** Integrating automated execution, rubric-wise AI evaluation, feedback and teacher approval in one workflow.

**Key workflow:** Student selects language → writes code → submits → executor runs tests → rubric evaluation → score + feedback → teacher review.

**Languages:** Python, C, C++, Java, JavaScript.

**Why no language in teacher assignment creation?** The teacher creates a language-independent problem. The student chooses the implementation language during submission.

**Dataset:** The system uses assignment specifications, student code, test cases, rubrics, execution results, evaluation and teacher-approved scores rather than requiring a traditional ML training dataset.

**Limitation:** Local code execution is an academic prototype. Production needs isolated containers, network restrictions and resource limits.

## v3 notes: what was fixed and why (good to know for Q&A)

**Q: Why did reloading the page or navigating between screens break the app?**
The previous build kept "which page am I on" only in React state, not in the
URL, and it force-cleared the stored login token on every app load. Both are
now fixed: routing uses real URLs via React Router, and the session is
restored from storage and validated against a new `GET /api/auth/me`
endpoint instead of being wiped.

**Q: Why 12-hour sessions instead of the original 15 minutes?**
15 minutes is `flask-jwt-extended`'s library default, not a deliberate
design choice, and the old frontend had no handling for an expired token —
so it looked like an unrelated bug during a demo. A same-day session length
suits a classroom workflow better; production deployments would typically
add refresh tokens instead of one long-lived token.
