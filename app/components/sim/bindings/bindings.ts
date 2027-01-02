import { invalidateWaveforms } from '../../watch/lib/waveform_updates';
import { getRunSpeed } from '../services/speed';
import { startSimulation } from '../services/loop_runtime_service';
import type { GameBoyAction } from '../../gameboy/ui/panel';
import { drawingVariant } from '../../processors/experiments';
import { createListenerGroup } from '../../../core/bindings/listener_group';

export function bindSimBindings({
  dom,
  state,
  runtime,
  sim,
  apple2,
  components,
  watch,
  store,
  log,
  scheduleAnimationFrame
}: Unsafe) {
  const listeners = createListenerGroup();
  const scheduleFrame = typeof scheduleAnimationFrame === 'function'
    ? scheduleAnimationFrame
    : ((cb: Unsafe) => requestAnimationFrame(cb));

  listeners.on(dom.initBtn, 'click', () => {
    sim.initializeSimulator();
  });

  function finishReset(traceEnabled: boolean, replay = false) {
    sim.resetThroughputSampling?.();
    // Restoring a different Game Boy checkpoint can also move time forward.
    runtime.program?.reset();
    runtime.overview?.resetActivity(replay);
    sim.initializeTrace({ enabled: traceEnabled });
    watch.refreshTable();
    apple2.refreshScreen();
    apple2.refreshDebug();
    apple2.refreshMemoryView();
    if (components.isTabActive()) {
      components.refreshActiveTab();
    }
    apple2.updateSpeakerAudio(0, 0);
    // startSimulation immediately publishes Running for a replay. Showing
    // a blank, paused panel in between causes a second layout and flicker.
    if (!replay) sim.refreshStatus();
  }

  async function restartGameBoy(action: GameBoyAction, run: boolean) {
    const board = runtime.gameboy;
    if (!board) return;
    try {
      const traceEnabled = runtime.sim.trace_enabled();
      if (action.kind === 'insert') {
        if (!await board.insert(action.name, action.bytes) || runtime.gameboy !== board) return;
      } else if (action.kind === 'default') board.useDefault();
      else board.restart(action.kind === 'start' ? action.start : undefined);
      if (!run) store.setRunningState(false);
      store.setCycleState(board.startDots);
      store.setUiCyclesPendingState(0);
      finishReset(traceEnabled);
      if (run && !state.running) dom.runBtn.click();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      dom.gameboyPanel.showError(message);
      log(message);
    }
  }

  listeners.on(dom.gameboyPanel, 'gameboy-action', (event: Unsafe) => {
    if (!runtime.gameboy) return;
    const action: GameBoyAction = event.detail;
    if (action.kind === 'toggle') {
      (state.running ? dom.pauseBtn : dom.runBtn).click();
    } else {
      restartGameBoy(action, true);
    }
  });

  let panelReset = 0;
  async function resetSimulation({ variant, digitImage, media, replay }: {
    variant?: number; digitImage?: Uint8Array; media?: Uint8Array | null; replay?: boolean;
  } = {}) {
    if (!runtime.sim) {
      return;
    }
    if (runtime.gameboy) {
      restartGameBoy({ kind: 'restart' }, false);
      return;
    }
    const traceEnabled = typeof runtime.sim.trace_enabled === 'function'
      ? runtime.sim.trace_enabled() === true
      : false;
    const target = runtime.sim;
    // Keep input from entering the worker between reset and display of
    // the new controls. A release could otherwise lose its matching press.
    const panel = dom.processorDisplay?.querySelector?.('[data-machine]');
    // A read-only instrument only needs to block its Run/Replay button.
    // Making the whole instrument inert invalidates layout and focus for
    // every displayed value. Pick the same target for Step and Reset too.
    const lock = panel?.querySelector('input, select, textarea, button:not([data-toggle])')
      ? panel : panel?.querySelector('[data-toggle]') ?? panel;
    const request = ++panelReset;
    if (lock) lock.inert = true;
    try {
      // A media command (including null for Eject) must reach the board
      // even when its generic I/O controls are enabled.
      const useSequence = media === undefined && variant == null && apple2.isUiEnabled();
      if (useSequence) {
        const reset = apple2.performResetSequence();
        if (target.advance) await reset;
      } else {
        store.setRunningState(false);
        const reset = media !== undefined ? target.reset(undefined, 0, undefined, media)
          : variant == null ? target.reset() : target.reset(undefined, variant, digitImage);
        if (target.advance) await reset;
      }
      // A later Reset also cancels the earlier caller's Replay or Step.
      if (runtime.sim !== target || request !== panelReset) return;
      if (!useSequence) {
        store.setCycleState(0);
        store.setUiCyclesPendingState(0);
      }
      finishReset(traceEnabled, replay);
      log('Simulator reset');
      return true;
    } catch (error) {
      if (runtime.sim === target) log('Reset failed: ' + error);
    } finally {
      if (lock && request === panelReset) lock.inert = false;
    }
  }

  listeners.on(dom.resetBtn, 'click', () => resetSimulation());

  listeners.on(dom.processorDisplay, 'panel-toggle', () => {
    if (runtime.sim?.panelInput) (state.running ? dom.pauseBtn : dom.runBtn).click();
  });
  listeners.on(dom.processorDisplay, 'panel-input', (event: Event) => {
    if (!(event instanceof CustomEvent) || !runtime.sim?.panelInput) return;
    const { word, start } = event.detail;
    void runtime.sim.panelInput(word);
    if (start && !state.running) dom.runBtn.click();
  });
  listeners.on(dom.processorDisplay, 'panel-media', async (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const { bytes, done } = event.detail;
    const target = runtime.sim;
    const ok = !!target?.panelInput && !!await resetSimulation({ media: bytes }) && runtime.sim === target;
    done(ok);
    if (ok && !state.running) dom.runBtn.click();
  });

  // Keep drawings local. A shared URL always starts with a bundled image.
  let selection = 0;
  async function selectInput(index: number, href: string, image?: Uint8Array) {
    const request = ++selection;
    const target = runtime.sim;
    if (await resetSimulation({ variant: index, digitImage: image }) && request === selection && target === runtime.sim) {
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        history.replaceState(history.state, '', href);
      }
      dom.runBtn.click();
    }
  }

  listeners.on(dom.processorDisplay, 'mnist-run', (event: Event) => {
    if (!(event instanceof CustomEvent) || !(event.detail instanceof Uint8Array) ||
        runtime.sim?.runner_kind?.() !== 'processor') return;
    const params = new URLSearchParams(location.search);
    params.set('runner', 'nvdla');
    params.set('demo', 'mnist');
    params.set('speed', getRunSpeed(runtime));
    params.delete('variant');
    void selectInput(drawingVariant, '?' + params, event.detail);
  });

  listeners.on(dom.processorDisplay, 'click', async (event: Unsafe) => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[data-variant]');
    if (!link || runtime.sim?.runner_kind?.() !== 'processor') return;
    const index = Number(link.dataset.index);
    if (!Number.isInteger(index) || index < 0) return;
    event.preventDefault();
    await selectInput(index, link.href);
  });

  listeners.on(dom.stepBtn, 'click', async () => {
    if (runtime.sim?.finished && !await resetSimulation()) return;
    sim.step();
  });

  async function runSimulation() {
    const replay = !!runtime.sim?.finished;
    const continuous = !!runtime.sim?.boardHz && getRunSpeed(runtime) !== 'slow';
    if (replay && !await resetSimulation({ replay: continuous })) return;
    startSimulation({
      runtime, state, replay,
      resetThroughputSampling: sim.resetThroughputSampling,
      setRunningState: store.setRunningState,
      refreshStatus: sim.refreshStatus,
      requestFrame: scheduleFrame,
      runFrame: sim.runFrame
    });
  }

  function pauseSimulation() {
    runtime.gameboy?.stopClock?.();
    store.setRunningState(false);
    apple2.updateSpeakerAudio(0, 0);
    sim.drainTrace();
    watch.refreshTable();
    apple2.refreshScreen();
    apple2.refreshDebug();
    if (state.activeTab === 'memoryTab') {
      apple2.refreshMemoryView();
    } else if (components.isTabActive()) {
      components.refreshActiveTab();
    }
    store.setUiCyclesPendingState(0);
    sim.refreshStatus();
    log('Simulation paused');
  }

  // Archive and toolbar share the same clock, trace, reset and replay paths.
  runtime.transport = { run: runSimulation, pause: pauseSimulation, reset: resetSimulation };
  listeners.on(dom.runBtn, 'click', runSimulation);
  listeners.on(dom.pauseBtn, 'click', pauseSimulation);

  function refreshTraceMode() {
    // Reflect recording changes in the schematic toolbar even while
    // paused. Live wire colors are independent of waveform recording.
    if (state.activeTab === 'componentGraphTab') components.refreshActiveTab();
    sim.refreshStatus();
  }

  async function changeTrace(action: 'start' | 'stop' | 'clear') {
    const target = runtime.sim;
    if (!target) return;
    try {
      if (target.setTrace) {
        await target.setTrace(action);
        if (runtime.sim !== target) return;
      } else if (action === 'start') {
        target.trace_start();
        target.trace_capture();
      } else if (action === 'stop') target.trace_stop();
      else target.trace_clear();

      if (action === 'clear') {
        runtime.parser.reset();
        invalidateWaveforms(runtime);
        log('Trace cleared');
      } else if (action === 'start' || target.setTrace) sim.drainTrace();
      refreshTraceMode();
    } catch (error) {
      if (runtime.sim === target) log('Trace failed: ' + error);
    }
  }

  listeners.on(dom.traceStartBtn, 'click', () => changeTrace('start'));
  listeners.on(dom.traceStopBtn, 'click', () => changeTrace('stop'));
  listeners.on(dom.traceClearBtn, 'click', () => changeTrace('clear'));

  listeners.on(dom.downloadVcdBtn, 'click', async () => {
    const target = runtime.sim;
    if (!target) return;
    let vcd;
    try {
      vcd = await target.trace_to_vcd();
    } catch (error) {
      if (runtime.sim === target) log('Trace export failed: ' + error);
      return;
    }
    if (runtime.sim !== target) return;
    const blob = new Blob([vcd], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rhdl_trace.vcd';
    a.click();
    URL.revokeObjectURL(url);
    log('Saved VCD file');
  });

  // Keep the native suggestions bounded even for runners with large netlists.
  // Re-read metadata on every focus so a runner change cannot leave stale names.
  function suggestSignals(input: HTMLInputElement) {
    const list = dom.signalOptions;
    if (!list) return;
    const query = input.value.toLowerCase().trim();
    const options: HTMLOptionElement[] = [];
    for (const name of runtime.irMeta?.names || []) {
      if (!name.toLowerCase().includes(query)) continue;
      const option = list.ownerDocument.createElement('option');
      option.value = name;
      const width = runtime.irMeta.widths?.get(name);
      if (width) option.label = width + (width === 1 ? ' bit' : ' bits');
      options.push(option);
      if (options.length === 80) break;
    }
    list.replaceChildren(...options);
  }

  for (const input of [dom.watchSignal, dom.bpSignal]) {
    listeners.on(input, 'focus', () => suggestSignals(input));
    listeners.on(input, 'input', () => suggestSignals(input));
  }
  for (const [input, button, error] of [
    [dom.watchSignal, dom.addWatchBtn, dom.watchError],
    [dom.bpSignal, dom.addBpBtn, dom.breakpointError],
    [dom.bpValue, dom.addBpBtn, dom.breakpointError]
  ]) {
    listeners.on(input, 'input', () => {
      if (error) error.textContent = '';
    });
    listeners.on(input, 'keydown', (event) => {
      if (event instanceof KeyboardEvent && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        button.click();
      }
    });
  }

  listeners.on(dom.addWatchBtn, 'click', () => {
    const signal = String(dom.watchSignal?.value || '').trim();
    if (!signal) {
      if (dom.watchError) dom.watchError.textContent = 'Enter a signal name.';
      return;
    }
    if (watch.addSignal(signal) === false) {
      if (dom.watchError) dom.watchError.textContent = state.watches?.has(signal)
        ? `${signal} is already on the watch list.` : `Unknown signal: ${signal}`;
      return;
    }
    if (dom.watchError) dom.watchError.textContent = '';
    dom.watchSignal.value = '';
  });

  listeners.on(dom.watchList, 'watch-remove', (event: Unsafe) => {
    const name = event?.detail?.name;
    if (!name) {
      return;
    }
    watch.removeSignal(name);
  });

  listeners.on(dom.addBpBtn, 'click', () => {
    if (!runtime.sim) {
      return;
    }

    const signal = String(dom.bpSignal?.value || '').trim();
    const valueRaw = String(dom.bpValue?.value || '').trim();
    if (!signal || !valueRaw) {
      if (dom.breakpointError) dom.breakpointError.textContent = 'Enter a signal and a value.';
      return;
    }

    try {
      watch.addBreakpoint(signal, valueRaw);
      if (dom.breakpointError) dom.breakpointError.textContent = '';
      log(`Breakpoint added: ${signal}=${valueRaw}`);
      dom.bpSignal.value = '';
      dom.bpValue.value = '';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (dom.breakpointError) dom.breakpointError.textContent = message;
      log(message);
    }
  });

  listeners.on(dom.clearBpBtn, 'click', () => {
    watch.clearBreakpoints();
    log('Breakpoints cleared');
  });

  listeners.on(dom.bpList, 'breakpoint-remove', (event: Unsafe) => {
    const name = event?.detail?.name;
    if (!name) {
      return;
    }
    watch.removeBreakpoint(name);
  });

  return () => {
    delete runtime.transport;
    listeners.dispose();
  };
}
