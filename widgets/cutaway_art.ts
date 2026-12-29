import { svg } from 'lit-html';

// Everything is drawn in the same 243 × 390 local plane. The HTML LCD and
// switches use this projection too, so the live board works at every scale.
const repeat = (n: number, fn: (i: number) => unknown) => Array.from({ length: n }, (_, i) => fn(i));
const shell = 'M14 0H229Q243 0 243 14V326Q243 390 179 390H14Q0 390 0 376V14Q0 0 14 0Z';
const board = 'M6 12H234V318Q234 380 174 380H7V222H13V196H6Z';
const projection = 'matrix(.91 .24 -.112 .94 0 0)';
const screw = (x: number, y: number) => svg`<g transform=${'translate(' + x + ' ' + y + ')'}>
  <circle r="6" fill="#c1c9cc" stroke="#546071"/><circle r="4" fill="#d9dde0" stroke="#f2f3f0"/>
  <path d="M-2 -1.5 2 1.5M1.5-2-1.5 2" stroke="#4a5669" stroke-width="1.6"/>
</g>`;
const hole = (x: number,y: number) => svg`<circle cx=${x} cy=${y} r="3.2" fill="#13274c" stroke="#f5cd6b" stroke-width="2"/>`;
function chip(x: number, y: number, w: number, h: number, label: string, pins: number, square = false) {
  const legs = (count: number, height: number, width: number) => repeat(count, i => svg`
    <g transform=${'translate(0 ' + (height / (count + 1) * (i + 1)) + ')'}>
      <path d=${'M-7 1H' + (width+5)} stroke="#12285a" stroke-width="3"/>
      <path d=${'M-7 0H' + (width+5)} stroke="#cfd4d6" stroke-width="2.5"/>
    </g>`);
  const inner = w/2;
  return svg`<g transform=${'translate(' + x + ' ' + y + ')'}>
    ${legs(pins,h,w)}
    ${square ? svg`<g transform=${'translate(' + w + ' 0) rotate(90)'}>${legs(pins,w,h)}</g>` : null}
    <rect width=${w+2} height=${h+2} rx="3" x="1" y="-3" fill="#050c1d" stroke="#101a28"/>
    <rect width=${w} height=${h} rx="3" fill="url(#plastic)" stroke="#697585" stroke-width=".9"/>
    <rect width=${w-6} height=${h-6} rx="1.4" x="3" y="3" stroke="#050917" stroke-opacity=".65" fill="none"/>
    <circle cx="8" cy="8" r="2" fill="#0b1323" stroke="#576170" stroke-width=".5"/>
    <text x=${inner} y=${h/2 + 1} fill="#e5eae6" text-anchor="middle" font-size=${square ? 14 : 8} font-weight="650">${label}</text>
    <text x=${inner} y=${h/2 + 11} fill="#afb5b7" text-anchor="middle" font-size="5.5" letter-spacing="1">${square ? 'DMG · 01' : '8K × 8'}</text>
  </g>`;
}

const definitions = svg`<defs>
  <linearGradient id="facade" x1=".12" y1=".04" x2=".7" y2="1">
    <stop stop-color="#fffefa"/><stop offset=".4" stop-color="#eeede8"/><stop offset="1" stop-color="#c3c6cd"/>
  </linearGradient>
  <linearGradient id="wall" x1=".9" x2=".12" y1=".08" y2=".54">
    <stop stop-color="#b4baca"/><stop offset=".1" stop-color="#838999"/><stop offset=".72" stop-color="#a8aebe"/><stop offset="1" stop-color="#767c8c"/>
  </linearGradient>
  <linearGradient id="plastic" x2=".77" y2="1">
    <stop stop-color="#455166"/><stop offset=".5" stop-color="#283348"/><stop offset="1" stop-color="#121c2f"/>
  </linearGradient>
  <linearGradient id="bezel" x2=".92" y2=".4">
    <stop stop-color="#3d485b"/><stop offset=".47" stop-color="#444d60"/><stop offset=".48" stop-color="#374154"/><stop offset="1" stop-color="#222e41"/>
  </linearGradient>
  <linearGradient id="fr4" x1=".2" y1="0" x2=".9" y2=".55">
    <stop stop-color="#3968ed"/><stop offset="1" stop-color="#183fbd"/>
  </linearGradient>
  <linearGradient id="gold" x2="0" y2="1">
    <stop stop-color="#ffd683"/><stop offset=".6" stop-color="#f9b74b"/><stop offset="1" stop-color="#b87420"/>
  </linearGradient>
  <pattern id="vias" width="10" height="10" patternUnits="userSpaceOnUse">
    <circle cx="3" cy="3" r="1.16" fill="#172c6c" stroke="#84aafb" stroke-width=".8"/>
  </pattern>
  <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
    <circle cx="1" cy="1" r=".9" fill="#929aa7" opacity=".6"/>
  </pattern>
  <radialGradient id="fade"><stop offset=".53" stop-color="white"/><stop offset="1"/></radialGradient>
  <mask id="grid-fade"><ellipse cx="350" cy="274" rx="438" ry="342" fill="url(#fade)"/></mask>
  <filter id="soft" x="-40%" width="180%" y="-120%" height="340%"><feGaussianBlur stdDeviation="15"/></filter>
  <filter id="shade" x="-30%" width="170%" y="-36%" height="178%">
    <feDropShadow dx="9" dy="13" stdDeviation="10" flood-color="#101e3e" flood-opacity=".26"/>
  </filter>
</defs>`;

