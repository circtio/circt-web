import { html, nothing, render } from 'lit';
import type { ShellDomRefs } from '../../../types/dom';
import type { ListenerGroup } from '../../../types/services';
import { COMPACT_WORKSPACE, SIDEBAR_COLLAPSED_KEY } from '../config/constants';
import { projects, recentProjects, searchProjects, type Project } from '../lib/projects';

type ProjectActions = {
  collapsed(): boolean;
  setCollapsed(value: boolean): void;
  select(id: string, current: string): Promise<void>;
  loaded(id: string): void;
};
const RECENT_KEY = 'circt.recentProjects.v1';
const iconPaths = {
  monitor: 'M3 4h18v13H3zM12 17v3M8 20h8',
  chip: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  game: 'M9 6h6Q20 4 21 12l1 5q0 5-5 1l-2-2H9l-2 2q-5 4-5-1l1-5Q4 4 9 6M6 11h4M8 9v4m7-2h.4m2-2h.4',
  code: 'M8 6l-6 6 6 6m8-12 6 6-6 6M14 4l-4 16',
  wave: 'M2 17h5V7h9v10h6',
  calc: 'M6 2h12v20H6zM9 6h6M9 11h.5m5 0h.5M9 16h.5m5 0h.5'
};

function icon(id: string) {
  if (['atari2600', 'gameboy', 'amiga', 'psx', 'snes'].includes(id)) return iconPaths.game;
  if (['apollo', 'apple2', 'pdp1', 'pdp11', 'cray1', 'ao486', 'riscv_linux', 'altair8800'].includes(id)) return iconPaths.monitor;
  if (id === 'generic') return iconPaths.code;
  if (id === 'hp35') return iconPaths.calc;
  if (id === 'ym2151') return iconPaths.wave;
  return iconPaths.chip;
}

function highlight(text: string, query: string) {
  const start = text.toLowerCase().indexOf(query.toLowerCase());
  if (!query || start < 0) return text;
  const end = start + query.length;
  return html`${text.slice(0, start)}<mark>${text.slice(start, end)}</mark>${text.slice(end)}`;
}

function readRecent() {
  try { return JSON.parse(sessionStorage.getItem(RECENT_KEY) ?? '[]'); }
  catch { return []; }
}

