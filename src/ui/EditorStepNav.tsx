/**
 * The step bar at the foot of each Full Editor step: the forward action is the one highlighted, centred
 * button (the brand vermilion), with where it leads underneath; going back is a quiet text button.
 */
interface StepAction {
  label: string;
  onClick: () => void;
}

interface EditorStepNavProps {
  /** 1-based position of this step among the four. */
  step: number;
  back?: StepAction;
  next: StepAction;
  /** One short line under the forward button: what the next step holds. */
  hint?: string;
}

export function EditorStepNav({ step, back, next, hint }: EditorStepNavProps) {
  return (
    <nav className="editor-step-nav" aria-label="Full editor steps">
      <div className="editor-step-nav__back">
        {back ? (
          <button type="button" className="btn btn--link editor-step-nav__back-btn" onClick={back.onClick}>
            <span aria-hidden="true">←</span> {back.label}
          </button>
        ) : null}
      </div>
      <div className="editor-step-nav__next">
        <button type="button" className="btn btn--primary editor-step-nav__next-btn" onClick={next.onClick}>
          {next.label} <span aria-hidden="true">→</span>
        </button>
        <p className="editor-step-nav__hint">
          <span className="editor-step-nav__count">Step {step} of 4</span>
          {hint ? <> · {hint}</> : null}
        </p>
      </div>
      <div className="editor-step-nav__spacer" aria-hidden="true" />
    </nav>
  );
}
