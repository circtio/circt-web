export const MNIST_STYLE = String.raw`
  .proc-mnist {
    --pad: clamp(116px, min(34cqw, 31cqh), 340px);
    gap: clamp(8px, 1.9cqh, 18px);
    font-size: clamp(12px, min(2.55cqw, 2.7cqh), 20px);
    padding: clamp(10px, 2.5cqh, 24px) clamp(10px, 3.7cqw, 30px);
  }
  .proc-mnist nav.mnist-samples { gap: clamp(1px, .5cqw, 5px); }
  .proc-mnist .mnist-samples a { min-width: 0; padding: 0; font: 600 1.05em var(--mono); }
  .proc-mnist .mnist-samples button {
    flex: 0 0 auto; display: flex; align-items: center; gap: .4em; padding-inline: 1em;
    color: var(--sky); border: 1px solid #366071; cursor: pointer;
  }
  .proc-mnist .mnist-samples button[aria-pressed=true] { color: #06252d; background: var(--sky); }
  .mnist-body {
    flex: 1; display: grid; grid-template-columns: var(--pad) minmax(0, 1fr);
    gap: 7cqw; width: 96%; align-self: center; align-items: stretch;
    margin: .35em 0; max-height: max(290px, 58cqh);
  }
  .mnist-input, .mnist-scores { display: flex; flex-direction: column; gap: .45em; min-width: 0; }
  .mnist-caption, .mnist-foot, .mnist-features label {
    display: flex; align-items: center; justify-content: space-between;
    gap: .4em; color: var(--pale); font-size: max(12px, .9em);
  }
  .mnist-caption > span:last-child { font-family: var(--mono); }
  .mnist-image, .mnist-pad, .mnist-maps > * {
    display: block; position: relative; aspect-ratio: 1; background: #101c2c;
    box-shadow: 0 0 0 1px var(--edge); border-radius: 6px;
  }
  .mnist-image, .mnist-pad {
    background-color: #091523;
    background-image: linear-gradient(#22344a55 1px, transparent 1px), linear-gradient(90deg, #22344a55 1px, transparent 1px);
    background-size: calc(100% / 7) calc(100% / 7);
  }
  .mnist-image canvas, .mnist-pad canvas {
    position: absolute; inset: 0; width: 100%; height: 100%; border-radius: inherit;
  }
  .mnist-image canvas, .mnist-maps canvas { image-rendering: pixelated; }
  .mnist-result { flex: 1; display: flex; gap: .8em; align-items: center; justify-content: center; min-height: 3.5em; }
  .mnist-result b { font: 650 2.85em/1 var(--mono); color: var(--green); }
  .mnist-result span { font-weight: 650; }
  .mnist-result small { display: block; color: var(--pale); font: 500 max(12px, .87em)/1.45 var(--ui); }
  .mnist-scores ol {
    list-style: none; display: grid; flex: 1; margin: 0; padding: 0;
    grid-template-rows: repeat(10, minmax(1.28em, 1fr)); gap: 1px;
  }
  .mnist-scores li {
    display: grid; align-items: center; gap: .65em; grid-template-columns: 1.2em 1fr 2.75em;
    color: var(--pale); padding: 0 .45em; border-radius: 5px; font: 500 .97em/1 var(--mono);
  }
  .mnist-scores li b { text-align: right; font-weight: 500; }
  .mnist-scores li[data-winner] { background: #10322f; color: var(--green); }
  .mnist-scores li[data-winner] :is(b,span) { font-weight: 750; }
  .mnist-track { position: relative; height: .5em; border-radius: 3px; background: #1a293a; }
  .mnist-track::after {
    content: ''; position: absolute; left: 50%; top: -.35em; bottom: -.35em; border-left: 1px solid #697e94;
  }
  .mnist-track i { display: block; position: absolute; height: 100%; }
  .mnist-track i.positive { left: 50%; background: var(--sky); border-radius: 0 2px 2px 0; }
  .mnist-track i.negative { right: 50%; background: #a291db; border-radius: 2px 0 0 2px; }
  .mnist-scores li[data-winner] i { background: var(--green); }
  .mnist-features { border-top: 1px solid var(--edge); padding-top: .7em; }
  .mnist-features select {
    min-width: 0; max-width: 66%; min-height: 28px; font: inherit; background: var(--base); color: #e7f1ff;
    border: 1px solid #324766; padding: .1em .4em; border-radius: 6px; cursor: pointer;
  }
  .mnist-maps { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 1.4cqw; margin-top: .7em; }
  .mnist-maps > * { width: min(100%, 13cqh); justify-self: center; border-radius: 3px; }
  .mnist-foot { font-size: max(12px, .85em); flex-wrap: wrap; }
  .mnist-foot a { color: var(--sky); text-underline-offset: 2px; }
  .mnist-editor {
    flex: 1; display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    align-items: center; gap: 4cqw;
  }
  .mnist-pad { width: min(100%, 60cqh); justify-self: center; }
  .mnist-pad canvas { cursor: crosshair; touch-action: none; }
  .mnist-pad:has(:focus-visible)::after {
    content: ''; pointer-events: none; position: absolute;
    width: 10%; aspect-ratio: 1; border: 2px solid var(--pen, var(--sky)); border-radius: 50%;
    top: var(--pen-y, 50%); left: var(--pen-x, 50%); transform: translate(-50%, -50%);
  }
  .mnist-help { display: grid; gap: .9em; }
  .mnist-help strong { font-size: 1.22em; }
  .mnist-help #digitInstructions { font-size: max(12px, .9em); }
  .mnist-actions { display: flex; gap: .6em; }
  .mnist-actions button {
    flex: 1; display: block; border: 1px solid #3d5572; padding: .65em; min-height: 36px;
    font: 600 1em/1 var(--ui); color: #d9ecff; background: var(--base); border-radius: .45em; cursor: pointer;
  }
  .mnist-actions button:last-child { color: #06252d; background: var(--sky); border-color: var(--sky); }
  .mnist-actions button:not(:disabled):hover { filter: brightness(1.12); }
  .mnist-actions button:disabled { opacity: .6; cursor: default; }
  .proc-mnist :is(select, canvas, a, button):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
  @container (max-height: 515px) {
    .proc-mnist { gap: 1.6cqh; padding-block: 2cqh; }
    .mnist-body { margin: 0; }
    .mnist-features { padding-top: .5em; }
    .mnist-maps { margin-top: .5em; }
  }
  @container (max-width: 475px) {
    .proc-mnist { --pad: min(37cqw, 33cqh); }
    .proc-mnist .mnist-samples button { padding-inline: .45em; }
    .mnist-body { gap: 4cqw; width: 100%; margin: 0; }
    .mnist-caption { font-size: 11px; }
    .mnist-scores li { gap: .3em; padding: 0 .2em; font-size: 1em; }
    .mnist-result { gap: .4em; justify-content: start; }
    .mnist-result b { font-size: 2.25em; }
    .mnist-result small { font-size: 11px; }
    .mnist-editor { grid-template-columns: 1fr; gap: 12px; }
    .mnist-pad { width: min(68cqw, 47cqh); }
    .mnist-help { gap: .5em; }
    .mnist-help strong { display: none; }
    .mnist-help #digitInstructions { font-size: 11px; }
    .mnist-actions { grid-row: 1; }
  }
  @container (max-width: 378px) {
    .proc-mnist .mnist-samples button svg { display: none; }
  }
  @container (max-width: 352px) {
    .proc-mnist { gap: 5px; }
    .proc-mnist .mnist-samples { display: grid; grid-template-columns: repeat(10, 1fr); }
    .proc-mnist .mnist-samples button { grid-column: 1/-1; justify-content: center; min-height: 28px; }
    .mnist-pad { width: min(68cqw, 41cqh); }
    .mnist-result { min-height: 2.8em; }
    .mnist-scores ol { grid-template-rows: repeat(10, minmax(1.18em, 1fr)); }
  }
  @container (max-width: 330px) {
    .mnist-input .mnist-caption > span:last-child { display: none; }
    .mnist-result { flex-wrap: wrap; }
    .mnist-features select { max-width: 60%; }
    .mnist-foot { font-size: 11px; }
  }
`;