const back = svg`<g transform=${projection} stroke-linejoin="round">
  <path d=${shell} transform="translate(18 -10)" fill="url(#wall)" stroke="#2a374d" stroke-width="2"/>
  <path d="M2 11 17 -6Q21 -10 31 -10H248L232 4H10Z" fill="#e9e9e6" stroke="#38425b"/>
  <path d="M244 -9Q261 -8 261 4V313C261 353 233 379 202 385L181 381L238 316 235 2Z" fill="url(#wall)" stroke="#38425b"/>
  <path d=${shell} fill="#d3d6df" stroke="#485367" stroke-width="1.8"/>
  <path d="M8 180 8 14Q8 8 15 8H227Q235 8 235 16V325Q235 381 175 381H16Q8 381 8 373Z"
    fill="#989fb0" stroke="#68748b" stroke-width="2"/>
  <path d="M15 374V18H235M25 196H230M51 207V322M79 207V322M107 207V322M135 207V322M163 207V322M191 207V322M219 207V322"
    fill="none" stroke="#646e83" stroke-width="5"/>
  <path d="M12 374V16H233M25 194H230M49 207V322M77 207V322M105 207V322M133 207V322M161 207V322M189 207V322M217 207V322"
    fill="none" stroke="#dce0e5" stroke-width="3"/>
  <path d="M43 23H202V148H43Z" fill="#242e44" stroke="#657083" stroke-width="3"/>
  <path d="M53 40H192V131H53Z" fill="#495469"/>
  <path d="M38 143H210V176H38Z" fill="#1c2638" stroke="#0f1728"/>
  ${repeat(31,i => svg`<rect x=${48+i*5} y="147" width="3" height="25" fill="url(#gold)"/>`)}
  ${repeat(6,i => svg`<path d=${'M249 ' + (203+i*7) + 'l8 -4'} stroke="#404b65" stroke-width="3" stroke-linecap="round"/>`)}
  <rect x="247" y="68" width="11" height="32" fill="#202c45" rx="2"/>
  <rect x="249" y="74" width="6" height="18" fill="#081123" rx="1"/>
  ${[[23,31],[217,31],[217,184],[22,184],[26,358],[191,351]].map(([x,y]) => svg`<g>
    <circle cx=${x} cy=${y} r="10" fill="#939cb2" stroke="#515d74"/><circle cx=${x-3} cy=${y+2} r="8.4" fill="#c4cad8" stroke="#e0e2e2"/>
    ${screw(x-3,y+2)}
  </g>`)}
</g>`;

