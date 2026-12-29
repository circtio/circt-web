import { renderCircuit, type CircuitDiagram, type GateKind } from '@circt/visualizer';
import { html, nothing } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import type { Sample } from './protocol';
import { icon } from './icons';

const adder: CircuitDiagram = {
  title: 'Full adder', width: 636, height: 290,
  gates: [
    { kind: 'xor', x: 193, y: 67, output: 'propagate_bit', inputs: ['a', 'b'] },
    { kind: 'and', x: 193, y: 173, output: 'generate_bit', inputs: ['a', 'b'] },
    { kind: 'xor', x: 356, y: 67, output: 'sum', inputs: ['propagate_bit', 'cin'] },
    { kind: 'and', x: 356, y: 229, output: 'carry_in_bit', inputs: ['propagate_bit', 'cin'] },
    { kind: 'or', x: 478, y: 200, output: 'cout', inputs: ['generate_bit', 'carry_in_bit'] }
  ],
  nets: [
    { name: 'a', paths: [[[69,55],[157,55]], [[122,55],[122,161],[157,161]]], junctions: [[122,55]] },
    { name: 'b', paths: [[[69,145],[141,145],[141,79],[157,79]], [[95,145],[95,185],[157,185]]], junctions: [[95,145]] },
    { name: 'generate_bit', paths: [[[229,173],[408,173],[408,188],[442,188]]] },
    { name: 'propagate_bit', paths: [[[229,67],[267,67],[267,55],[320,55]], [[267,67],[267,217],[320,217]]], junctions: [[267,67]] },
    { name: 'cin', paths: [[[69,241],[320,241]], [[296,241],[296,79],[320,79]]], junctions: [[296,241]] },
    { name: 'carry_in_bit', paths: [[[392,229],[413,229],[413,212],[442,212]]], probePoint: [427,212] },
    { name: 'sum', paths: [[[392,67],[582,67]]] },
    { name: 'cout', paths: [[[514,200],[582,200]]] }
  ]
};

// Narrow drawings use a taller circuit with the same physical gates and
// enough room between inputs for separate finger targets.
const compactAdder: CircuitDiagram = {
  title: 'Full adder', width: 462, height: 320,
  gates: [
    { kind: 'xor', x: 140, y: 65, output: 'propagate_bit', inputs: ['a', 'b'] },
    { kind: 'and', x: 140, y: 193, output: 'generate_bit', inputs: ['a', 'b'] },
    { kind: 'xor', x: 262, y: 65, output: 'sum', inputs: ['propagate_bit', 'cin'] },
    { kind: 'and', x: 262, y: 255, output: 'carry_in_bit', inputs: ['propagate_bit', 'cin'] },
    { kind: 'or', x: 346, y: 185, output: 'cout', inputs: ['generate_bit', 'carry_in_bit'] }
  ],
  nets: [
    { name: 'a', paths: [[[55,53],[104,53]], [[84,53],[84,181],[104,181]]], junctions: [[84,53]] },
    { name: 'b', paths: [[[55,152],[96,152],[96,77],[104,77]], [[70,152],[70,205],[104,205]]], junctions: [[70,152]] },
    { name: 'generate_bit', paths: [[[176,193],[241,193],[241,173],[310,173]]], probePoint: [274,173] },
    { name: 'propagate_bit', paths: [[[176,65],[190,65],[190,53],[226,53]], [[190,65],[190,243],[226,243]]], junctions: [[190,65]] },
    { name: 'cin', paths: [[[55,267],[226,267]], [[208,267],[208,77],[226,77]]], junctions: [[208,267]] },
    { name: 'carry_in_bit', paths: [[[298,255],[304,255],[304,197],[310,197]]], probePoint: [304,226] },
    { name: 'sum', paths: [[[298,65],[429,65]]] },
    { name: 'cout', paths: [[[382,185],[429,185]]], probePoint: [396,185] }
  ]
};

const gates = ['and', 'or', 'xor', 'not', 'nand', 'nor'] as const;
export type Gate = typeof gates[number];
export function isGate(value: unknown): value is Gate {
  return gates.some(kind => value === kind);
}

function gateDiagram(kind: GateKind): CircuitDiagram {
  const unary = kind === 'not';
  const scene: CircuitDiagram = {
    width: 300, height: 166, title: kind.toUpperCase(),
    gates: [{ kind, x: 152, y: 83, output: kind + '_out', inputs: unary ? ['a'] : ['a','b'] }],
    nets: unary ? [
      { name: 'a', paths: [[[42,83],[116,83]]] },
      { name: 'not_out', paths: [[[188,83],[260,83]]] }
    ] : [
      { name: 'a', paths: [[[42,48],[90,48],[90,71],[116,71]]] },
      { name: 'b', paths: [[[42,118],[90,118],[90,95],[116,95]]] },
      { name: kind + '_out', paths: [[[188,83],[260,83]]] }
    ]
  };
  return scene;
}

const labels: Record<string, string> = { a: 'A', b: 'B', cin: 'Cin', sum: 'Sum', cout: 'Cout' };
const names: Record<string, string> = {
  a: 'A', b: 'B', cin: 'Carry in', sum: 'Sum', cout: 'Carry out',
  propagate_bit: 'Propagate', generate_bit: 'Generate', carry_in_bit: 'Propagated carry'
};

