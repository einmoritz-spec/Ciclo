import { hexToHsv, hsvToHex, isHexColor } from './18-weiche-farben.js';

/* ---------------------------------------------------
   FARBWÄHLER (weiches Design, Einstellungen -> Farbe -> Eigene Farbe wählen)
   Farbfeld, Farbton-Regler, Hex-Eingabe und Stern für Favoriten, wie in der
   Trainingsapp. Die App zeigt die Farbe schon beim Ziehen, gespeichert wird
   erst mit "Speichern".
--------------------------------------------------- */

/** @param {{
 *   hex: string,
 *   isFavorite: (hex: string) => boolean,
 *   onFavorite: (hex: string) => void,
 *   onPreview: (hex: string) => void,
 *   onClose: (hex: string|null) => void
 * }} options onClose bekommt die gewählte Farbe, null heißt abgebrochen */
export function openColorPicker({ hex, isFavorite, onFavorite, onPreview, onClose }){
  let { h, s, v } = hexToHsv(hex);
  const returnFocus = /** @type {HTMLElement|null} */ (document.activeElement);
  const backdrop = document.createElement('div');
  backdrop.className = 'pain-sheet-backdrop';
  backdrop.id = 'colorPickerBackdrop';
  backdrop.innerHTML = `
    <div class="pain-sheet color-picker" role="dialog" aria-modal="true" aria-label="Eigene Farbe wählen" tabindex="-1">
      <div class="color-picker-top">
        <span class="color-picker-preview" id="colorPickerPreview"></span>
        <input type="text" class="chip-add-input" id="colorPickerHex" maxlength="7" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Farbwert">
        <button type="button" class="color-picker-star" id="colorPickerFav" aria-label="Als Favorit speichern">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"></path></svg>
        </button>
      </div>
      <div class="color-picker-field" id="colorPickerField"><i></i></div>
      <div class="color-picker-hue" id="colorPickerHue" role="slider" tabindex="0" aria-label="Farbton" aria-valuemin="0" aria-valuemax="360"><i></i></div>
      <div class="pain-sheet-actions">
        <button type="button" class="pain-sheet-btn pain-sheet-btn--secondary" id="colorPickerCancel">Abbrechen</button>
        <button type="button" class="pain-sheet-btn" id="colorPickerSave">Speichern</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);

  const field = document.getElementById('colorPickerField');
  const hue = document.getElementById('colorPickerHue');
  const input = /** @type {HTMLInputElement} */ (document.getElementById('colorPickerHex'));
  const star = document.getElementById('colorPickerFav');
  const current = () => hsvToHex(h, s, v);

  const show = (keepInput) => {
    const color = current();
    backdrop.style.setProperty('--hue', hsvToHex(h, 100, 100));
    const cursor = /** @type {HTMLElement} */ (field.firstElementChild);
    cursor.style.left = `${s}%`;
    cursor.style.top = `${100 - v}%`;
    /** @type {HTMLElement} */ (hue.firstElementChild).style.left = `${h / 3.6}%`;
    hue.setAttribute('aria-valuenow', String(Math.round(h)));
    document.getElementById('colorPickerPreview').style.background = color;
    if (!keepInput) input.value = color.toUpperCase();
    star.setAttribute('aria-pressed', String(isFavorite(color)));
    onPreview(color);
  };

  const close = saved => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', cancel);
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    onClose(saved);
  };
  const cancel = () => close(null);
  const onKey = e => { if (e.key === 'Escape') cancel(); };

  const drag = (el, onMove) => {
    const move = e => {
      const rect = el.getBoundingClientRect();
      const part = (pos, size) => size ? Math.min(1, Math.max(0, pos / size)) : 0;
      onMove(part(e.clientX - rect.left, rect.width), part(e.clientY - rect.top, rect.height));
      show();
    };
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); move(e); });
    el.addEventListener('pointermove', e => { if (el.hasPointerCapture(e.pointerId)) move(e); });
  };
  drag(field, (x, y) => { s = x * 100; v = 100 - y * 100; });
  drag(hue, x => { h = x * 360; });
  hue.addEventListener('keydown', e => {
    const step = { ArrowLeft: -4, ArrowDown: -4, ArrowRight: 4, ArrowUp: 4 }[e.key];
    if (!step) return;
    e.preventDefault();
    h = Math.min(360, Math.max(0, h + step));
    show();
  });

  input.oninput = () => {
    const text = input.value.trim();
    const value = text.startsWith('#') ? text : `#${text}`;
    if (!isHexColor(value)) return;
    ({ h, s, v } = hexToHsv(value));
    show(true);
  };
  input.onblur = () => { input.value = current().toUpperCase(); };
  star.onclick = () => { onFavorite(current()); show(); };
  document.getElementById('colorPickerCancel').onclick = cancel;
  document.getElementById('colorPickerSave').onclick = () => close(current());
  backdrop.addEventListener('click', e => { if (e.target === backdrop) cancel(); });
  document.addEventListener('keydown', onKey);
  window.addEventListener('popstate', cancel);
  show();
  /** @type {HTMLElement} */ (backdrop.firstElementChild).focus({ preventScroll: true });
}