const pcb = svg`<g transform=${projection} stroke-linejoin="round">
  <path d=${board} transform="translate(4 -2)" fill="#102967" stroke="#101c50" stroke-width="1.5"/>
  <path d=${board} fill="url(#fr4)" stroke="#133680" stroke-width="1.5"/>
  <path d="M12 19H227V322Q227 373 170 373H14V228" fill="none" stroke="#6084f1" stroke-width="1.3"/>
  <g fill="none" stroke-linecap="round" stroke="#8baeff" stroke-width="1.3">
    ${repeat(15,i => svg`<path d=${'M' + (68+5*i) + ' 39v' + (53-2*i) + 'l' + (41-2*i) + ' ' + (41-2*i) + 'v48'}/>`)}
    ${repeat(10,i => svg`<path d=${'M' + (132+6*i) + ' 164v' + (20+i*4) + 'l-15 15v' + (36-i*3) + 'l18 18v45'}/>`)}
    ${repeat(8,i => svg`<path d=${'M178 ' + (79+i*7) + 'h' + (39-i*3.7) + 'l7 7V' + (183+i*6) + 'l-14 14v45'}/>`)}
    ${repeat(8,i => svg`<path d=${'M' + (202-i*4) + ' 292v' + (43-i*4) + 'l-22 22h-53'}/>`)}
    <path d="M32 345H62L90 317V254L122 222M16 334H57L83 308V236L98 221H19M64 60H25V171L60 206H91"/>
  </g>
  <path d="M25 40H211V18H25Z" fill="#122e82" stroke="#071d58"/>
  ${repeat(32,i => svg`<rect x=${30+i*5.6} y="16" width="4" height="20" fill="url(#gold)" rx=".8"/>`)}
  <path d="M15 48H84V191H15ZM111 315H146V361H111ZM186 203H219V239H186Z" fill="url(#vias)"/>
  <g fill="#f2f6ff" font-size="6.5" letter-spacing=".6">
    <text x="119" y="68">U1</text><text x="117" y="219">U2</text>
    <text x="171" y="219">U3</text><text x="116" y="296">VRAM</text><text x="170" y="296">WRAM</text>
    <text x="112" y="190">CIRCT</text><text x="157" y="190">REV.01</text>
  </g>
  <g id="cpu-package">${chip(111,81,92,92,'SM83',16,true)}</g>
  ${chip(112,231,39,54,'VRAM',10)}${chip(171,231,39,54,'WRAM',10)}
  ${chip(42,98,42,42,'U4',7)}
  <g fill="#ffca58">
    ${repeat(8,i => svg`<g transform=${'translate(' + (111+i*14) + ' 202)'}>
      <rect width="10" height="6" rx="1"/><rect width="6" x="2" height="6" fill="#1a2841"/>
    </g>`)}
    ${repeat(5,i => svg`<circle r="3" cx=${124+i*11} cy="361"/>`)}
    <circle cx="150" cy="326" r="11"/><circle cx="193" cy="310" r="11"/>
  </g>
  ${hole(23,29)}${hole(219,30)}${hole(218,187)}${hole(187,348)}${hole(25,360)}
  <g transform="translate(63 277)" fill="#1a3578" stroke="#e5b15f" stroke-width="2">
    ${repeat(4,i => svg`<rect x="-8" y="12" rx="7" width="16" height="16" transform=${'rotate(' + (i * 90) + ')'}/>`)}
  </g>
</g>`;

