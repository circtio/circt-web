export const SPARC_STYLE = String.raw`
  #sparcDisplay {
    position: absolute;
    inset: 0;
    container-type: size;
    color: var(--text);
    background: var(--bg-0);
  }
  .sp-board {
    --gap: clamp(10px, 4cqw, 36px);
    --pad: clamp(10px, min(3.8cqw, 5.8cqh), 38px);
    display: grid;
    height: 100%;
    padding: var(--pad);
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: 2.8fr .74fr .9fr 1.12fr;
    column-gap: var(--gap);
    font: 480 clamp(11px, min(2.3cqw, 3.8cqh), 24px)/1.3 var(--ui);
    font-variant-numeric: tabular-nums;
  }
  .sp-board [data-core="0"] { --tone: var(--accent); }
  .sp-board [data-core="1"] { --tone: var(--violet); }
  .sp-board b, .sp-total span {
    min-width: 0;
    font-family: var(--mono);
    font-weight: 540;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sp-core {
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: clamp(10px, min(3.2cqw, 5cqh), 32px);
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--tone) 32%, var(--line));
    background: color-mix(in srgb, var(--tone) 4%, var(--bg-1));
    color: var(--muted);
  }
  .sp-core header, .sp-inputs, .sp-work, .sp-result, .sp-total {
    display: flex;
    align-items: center;
    gap: .55em;
  }
  .sp-core header svg {
    width: 1.45em;
    height: 1.45em;
    fill: none;
    stroke: var(--tone);
    stroke-linecap: round;
    stroke-width: 1.65;
  }
  .sp-core h3 { font-size: 1.23em; color: var(--text); }
  .sp-core header span, .sp-work span + span { margin-left: auto; }
  .sp-inputs { gap: .34em; justify-content: space-between; }
  .sp-inputs b {
    flex: 1;
    text-align: center;
    font-size: 1.14em;
    line-height: 2.2;
    border-radius: 6px;
    background: var(--bg-2);
    border: 1px solid var(--line);
  }
  .sp-inputs b[data-read="true"] {
    color: var(--tone);
    background: color-mix(in srgb, var(--tone) 12%, var(--bg-1));
    border-color: color-mix(in srgb, var(--tone) 65%, var(--line));
  }
  .sp-work b { font-size: 1.45em; color: var(--text); }
  .sp-work b[data-stored="true"], .sp-total b { color: var(--tone); }
  .sp-shared {
    grid-column: 1 / -1;
    position: relative;
    display: grid;
    place-items: center;
  }
  .sp-shared span {
    position: relative;
    padding: 0 1em;
    color: var(--muted);
    background: var(--bg-0);
  }
  .sp-shared i {
    position: absolute;
    width: calc((100% + var(--gap)) / 4);
    height: 100%;
    right: 50%;
    --incoming: var(--border);
    --outgoing: var(--border);
    background: linear-gradient(var(--incoming), var(--incoming)) left center / 100% 2px no-repeat,
      linear-gradient(var(--incoming) 50%, var(--outgoing) 50%) left top / 2px 100% no-repeat;
  }
  .sp-shared i[data-core="1"] { left: 50%; transform: scaleX(-1); }
  .sp-shared i[data-in="true"] { --incoming: var(--tone); }
  .sp-shared i[data-out="true"] { --outgoing: var(--tone); }
  .sp-shared i::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 1px;
    transform: translate(-50%, -50%);
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--incoming);
  }
  .sp-total {
    justify-content: center;
    color: var(--muted);
    font-family: var(--mono);
    align-self: start;
    padding-top: .35em;
  }
  .sp-total b { font-size: 1.27em; }
  .sp-result {
    grid-column: 1 / -1;
    border-top: 1px solid var(--line);
    padding-top: .65em;
    gap: .9em;
    color: var(--muted);
  }
  .sp-result b { font-size: 2em; letter-spacing: -.045em; color: var(--text); }
  .sp-result strong { margin-left: auto; font-weight: 560; }
  .sp-board[data-status="passed"] strong { color: var(--live); }
  .sp-board[data-status="passed"] strong::before { content: '✓ '; }
  .sp-board:is([data-status="failed"], [data-status="timeout"]) strong { color: var(--danger); }
  @media (prefers-reduced-motion: no-preference) {
    .sp-inputs b { transition: background-color .14s, color .14s, border-color .14s; }
  }
  @container (max-width: 395px) {
    .sp-core { padding: 10px; }
    .sp-core header svg, .sp-work span:first-child { display: none; }
    .sp-work span + span { margin-left: 0; }
    .sp-work b { margin-left: auto; }
    .sp-inputs { gap: .18em; }
    .sp-inputs b { font-size: 1em; }
    .sp-total { gap: .28em; }
  }
  @container (max-width: 327px) {
    .sp-inputs { gap: .34em; }
    .sp-inputs span { display: none; }
  }
  @container (max-height: 218px) or (max-width: 270px) {
    .sp-board { --pad: 6px; --gap: 6px; font-size: 9px; }
    .sp-core { padding: 6px; border-radius: 7px; }
    .sp-inputs b { line-height: 1.55; border-radius: 4px; }
    .sp-result { padding-top: .25em; }
    .sp-result b { font-size: 1.55em; }
  }
  @container (max-height: 138px) or (max-width: 216px) {
    .sp-board { --pad: 4px; --gap: 4px; grid-template-rows: 1fr .52fr; }
    .sp-core { padding: 3px; align-items: center; }
    .sp-inputs { width: 100%; gap: 2px; }
    .sp-inputs b { font-size: 0; height: 4px; }
    .sp-work b { font-size: 1.2em; }
    .sp-total, .sp-shared, .sp-core header span, .sp-work span, .sp-result span { display: none; }
    .sp-result { border: 0; gap: 3px; }
    .sp-result b { font-size: 1.3em; }
  }
`;
