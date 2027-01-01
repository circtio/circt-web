export const PROCESSOR_STYLE = String.raw`
  #processorDisplay {
    position: absolute; inset: 0; overflow: auto; container-type: size;
    scrollbar-width: thin; color: #e7f1ff; background: #080f1b;
  }
  .proc {
    --sky: #64ddf2; --plum: #c2a1ff; --green: #8adeae; --gold: #ffcc77;
    --pale: #a9bcd3; --edge: #27384d; --base: #162438;
    min-height: 100%; box-sizing: border-box; display: flex; flex-direction: column;
    gap: clamp(8px, min(3.5cqw, 2.2cqh), 26px);
    padding: clamp(10px, 2.5cqh, 32px) clamp(12px, min(4cqw, 4cqh), 32px);
    font: 500 clamp(12px, min(2.45cqw, 2.9cqh), 20px)/1.4 var(--ui);
    font-variant-numeric: tabular-nums;
  }
  .proc-top, .proc-caption, .proc-stats, .proc-key {
    display: flex; justify-content: space-between; align-items: center;
    color: var(--pale); gap: .5em;
  }
  .proc-top span, .proc-caption span:first-child { font-family: var(--mono); }
  .proc-top strong { color: var(--sky); font-size: 1.12em; }
  .proc-top strong::before {
    content: ''; display: inline-block; width: .64em; height: .64em;
    margin-right: .55em; border-radius: 50%; background: currentColor;
  }
  .proc[data-status=passed] .proc-top strong { color: var(--green); }
  .proc:is([data-status=timeout],[data-status=failed]) .proc-top strong { color: #ff9c93; }
  .proc[data-status=recorded] .proc-top strong { color: var(--gold); }
  .proc nav { display: flex; gap: 4px; padding: 3px; background: #121f31; border-radius: 8px; }
  .proc nav a, .proc nav button {
    flex: 1 1 0; display: grid; place-items: center; min-height: 31px; padding: .4em 2px;
    font: 600 1em/1.2 var(--ui); text-decoration: none; text-align: center;
    border-radius: 6px; background: transparent; color: var(--pale); border: 0;
  }
  .proc nav :is(a,button):hover { background: var(--edge); color: white; }
  .proc nav small { display: block; font: 500 .9em var(--mono); }
  .proc nav :is([aria-current=page],[aria-pressed=true]) { color: #06252d; background: var(--sky); }
  .proc nav :disabled { opacity: .8; cursor: default; }
  .proc nav :focus-visible { outline: 2px solid var(--gold); outline-offset: 1px; }
  .proc-chart { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 1em; }
  .proc p, .proc-scrub { color: var(--pale); margin: 0; line-height: 1.45; }
  .proc-stats { justify-content: start; align-items: start; gap: .6em; border-top: 1px solid var(--edge); padding-top: .85em; }
  .proc-stats > div { flex: 1 1 auto; }
  .proc-stats strong { display: block; color: white; font: 600 1.02em/1.55 var(--mono); }
  .proc:has(.proc-dla) {
    --warm: #ffb256; --cool: #57e0f5;
    --tile: min(32cqw, 32cqh);
    gap: clamp(7px, 1.85cqh, 20px);
  }
  .proc:has(.proc-dla) .proc-stats { padding-top: .55em; }
  .proc:has(.proc-dla) p { font-size: max(12px, .92em); line-height: 1.4; }
  .proc-dla { gap: .65em; }
  .proc .dla-mnist-link { color: var(--sky); font-size: .92em; }
  .proc-dla .proc-caption span:last-child { text-align: right; }
  .dla-pipeline {
    display: grid; grid-template-columns: var(--tile) min(19cqw, 20cqh) var(--tile);
    align-items: center; justify-content: center; gap: 3cqw;
    text-align: center; color: var(--pale);
  }
  .dla-pipeline > div { display: grid; gap: .5em; }
  .dla-pipeline select {
    max-width: 100%; min-width: 0; min-height: 26px; justify-self: center;
    padding: 1px .4em; border: 1px solid var(--edge); border-radius: .4em;
    background-color: var(--base); color: #e7f1ff; font: inherit; cursor: pointer;
  }
  .dla-pipeline select:focus-visible { outline: 2px solid var(--sky); }
  .dla-grid, .dla-kernel {
    display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 2px;
    align-content: stretch; aspect-ratio: 1;
  }
  .dla-grid > *, .dla-kernel > b {
    padding: 0; background: var(--base); border: 0; border-radius: 2px;
    min-width: 0; min-height: 0; box-sizing: border-box;
  }
  .dla-grid i:not([data-window]) { opacity: .67; }
  .dla-grid i[data-window] { box-shadow: inset 0 0 0 1px #fff; }
  .dla-grid button { cursor: crosshair; touch-action: manipulation; }
  .dla-grid button[data-pending] { background: #0d1726; box-shadow: inset 0 0 0 1px var(--edge); }
  .dla-grid button:hover, .dla-grid button[aria-pressed=true] {
    outline: 2px solid white; outline-offset: 0; z-index: 1;
  }
  .dla-grid button:focus-visible { outline-color: var(--gold); }
  .dla-kernel { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dla-kernel b {
    display: grid; place-items: center; font: 600 clamp(9px, min(3cqw, 3.4cqh), 23px) var(--mono);
  }
  .dla-kernel [data-sign="1"], .proc .dla-cool { color: var(--cool); }
  .dla-kernel [data-sign="-1"], .proc .dla-warm { color: var(--warm); }
  .dla-readout {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: .3em;
    color: var(--pale); font: .96em var(--mono);
  }
  .dla-readout b { color: #fff; }
  @container (max-width: 400px) {
    .dla-grid, .dla-kernel { gap: 1px; }
    .proc-dla .proc-caption, .dla-readout { font-size: .88em; }
    .dla-pipeline select { padding-inline: 2px; }
  }
  .proc-pixels { display: grid; grid-template-columns: repeat(16, 1fr); gap: .7em clamp(2px, .65cqw, 12px); }
  .proc-pixels > div { display: grid; gap: .3em; font-family: var(--mono); color: var(--pale); text-align: center; }
  .proc-pixels i { background: var(--base); min-height: 1.8em; height: min(7cqh, 8cqw); border-radius: 3px; }
  .proc-pixels [data-lit="1"] i { background: #57829c; }
  .proc-pixels [data-step=done][data-lit="1"] i { background: var(--sky); }
  .proc-pixels [data-step=done] small { color: var(--sky); }
  .proc-pixels [data-step=next] i { outline: 2px solid var(--gold); }
  .proc-pixels [data-step=next] small { color: var(--gold); }
  .proc-chart.proc-t2 { display: grid; align-content: center; grid-template-columns: 1.3fr 1fr 1fr; gap: 3.4cqw; }
  .proc-t2 > div { display: grid; grid-template-rows: auto repeat(8, minmax(12px, min(4cqh, 3.6cqw))); gap: 2px; }
  .proc-t2 span { color: var(--pale); padding-bottom: .3em; }
  .proc-picks > div { display: flex; align-items: center; gap: .4em; font: .9em var(--mono); --group: var(--sky); }
  .proc-picks [data-group="1"] { --group: var(--plum); }
  .proc-picks [data-enabled="0"] { opacity: .45; }
  .proc-picks b { color: var(--group); }
  .proc-picks [data-pick="1"] b { color: var(--gold); }
  .proc-picks small { width: 3ch; text-align: right; font-size: 1em; }
  .proc-picks i { flex: 1; height: 55%; background: var(--base); border-radius: 2px; overflow: hidden; }
  .proc-picks u { display: block; background: var(--group); height: 100%; }
  .proc-raster > div { display: grid; grid-template-columns: repeat(8,1fr); gap: 2px; }
  .proc-raster i { background: var(--base); border-radius: 1px; }
  .proc-raster [data-drawn="0"] i { opacity: .4; }
  .proc-raster [data-lit="1"] { background: var(--sky); }
  .proc-raster[data-inverse=true] [data-lit="1"] { background: var(--plum); }
  .proc-chain { display: grid; gap: .4em; }
  .proc-chain > div { display: grid; grid-template-columns: 2em repeat(16,1fr); gap: clamp(1px,.48cqw,7px);
    text-align: center; font-family: var(--mono); align-items: center; }
  .proc-chain small { color: var(--pale); }
  .proc-chain i { height: clamp(14px, 5cqh, 48px); background: var(--base); border-radius: 2px; }
  .proc-chain i[data-done=true] { background: var(--sky); }
  .proc-cores { display: grid; grid-template-columns: repeat(8, 1fr); gap: .4em; }
  .proc-cores > div { display: grid; gap: .36em; font: .95em var(--mono); color: var(--pale); text-align: center; }
  .proc-cores b { min-height: 1.5em; height: min(5.4cqh, 7cqw); border-radius: 3px; display: grid; place-content: center; }
  .proc [data-stage] { color: #071320; }
  .proc [data-stage=idle] { background: var(--base); color: var(--pale); }
  .proc [data-stage=start] { background: #8da7c3; }
  .proc [data-stage=wait] { background: var(--gold); }
  .proc [data-stage=go] { background: var(--sky); }
  .proc [data-stage=store] { background: var(--plum); }
  .proc [data-stage=pass] { background: var(--green); }
  .proc-key { flex-wrap: wrap; font-size: .95em; justify-content: center; gap: .2em 1em; }
  .proc-key i { display: inline-block; width: .65em; height: .65em; border-radius: 2px; margin-right: .35em; }
  .proc-scrub input { display: block; margin: .35em 0 0; width: 100%; accent-color: var(--gold); }
  @container (max-width: 385px) {
    .proc-stats strong { font-size: .9em; }
    .proc-caption { font-size: .92em; }
    .proc-t2 > div, .proc-raster > div { gap: 1px; }
  }
  @container (max-height: 350px) {
    .proc { padding: 9px 12px; gap: 8px; }
    .proc-stats { padding-top: 5px; }
    .proc-chart { gap: .5em; }
  }
`;