const face = svg`<g transform=${projection}>
  <path d=${shell} transform="translate(12 -7)" fill="url(#wall)" stroke="#28334a" stroke-width="1.6"/>
  <path d="M3 6L15 -4Q18 -7 28 -7H244Q251 -7 254 4L238 17H0Z" fill="#f7f7f5" stroke="#444e66" stroke-width="1.2"/>
  <path d="M231 0 245 -7Q255 -6 255 7V320Q255 367 205 386L189 384L237 319Z" fill="url(#wall)" stroke="#344059"/>
  <path d=${shell} fill="url(#facade)" stroke="#344059" stroke-width="1.7"/>
  <path d="M3 373V15Q3 3 15 3H226M6 27H238" fill="none" stroke="#fff" stroke-width="3"/>
  <path d="M0 24H243L255 18M22 0V24M221 0V24" fill="none" stroke="#9199a9" stroke-width="1.2"/>
  <rect x="32" y="-4" width="33" height="5" fill="#929aa8" stroke="#434b61" rx="2"/>
  <rect x="49" y="-6" width="16" height="5" fill="#343d52" rx="1"/>
  <rect x="32" y="7" width="56" height="10" fill="#d6d6d6" rx="5" stroke="#b6b8bd" stroke-width=".6"/>
  <text x="39" y="14.1" fill="#6a7486" font-size="6" letter-spacing=".75">OFF / ON</text>
  ${repeat(4,i => svg`<path d=${'M' + (40+i*6) + ' 360v16'} stroke="#adb3c1" stroke-width="2" stroke-linecap="round"/>`)}
  <path d="M23 36H220Q229 36 229 45V178Q229 211 198 211H23Q14 211 14 202V45Q14 36 23 36Z" fill="url(#bezel)" stroke="#101b30" stroke-width="1.5"/>
  <path d="M20 205V46Q20 41 24 41H219" stroke="#687387" fill="none" stroke-width="1.1"/>
  <path d="M42 45H105M182 45H208" stroke="#9bb1e7" stroke-width="1.4"/>
  <text x="110" y="47" fill="#f0f1f8" font-size="5.6" letter-spacing=".6">DOT MATRIX LCD</text>
  <rect x="38" y="50" width="168" height="152" fill="#11192a" rx="5" stroke="#626c7f"/>
  <circle cx="28" cy="101" r="3.7" fill="#330f16"/>
  <circle cx="27.5" cy="100.5" r="2.8" fill="#ff553d"/>
  <circle cx="26.8" cy="99.6" r="1" fill="#ffe0c4"/>
  <text x="20" y="111" font-size="4.5" fill="#f4f5f8">POWER</text>
  <text x="17" y="229" font-family="Geist,sans-serif" fill="#2c3972" font-weight="810" letter-spacing="-.3" font-size="13">CIRCT</text>
  <text x="59" y="229" fill="#35458d" font-size="9" letter-spacing="1.5">DMG–01</text>
  <circle cx="55" cy="282" r="46" fill="#f7f6f3" fill-opacity=".8" stroke="#fefdfc"/>
  <circle cx="55" cy="281" r="46" fill="#bcc0ca" fill-opacity=".46" stroke="#afb4be"/>
  <g transform="translate(183 277) rotate(-25)">
    <rect x="-49" y="-24" width="98" height="48" rx="24" fill="#f6f8f9"/>
    <rect x="-49" y="-26" width="98" height="48" rx="24" fill="#afb5c5" stroke="#8c94a7"/>
    <text x="-22" y="35" text-anchor="middle" font-size="10" fill="#29357a" font-weight="700">B</text>
    <text x="22" y="35" text-anchor="middle" font-size="10" fill="#29357a" font-weight="700">A</text>
  </g>
  <g transform="translate(171 337) rotate(-27)" stroke-linecap="round">
    ${repeat(6,i => svg`<g transform=${'translate(' + i*10 + ' 0)'}>
      <path d="M0 0V35" stroke="#eef0f4" stroke-width="6"/>
      <path d="M0 -1V34" stroke="#7b8499" stroke-width="5"/>
      <path d="M0 1V25" stroke="#354058" stroke-width="3.7"/>
    </g>`)}
  </g>
</g>`;

export const assembly = svg`<svg class="board-art" aria-hidden="true" viewBox="0 0 700 542" font-family="Geist Mono,monospace">
  ${definitions}
  <rect width="700" height="542" fill="url(#dots)" mask="url(#grid-fade)"/>
  <g stroke="#728097" stroke-opacity=".56" fill="none" stroke-width="1.2">
    <path d="M33 41h16M41 33v16M655 41h16M663 33v16M33 492h16M41 484v16M655 492h16M663 484v16"/>
    <path d="m61 114 331-105M307 171 642 65M44 476l329-108M255 530l369-125" stroke-dasharray="4 6"/>
  </g>
  <ellipse cx="310" cy="451" rx="227" ry="33" fill="#253d64" opacity=".17" filter="url(#soft)" transform="rotate(-7 310 451)"/>
  <g class="back" filter="url(#shade)">${back}</g>
  <g class="pcb" filter="url(#shade)">${pcb}</g>
  <g class="face" filter="url(#shade)">${face}</g>
  <g class="leaders" stroke="#204cd5" stroke-width="1.45" fill="none">
    <path d="M135 176H85L55 146H10"/><circle cx="135" cy="176" r="4" fill="#fff"/>
    <path d="M429 226H497L555 168H684"/><circle cx="429" cy="226" r="4" fill="#fff"/>
    <path d="M366 343L389 366H495L515 386H672"/><circle cx="366" cy="343" r="4" fill="#fff"/>
  </g>
</svg>`;
