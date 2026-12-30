import { createMirbCommandRunner } from '../../terminal/services/mirb_runner_service';
import { HALF_ADDER_SOURCE, halfAdderProgram, readHalfAdderRows, requestsHalfAdder } from '../lib/half_adder';
import { createVerificationPanel } from '../ui/verification_panel';
import { exerciseStyle } from '../ui/exercise_style';

export function bindHalfAdderExercise(tab: HTMLElement, search: string) {
  const exercise = tab.querySelector?.<HTMLElement>('#editorExercise');
  if (!exercise) return () => {};
  const doc = tab.ownerDocument;
  if (!doc.querySelector('style[data-exercise-panel]')) {
    const style = doc.createElement('style');
    style.dataset.exercisePanel = '';
    style.textContent = exerciseStyle;
    doc.head.append(style);
  }
  const workspace = tab.querySelector<HTMLElement>('#editorWorkspace')!;
  const trace = tab.querySelector<HTMLElement>('#editorRunnerTrace')!;
  const workspaceButton = tab.querySelector<HTMLButtonElement>('#editorWorkspaceBtn')!;
  const exerciseButton = tab.querySelector<HTMLButtonElement>('#editorExerciseBtn')!;
  const source = exercise.querySelector<HTMLTextAreaElement>('#exerciseSource')!;
  const lines = exercise.querySelector<HTMLElement>('#exerciseLines')!;
  const run = exercise.querySelector<HTMLButtonElement>('#exerciseRun')!;
  const reset = exercise.querySelector<HTMLButtonElement>('#exerciseReset')!;
  const host = exercise.querySelector<HTMLElement>('#editorVerification')!;
  const verification = createVerificationPanel(host);
  const runMirb = createMirbCommandRunner({ documentRef: doc, isolated: true });
  const events = new AbortController();
  const options = { signal: events.signal };
  let revision = 0;

  function numberLines() {
    lines.textContent = source.value.split('\n').map((_, i) => i + 1).join('\n');
    lines.scrollTop = source.scrollTop;
  }

  function revealResults() {
    // On narrow screens results sit below the source. Leave the editor in
    // view on first load and never interrupt an edit made while tests ran.
    if (host.getBoundingClientRect().top > run.getBoundingClientRect().bottom) {
      host.scrollIntoView({ block: 'nearest' });
    }
  }

  async function runTests(reveal = true) {
    if (run.disabled) return;
    const code = source.value;
    if (!code.trim()) {
      verification.fail('The Ruby source is empty. Define HalfAdder or reset the source.');
      revealResults();
      return;
    }
    const current = ++revision;
    run.disabled = reset.disabled = true;
    verification.pending();
    try {
      const result = await runMirb(halfAdderProgram(code));
      if (revision === current) verification.show(readHalfAdderRows(result));
    } catch (error) {
      if (revision !== current) return;
      const message = error instanceof Error ? error.message : String(error);
      verification.fail(message.includes('SharedArrayBuffer')
        ? 'Ruby needs cross-origin isolation. Open this simulator directly over HTTPS or localhost.'
        : message);
    } finally {
      run.disabled = reset.disabled = false;
      if (reveal && revision === current) revealResults();
    }
  }

  function resetSource() {
    source.value = HALF_ADDER_SOURCE;
    source.scrollTo(0, 0);
    numberLines();
  }

  const program = tab.querySelector<HTMLElement>('#editorProgram');
  const programButton = tab.querySelector<HTMLButtonElement>('#editorProgramBtn');
  const switchMode = (mode: string) => {
    tab.dataset.mode = mode;
    exercise.hidden = mode !== 'exercise';
    workspace.hidden = trace.hidden = mode !== 'workspace';
    if (program) program.hidden = mode !== 'program';
    programButton?.setAttribute('aria-pressed', String(mode === 'program'));
    exerciseButton.setAttribute('aria-pressed', String(mode === 'exercise'));
    workspaceButton.setAttribute('aria-pressed', String(mode === 'workspace'));
    tab.dispatchEvent(new Event('editor-mode'));
    tab.scrollTo(0, 0);
  };

  source.addEventListener('input', () => {
    revision++;
    numberLines();
    if (host.dataset.state !== 'empty') verification.clear();
  }, options);
  source.addEventListener('scroll', () => { lines.scrollTop = source.scrollTop; }, options);
  source.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey) || event.isComposing) return;
    event.preventDefault();
    void runTests();
  }, options);
  programButton?.addEventListener('click', () => switchMode('program'), options);
  workspaceButton.addEventListener('click', () => switchMode('workspace'), options);
  exerciseButton.addEventListener('click', () => switchMode('exercise'), options);
  run.addEventListener('click', () => { void runTests(); }, options);
  reset.addEventListener('click', () => {
    resetSource();
    void runTests();
  }, options);

  resetSource();
  switchMode(requestsHalfAdder(search) ? 'exercise' : program ? 'program' : 'workspace');
  // Only auto-run the packaged example, once, when the editor first opens.
  // Edits always need an explicit Run tests or the keyboard shortcut.
  const firstView = new ResizeObserver(() => {
    if (!exercise.clientWidth) return;
    firstView.disconnect();
    if (revision === 0 && source.value === HALF_ADDER_SOURCE) void runTests(false);
  });
  firstView.observe(exercise);
  return () => {
    revision++;
    firstView.disconnect();
    events.abort();
  };
}
