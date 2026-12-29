import { svg } from 'lit-html';

const paths = {
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  table: 'M3 4h18v16H3zM3 10h18M3 15h18M10 4v16',
  circuit: 'M3 6h7l4 6h7M3 18h7l4-6M4 6a1 1 0 1 1-2 0 1 1 0 1 1 2 0M4 18a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  pointer: 'M4 3l15 8-7 1 5 7-3 2-5-7-2 6z',
  arrow: 'M5 19 19 5M6 5h13v13',
  reset: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  play: 'm7 4 13 8-13 8z',
  pause: 'M7 5v14M17 5v14',
  back: 'm19 5-10 7 10 7zM5 5v14',
  step: 'm5 5 10 7-10 7zM19 5v14',
  close: 'M6 6l12 12M18 6 6 18',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  check: 'm4 13 5 5L20 6',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6'
};

export const icon = (name: keyof typeof paths) => svg`
  <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="${name === 'play' ? 'currentColor' : 'none'}"
    stroke="currentColor" stroke-width="${name === 'pause' ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round">
    <path d=${paths[name]}></path>
  </svg>`;