interface Options {
  isAdder: boolean;
  compact: boolean;
  pins: Sample['pins'];
  rows: Sample[];
  gate: Gate;
  table: boolean;
  probe?: string;
  setProbe: (value?: string) => void;
  setInputs: (a: number, b: number, cin?: number) => void;
  setGate: (gate: Gate) => void;
}

export function logicView({ isAdder, compact, pins, rows, gate, table, setInputs, setGate, probe, setProbe }: Options) {
  const unary = gate === 'not' && !isAdder;
  const scene = isAdder ? (compact ? compactAdder : adder) : gateDiagram(gate);
  const inputs = isAdder ? ['a', 'b', 'cin'] : unary ? ['a'] : ['a', 'b'];
  const outputs = isAdder ? ['sum', 'cout'] : [gate + '_out'];
  const position = (x: number, y: number) => `left:${x / scene.width * 100}%;top:${y / scene.height * 100}%`;
  function input(name: string, x: number, y: number) {
    const toggle = () => setInputs(name === 'a' ? 1 - pins.a : pins.a, name === 'b' ? 1 - pins.b : pins.b,
      name === 'cin' ? 1 - pins.cin : pins.cin);
    return html`<button type="button" class="switch" style=${position(x,y)} aria-label=${names[name]}
      data-pin=${name} aria-pressed=${String(!!pins[name])} @click=${toggle}>
      <span class="pin-name">${labels[name]}</span><span class="track">${pins[name]}</span></button>`;
  }
  function lamp(name: string, x: number, y: number) {
    return html`<div class="lamp" style=${position(x,y)} data-level=${pins[name]}>
      <span class="pin-name">${labels[name] || 'Y'}</span>
      <output data-pin=${name} aria-label=${names[name] || 'Y'}>${pins[name]}</output></div>`;
  }
  function truthTable() {
    return html`<table aria-label="Truth table">
      <thead><tr>${[...inputs, ...outputs].map(key => html`<th scope="col">${labels[key] || 'Y'}</th>`)}</tr></thead>
      <tbody>${rows.filter(({ pins: p }) => !unary || !p.b).map(({ pins: p }) => {
        const active = inputs.every(key => p[key] === pins[key]);
        const select = () => setInputs(p.a, p.b, p.cin);
        const label = inputs.map(k => names[k] + ' ' + p[k]).join(', ');
        return html`<tr ?data-selected=${active} @click=${select}>
          ${inputs.map((key, i) => html`<td>${i ? p[key] : html`<button aria-label=${'Set ' + label}
            aria-pressed=${String(active)}>${p[key]}</button>`}</td>`)}
          ${outputs.map(key => html`<td class="answer">${p[key]}</td>`)}
        </tr>`;
      })}</tbody>
    </table>`;
  }

  // Keep the buttons outside the SVG. Replacing a signal drawing on every
  // new sample must not move focus away from the selected gate or switch.
  const selected = isAdder && !table ? scene.gates.find(g => g.output === probe) : undefined;
  const equation = (kind: GateKind, inputs: readonly string[], output: string) =>
    inputs.map(name => pins[name]).join(' ' + kind.toUpperCase() + ' ') + ' = ' + pins[output];
  const drawing = html`<div class="diagram" role="region" aria-label="Schematic">
    ${unsafeHTML(renderCircuit(scene, pins, { probe }))}
    ${isAdder && compact ? html`
      ${input('a',32,53)}${input('b',32,152)}${input('cin',32,267)}
      ${lamp('sum',429,65)}${lamp('cout',429,185)}` : isAdder ? html`
      ${input('a',40,55)}${input('b',40,145)}${input('cin',40,241)}
      ${lamp('sum',587,67)}${lamp('cout',587,200)}`
      : html`${input('a',28,unary ? 83 : 48)}${unary ? nothing : input('b',28,118)}
        ${lamp(gate + '_out',266,83)}`}
    ${isAdder ? scene.gates.map(({ kind, x, y, inputs = [], output }) => html`
      <button type="button" class="probe" style=${position(x,y) + ';width:' + 7200 / scene.width + '%'}
        data-output=${output} aria-pressed=${String(output === probe)}
        title=${names[output] + ' · ' + inputs.map(key => names[key]).join(' ' + kind.toUpperCase() + ' ')}
        aria-label=${'Probe ' + names[output] + ', ' + equation(kind, inputs, output)}
        @click=${() => setProbe(output === probe ? undefined : output)}></button>`) : nothing}
  </div>`;

  if (isAdder) return html`
    <div class="logic-main">${table ? truthTable() : drawing}</div>
    <footer class="adder-foot">
      ${selected ? html`<output class="readout"><span>${names[selected.output]}</span>
          ${equation(selected.kind, selected.inputs!, selected.output)}</output>`
        : html`<span>${icon('pointer')} ${table ? 'Choose an input row' : html`Toggle an input<em> or probe a gate</em>`}</span>`}
      <strong aria-label="Binary result">${pins.a} + ${pins.b} + ${pins.cin} = <b>${pins.cout}${pins.sum}<sub>2</sub></b></strong>
    </footer>`;
  return html`
    <div class="choices" role="group" aria-label="Gate">
      ${gates.map(kind => html`<button data-gate-choice=${kind} aria-pressed=${String(kind === gate)}
        @click=${() => setGate(kind)}>${kind.toUpperCase()}</button>`)}
    </div>
    <div class="gate-body">${drawing}${truthTable()}</div>`;
}
