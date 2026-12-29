import { MAX_FRAME_HEIGHT, validOptions } from './options';
import { demos, isDemo, titles, type View } from './protocol';

// The frame, worker, Wasm and models stay on the publisher's origin even
// when this module is imported by a third-party document.
const base = new URL('./', import.meta.url);
const tag = 'circt-widget';

class CircuitWidget extends HTMLElement {
  static observedAttributes = ['demo', 'view', 'preset', 'checkpoint', 'tick', 'inputs', 'probes', 'probe'];
  private frame?: HTMLIFrameElement;
  private observer?: IntersectionObserver;
  private visible = true;
  // A lazy frame can listen for a host request before the simulation has
  // loaded. Keep commands queued until the worker publishes its first sample.
  private phase: 'loading' | 'listening' | 'ready' = 'loading';
  private pending: Array<{ name: string; value?: string | number }> = [];

  /** Fixed commands and scalar controls only. No markup, paths or code. */
  action(name: 'step' | 'reset' | 'run' | 'pause' | 'restore' | 'back') {
    this.send({ name });
  }

  control(name: string, value: number | string) {
    this.send({ name, value });
  }

  runUntil(signal: string, expected: number) {
    this.send({ name: 'until:' + signal, value: expected });
  }

  requestTrace() { this.send({ name: 'trace' }); }
  runTests() { this.send({ name: 'tests' }); }
  compareFrames() { this.send({ name: 'frames' }); }

  private send(data: { name: string; value?: string | number }) {
    if (this.phase === 'ready') {
      this.frame?.contentWindow?.postMessage({ type: 'circt:command', ...data }, base.origin);
    } else {
      if (this.pending.length >= 32) this.pending.shift();
      this.pending.push(data);
      if (this.frame) this.frame.loading = 'eager';
      if (this.pending.length === 1) this.visibility();
    }
  }

  private root = this.attachShadow({ mode: 'open' });

  private visibility = () => {
    if (this.phase === 'loading') return;
    this.frame?.contentWindow?.postMessage({
      type: 'circt:visibility', visible: this.visible && !document.hidden, requested: this.pending.length > 0
    }, base.origin);
  };

  private receive = (event: MessageEvent) => {
    if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== base.origin) return;
    if (event.data?.type === 'circt:loading') this.phase = 'loading';
    if (event.data?.type === 'circt:listening') {
      this.phase = 'listening';
      this.visibility();
    }
    if (event.data?.type === 'circt:ready') {
      this.phase = 'ready';
      const queued = this.pending.splice(0);
      this.visibility();
      for (const request of queued) this.send(request);
      this.dispatchEvent(new Event('ready'));
    }
    if (event.data?.type === 'circt:sample') {
      const { pins, ticks, running, gate } = event.data;
      const detail = { pins, ticks, running, ...(typeof gate === 'string' ? { gate } : {}) };
      this.dispatchEvent(new CustomEvent('sample', { detail }));
    }
    if (event.data?.type === 'circt:inspect') {
      const { signal, probes, index, pins, ticks, unit, live } = event.data;
      this.dispatchEvent(new CustomEvent('inspect', { detail: { signal, probes, index, pins, ticks, unit, live } }));
    }
    if (['circt:trace', 'circt:frames', 'circt:frameerror', 'circt:testresult', 'circt:testerror'].includes(event.data?.type)) {
      const { type, ...detail } = event.data;
      this.dispatchEvent(new CustomEvent(type.slice(6), { detail }));
    }
    if (event.data?.type !== 'circt:height') return;
    const height = event.data.height;
    if (!Number.isInteger(height) || height < 100 || height > MAX_FRAME_HEIGHT) return;
    const px = height + 'px';
    if (this.frame.style.height !== px) this.frame.style.height = px;
  };

  connectedCallback() {
    if (this.frame) return;
    const demo = this.getAttribute('demo');
    if (!isDemo(demo)) {
      this.root.textContent = 'Unknown circuit. Choose ' + demos.join(', ') + '.';
      return;
    }
    const view = (this.getAttribute('view') ?? 'compact') as View;
    const preset = this.getAttribute('preset') ?? '';
    const checkpoint = this.getAttribute('checkpoint') ?? '';
    const tick = this.getAttribute('tick') ?? '';
    const inputs = this.getAttribute('inputs') ?? '';
    const probes = this.getAttribute('probes') ?? '';
    const probe = this.getAttribute('probe') ?? '';
    if (!validOptions(demo, { view, preset, checkpoint, tick, inputs, probes, probe })) {
      this.root.textContent = 'Invalid circuit view, preset, checkpoint, inputs or probes. Check the embed settings.';
      return;
    }
    const style = document.createElement('style');
    style.textContent = ':host{display:block;min-width:0}iframe{display:block;border:0;width:100%;height:var(--circt-height,410px);border-radius:inherit}';
    const frame = this.frame = document.createElement('iframe');
    frame.title = titles[demo] + ' simulator';
    frame.loading = this.pending.length > 0 || this.getAttribute('loading') === 'eager' ? 'eager' : 'lazy';
    frame.allow = 'clipboard-write';
    frame.setAttribute('part', 'frame');
    const url = new URL('index.html', base);
    url.searchParams.set('demo', demo);
    if (view !== 'compact') url.searchParams.set('view', view);
    if (preset) url.searchParams.set('preset', preset);
    if (checkpoint) url.searchParams.set('checkpoint', checkpoint);
    if (tick) url.searchParams.set('tick', tick);
    if (inputs) url.searchParams.set('inputs', inputs);
    if (probes) url.searchParams.set('probes', probes);
    if (probe) url.searchParams.set('probe', probe);
    url.searchParams.set('host', location.origin);
    frame.src = url.href;
    window.addEventListener('message', this.receive);
    document.addEventListener('visibilitychange', this.visibility);
    this.observer = new IntersectionObserver(entries => {
      this.visible = entries[entries.length - 1].isIntersecting;
      this.visibility();
    });
    this.observer.observe(this);
    this.root.replaceChildren(style, frame);
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    window.removeEventListener('message', this.receive);
    document.removeEventListener('visibilitychange', this.visibility);
    this.root.replaceChildren();
    this.frame = undefined;
    this.phase = 'loading';
    this.pending.length = 0;
  }

  attributeChangedCallback() {
    if (!this.isConnected) return;
    this.disconnectedCallback();
    this.connectedCallback();
  }
}

if (!customElements.get(tag)) customElements.define(tag, CircuitWidget);
