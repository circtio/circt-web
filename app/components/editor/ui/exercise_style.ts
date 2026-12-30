export const exerciseStyle = `
#editorTab[data-mode="workspace"] { grid-template-rows: auto minmax(420px, 1fr) minmax(300px, .8fr); }
#editorTab[data-mode="exercise"] { grid-template-rows: auto auto; }
#editorTab > [hidden] { display: none; }
.editor-modes {
  display: flex;
  width: fit-content;
  max-width: 100%;
  padding: 3px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--bg-1);
}
.editor-modes button {
  background: transparent;
  border-color: transparent;
  color: var(--muted);
  padding-inline: 12px;
}
.editor-modes button[aria-pressed="true"] {
  background: var(--accent-bg);
  color: var(--accent);
}
#editorExercise {
  display: grid;
  grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr);
  align-items: start;
  gap: var(--space);
  min-width: 0;
  container: half-adder / inline-size;
}
#editorExercise .exercise-source, #editorExercise #editorVerification { grid-column: auto; }
.exercise-source :is(header,.exercise-actions) { display: flex; align-items: center; gap: 8px; }
.exercise-source header { justify-content: space-between; }
.exercise-source header span, .exercise-shortcut { color: var(--muted); font-size: 12px; }
#exerciseFile { color: var(--text); font: 560 14px/1.5 var(--mono); }
#exerciseTask, .exercise-scope { color: var(--muted); font-size: 13px; line-height: 1.55; }
#exerciseTask { margin: 9px 0 13px; }
#exerciseTask code { color: var(--text); white-space: nowrap; }
.exercise-scope { grid-column: 1 / -1; margin: 0; }
.exercise-buffer {
  display: grid;
  grid-template-columns: auto minmax(0,1fr);
  background: var(--bg-0);
  border: 1px solid var(--border);
  border-radius: 7px;
  overflow: hidden;
}
.exercise-buffer:focus-within { border-color: var(--focus); }
#exerciseSource, #exerciseLines {
  margin: 0;
  padding: 12px;
  background: transparent;
  border: 0;
  border-radius: 0;
  font: 450 13px/1.55 var(--mono);
  white-space: pre;
  tab-size: 2;
}
#exerciseLines {
  height: 0;
  min-height: 100%;
  text-align: right;
  overflow: hidden;
  color: var(--muted);
  border-right: 1px solid var(--line);
  user-select: none;
}
#exerciseSource { min-height: 180px; resize: vertical; outline-offset: -2px; }
.exercise-actions { margin-top: 12px; flex-wrap: wrap; }
.exercise-actions button { min-height: 36px; padding-inline: 13px; }
.exercise-shortcut { margin-left: auto; }
#exerciseRun {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-weight: 580;
  color: white;
  background: var(--primary);
  border-color: transparent;
}
#exerciseRun:hover:not(:disabled) { background: var(--primary-hover); }
#exerciseRun .ui-icon { width: 13px; height: 13px; }
#editorVerification[data-state="error"] [data-message] { font-family: var(--mono); color: var(--danger); }
/* When source and results share a row, keep the waveform below the vectors. */
@container half-adder (min-width: 851px) {
  #editorVerification .verification-grid { grid-template-columns: minmax(0,1fr); }
  #exerciseSource { height: 326px; }
}
@container (max-width: 850px) {
  #editorExercise .exercise-source, #editorExercise #editorVerification { grid-column: 1 / -1; }
  #editorVerification { scroll-margin-block: 10px; }
}
@container (max-width: 525px) {
  .exercise-shortcut, #exerciseLines { display: none; }
  .exercise-buffer { grid-template-columns: minmax(0,1fr); }
  #exerciseSource { padding: 9px; font-size: 13px; line-height: 1.45; }
  .exercise-actions button { flex: 1; min-height: 40px; }
}
@container (max-width: 322px) {
  #exerciseSource { font-size: 12px; padding: 7px; }
}
@media (max-width: 760px), (min-width: 901px) and (max-width: 1030px) {
  #editorTab[data-mode="workspace"] { grid-template-rows: auto max-content max-content; }
}
@media (max-width: 600px) {
  .editor-modes { width: 100%; }
  .editor-modes button { flex: 1 auto; min-height: 36px; padding-inline: 6px; font-size: 12px; }
}
`;
