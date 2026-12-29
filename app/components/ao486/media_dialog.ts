import { html, render } from 'lit';
import { firmware, readMedia } from './media';
import type { BootMedia } from './pc';

declare const __CIRCT_DOS_MEDIA__: boolean;

export async function chooseBootMedia(request: typeof fetch): Promise<BootMedia | null> {
  let error = '';
  if (typeof __CIRCT_DOS_MEDIA__ !== 'undefined' && __CIRCT_DOS_MEDIA__) {
    try {
      return await readMedia(async file => {
        const response = await request('./assets/fixtures/ao486/' + file.name);
        if (!response.ok) throw new Error('Could not load ' + file.name);
        return new Uint8Array(await response.arrayBuffer());
      });
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  const dialog = document.createElement('dialog');
  dialog.id = 'dosMedia';
  dialog.setAttribute('aria-labelledby', 'dosTitle');
  document.body.append(dialog);
  let selected: BootMedia | null = null;
  async function load(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const button = form.querySelector('button[type=submit]')!;
    button.setAttribute('disabled', '');
    try {
      selected = await readMedia(async file => {
        const input = data.get(file.id);
        if (!(input instanceof File) || input.size !== file.size) throw new Error('Check the size of ' + file.name);
        return new Uint8Array(await input.arrayBuffer());
      });
      dialog.close();
    } catch (err) {
      form.querySelector('output')!.textContent = err instanceof Error ? err.message : String(err);
      button.removeAttribute('disabled');
    }
  }
  render(html`
    <form @submit=${load}>
      <h2 id="dosTitle">Boot MS-DOS on the AO486</h2>
      <p>Choose the two BIOS files and a 1.44 MB boot disk from <code>examples/ao486/software</code>.
        Your files stay in this tab. The floppy is read-only.</p>
      ${firmware.map(file => html`
        <label>${file.id === 'disk' ? 'bin' : 'rom'}/${file.name}
          <input type="file" name=${file.id} required accept=${file.id === 'disk' ? '.img,.ima' : '.rom,.bin'}>
        </label>`)}
      <output role="alert">${error}</output>
      <div>
        <button type="button" @click=${() => dialog.close()}>Cancel</button>
        <button type="submit" class="primary">Boot from floppy</button>
      </div>
    </form>`, dialog);
  await new Promise<void>(resolve => {
    dialog.addEventListener('close', () => resolve(), { once: true });
    dialog.showModal();
  });
  dialog.remove();
  return selected;
}