// Use the committed runner as the "now loaded" row. Search and arrow keys
// change only the candidate, even when the two rows are in different groups.
function bindPicker(dom: ShellDomRefs, listeners: ListenerGroup, actions: ProjectActions, choose: (item: Project) => void) {
  const input = dom.projectSearch!;
  const list = dom.projectList!;
  const clear = dom.clearProjectSearch!;
  const hint = list.ownerDocument.getElementById('searchShortcut')!;
  const notice = dom.projectNotice!;
  let current = '';
  let recent: string[] = [];
  let active = -1;
  let options: Project[] = [];

  function setActive(index: number) {
    active = index;
    const rows = list.querySelectorAll<HTMLElement>('[role="option"]');
    rows.forEach((row, i) => {
      row.classList.toggle('candidate', i === index);
      row.setAttribute('aria-selected', String(index < 0 ? options[i].id === current : i === index));
    });
    if (rows[index]) {
      input.setAttribute('aria-activedescendant', rows[index].id);
      rows[index].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function draw() {
    const query = input.value.trim();
    const group = (title: string, items: Project[]) => html`
      <div role="group" aria-label=${title}>
        <h3 aria-hidden="true">${title}${title === 'Recent' ? nothing : html`<span>${items.length}</span>`}</h3>
        ${items.map(p => html`
          <button role="option" type="button" tabindex="-1" id=${'project-option-' + p.id}
            title=${p.label} aria-current=${current === p.id ? 'page' : nothing} @click=${() => choose(p)}>
            <svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d=${icon(p.id)} /></svg>
            <span>${highlight(p.name, query)}
              ${query && p.detail ? html`<small>${highlight(p.detail, query)}</small>` : nothing}
            </span>
          </button>`)}
      </div>`;
    clear.hidden = !query;
    hint.hidden = !!query;
    if (query) {
      options = searchProjects(query);
      render(options.length ? group('Results', options) : nothing, list);
    } else {
      const latest = recent.map(id => projects.find(p => p.id === id)!);
      const more = projects.filter(p => !recent.includes(p.id));
      options = [...latest, ...more];
      render(html`${latest.length ? group('Recent', latest) : nothing}${group(latest.length ? 'More projects' : 'All projects', more)}`, list);
    }
    input.setAttribute('aria-expanded', String(!!options.length));
    list.hidden = options.length === 0;
    notice.classList.toggle('summary', options.length > 0);
    notice.hidden = !query;
    notice.textContent = options.length
      ? options.length + (options.length === 1 ? ' matching project' : ' matching projects')
      : 'No projects found. Try a different name, model number or demo.';
    list.scrollTop = 0;
    setActive(query && options.length ? 0 : -1);
  }

  function reset() {
    input.value = '';
    draw();
  }

  function loaded(id: string) {
    const project = projects.find(p => p.id === id);
    if (!project) return;
    dom.currentProjectName!.textContent = project.name;
    dom.currentProjectName!.dataset.runner = id;
    actions.loaded(id);
    if (id === current) return;
    current = id;
    recent = recentProjects(current, recent.length ? recent : readRecent());
    try { sessionStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* Storage is optional. */ }
    reset();
  }
  listeners.on(dom.appShell, 'project-loaded', event => loaded((event as CustomEvent<string>).detail));
  const initial = dom.appShell!.querySelector<HTMLElement>('#ioTab')?.dataset.runner;
  if (initial) loaded(initial);
  else { dom.currentProjectName!.textContent = 'Choose project'; draw(); }
  listeners.on(clear, 'click', () => { reset(); input.focus(); });
  listeners.on(input, 'input', draw);
  listeners.on(input, 'keydown', event => {
    const e = event as KeyboardEvent;
    if (e.isComposing || list.inert) return;
    if (e.key === 'Enter' && options[active]) {
      e.preventDefault();
      choose(options[active]);
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
      e.preventDefault();
      const delta = e.key === 'ArrowUp' ? -1 : 1;
      setActive(active === -1 ? delta < 0 ? options.length - 1 : 0 : (active + delta + options.length) % options.length);
    }
  });
  return { current: () => current, reset, blur() { setActive(-1); input.blur(); } };
}

export function bindProjectSidebar(dom: ShellDomRefs, listeners: ListenerGroup, actions: ProjectActions) {
  if (!dom.workspaceSidebar) return;
  const sidebar = dom.workspaceSidebar;
  const shell = dom.appShell!;
  const input = dom.projectSearch!;
  const gear = dom.settingsToggleBtn!;
  const compact = window.matchMedia(COMPACT_WORKSPACE);
  const touch = window.matchMedia('(pointer: coarse)');
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  document.getElementById('searchShortcut')!.textContent = mod + 'K';
  document.getElementById('settingsShortcut')!.textContent = mod + ',';
  gear.title = 'Settings (' + mod + ',)';
  dom.currentProjectBtn!.title = 'Search projects (' + mod + 'K)';
  for (const button of [gear, dom.closeProjectsBtn!, dom.projectSettingsBtn!]) button.disabled = false;
  const settingsOpen = () => !actions.collapsed() && !dom.controlsPanel!.hidden;
  let origin = { collapsed: false, trigger: gear as HTMLElement };

  function panel(which: 'projects' | 'settings' | 'closed') {
    const settings = which === 'settings';
    dom.controlsPanel!.hidden = dom.backToProjectsBtn!.hidden = !settings;
    dom.projectsPanel!.hidden = settings;
    actions.setCollapsed(which === 'closed');
  }

  function openProjects(keyboard = false) {
    panel('projects');
    if (!keyboard && compact.matches && touch.matches) dom.closeProjectsBtn!.focus();
    else { input.focus(); input.select(); }
  }
  function closeAll() {
    const target = settingsOpen() ? gear : dom.sidebarToggleBtn;
    panel('closed');
    target?.focus();
  }
  function openSettings(trigger: HTMLElement) {
    if (!settingsOpen()) origin = { collapsed: actions.collapsed(), trigger };
    panel('settings');
    dom.controlsPanel!.scrollTop = 0;
    dom.closeSettingsBtn!.focus();
  }
  function closeSettings() {
    panel(origin.collapsed ? 'closed' : 'projects');
    const { trigger } = origin;
    const visible = trigger.getClientRects().length && !trigger.closest('[inert]');
    (visible ? trigger : compact.matches && !origin.collapsed ? dom.projectSettingsBtn! : gear).focus({ preventScroll: true });
  }
  function toggleSettings(trigger: HTMLElement) {
    if (settingsOpen()) closeSettings();
    else openSettings(trigger);
  }

  const picker = bindPicker(dom, listeners, actions, async project => {
    if (input.disabled) return;
    picker.reset();
    input.blur();
    if (compact.matches) closeAll();
    await actions.select(project.id, picker.current());
    if (picker.current() !== project.id) {
      dom.projectNotice!.classList.remove('summary');
      dom.projectNotice!.textContent = 'Could not load ' + project.name + '. Retry in Settings or choose a different project.';
      dom.projectNotice!.hidden = false;
    } else if (project.id === 'generic' && !shell.inert) {
      openSettings(compact.matches ? gear : dom.projectSettingsBtn!);
      const editor = document.getElementById('irSourceSection');
      if (editor?.classList.contains('is-collapsed')) editor.querySelector<HTMLButtonElement>('.panel-collapse-btn')?.click();
      editor?.scrollIntoView({ block: 'nearest' });
    }
  });
  listeners.on(dom.sidebarToggleBtn, 'click', () => openProjects());
  listeners.on(dom.currentProjectBtn, 'click', () => openProjects());
  listeners.on(dom.closeProjectsBtn, 'click', closeAll);
  listeners.on(dom.settingsBackdrop, 'click', closeAll);
  listeners.on(dom.openHardwareArchiveBtn, 'click', () => { if (compact.matches) closeAll(); });
  listeners.on(gear, 'click', () => toggleSettings(gear));
  listeners.on(dom.projectSettingsBtn, 'click', () => openSettings(dom.projectSettingsBtn!));
  listeners.on(dom.closeSettingsBtn, 'click', closeSettings);
  listeners.on(dom.backToProjectsBtn, 'click', () => openProjects());
  listeners.on(dom.traceSettingsBtn, 'click', () => openSettings(dom.traceSettingsBtn!));
  listeners.on(compact, 'change', () => {
    let collapsed = compact.matches;
    if (!collapsed) {
      try { collapsed = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'; } catch { /* Desktop default. */ }
    }
    panel(collapsed ? 'closed' : 'projects');
  });
  listeners.on(document, 'keydown', event => {
    const e = event as KeyboardEvent;
    if (e.defaultPrevented || e.isComposing || shell.inert || shell.hidden ||
        shell.classList.contains('presenting') || document.querySelector('dialog[open]')) return;
    if (e.key === 'Tab' && compact.matches && !actions.collapsed()) {
      const stops = [...sidebar.querySelectorAll<HTMLElement>('a[href], button:enabled, input:enabled, select:enabled, textarea:enabled')]
        .filter(n => n.tabIndex >= 0 && !!n.getClientRects().length);
      const first = stops[0], last = stops.at(-1);
      if (e.target === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
      return;
    }
    if (e.key === 'Escape' && !actions.collapsed()) {
      if (settingsOpen()) closeSettings();
      else if (e.target === input && input.value) { picker.reset(); input.focus(); }
      else if (compact.matches) closeAll();
      else if (e.target === input) picker.blur();
      else return;
      e.preventDefault();
      return;
    }
    if (e.altKey || e.shiftKey || input.disabled) return;
    const target = e.target;
    // The target may be retargeted to a custom element outside an editor's shadow root.
    if (target !== input && e.composedPath().some(node => node instanceof HTMLElement &&
      (node.isContentEditable || node.matches('input, textarea, select, [role=textbox], #terminalPanel')))) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === ',') {
      e.preventDefault();
      if (!e.repeat) toggleSettings(target instanceof HTMLElement && target !== document.body ? target : gear);
    } else if ((mod && e.key.toLowerCase() === 'k') || (!mod && e.key === '/' && target !== input)) {
      e.preventDefault();
      openProjects(true);
    }
  });
  if (!location.hash.startsWith('#archive') && new URLSearchParams(location.search).get('panel') === 'settings') {
    openSettings(gear);
  }
}
