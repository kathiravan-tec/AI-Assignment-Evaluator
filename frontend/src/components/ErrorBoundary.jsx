import React from "react";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error("Render error:", error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="error-page">
          <div className="error-card">
            <span className="tag-index">ERR</span>
            <h1>Something went wrong</h1>
            <p>
              This screen couldn't be rendered. Your session is still signed in — you can
              try again or head back to the dashboard.
            </p>
            <div className="error-actions">
              <button className="btn btn-ghost" onClick={() => this.setState({ error: null })}>
                Try again
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  this.setState({ error: null });
                  window.location.assign("/dashboard");
                }}
              >
                Go to dashboard
              </button>
            </div>
            <pre>{String(this.state.error?.message || this.state.error)}</pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
