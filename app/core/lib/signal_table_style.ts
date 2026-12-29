import { css } from 'lit';

// The runner, watch list and component inspector share signal widths and values.
export const signalTableStyle = css`
  :host { display: block; min-width: 0; }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font: 450 12px/1.55 var(--mono, monospace);
  }
  th, td {
    text-align: left;
    padding: 7px 8px;
    border-bottom: 1px solid var(--line);
    vertical-align: top;
    overflow-wrap: anywhere;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--bg-2);
    color: var(--muted);
    font: 570 12px/1.45 var(--ui, sans-serif);
  }
  th:first-child { width: 49%; }
  th:nth-child(2):not(:last-child) { width: 40px; }
  td:last-child:not(:first-child) { color: var(--accent); }
  tbody tr:hover { background: var(--bg-0); }
  .empty {
    color: var(--muted);
    padding: 8px;
    font: 450 12px/1.55 var(--mono, monospace);
  }
`;
