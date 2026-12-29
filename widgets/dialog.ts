/** A tall frame can extend well above or below the screen. Its intersection
 * with the top-level viewport is available even in cross-origin articles. */
export function showWidgetDialog(dialog: HTMLDialogElement) {
  if (window.top === window) {
    dialog.showModal();
    return;
  }
  const widget = document.getElementById('widget')!;
  const anchor = document.activeElement?.getBoundingClientRect().top ?? 8;
  dialog.style.marginBlock = '0';
  dialog.style.top = Math.max(8, Math.min(anchor - 20, innerHeight - 288)) + 'px';
  dialog.showModal();
  const observer = new IntersectionObserver(([entry]) => {
    observer.disconnect();
    if (!dialog.open || !entry.isIntersecting) return;
    const { top, height } = entry.intersectionRect;
    // Leave the actions reachable even when the article clips the frame.
    dialog.style.setProperty('--dialog-room', Math.max(272, height - 24) + 'px');
    const size = dialog.getBoundingClientRect().height;
    const y = top + Math.max(8, (height - size) / 2);
    dialog.style.top = Math.max(8, Math.min(y, innerHeight - size - 8)) + 'px';
  });
  const place = () => { observer.disconnect(); observer.observe(widget); };
  place();
  window.addEventListener('resize', place);
  dialog.addEventListener('close', () => {
    observer.disconnect();
    window.removeEventListener('resize', place);
    dialog.style.removeProperty('--dialog-room');
    dialog.style.removeProperty('top');
    dialog.style.removeProperty('margin-block');
  }, { once: true });
}
