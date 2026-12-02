import { html } from '@hidemikimura/vanji';
import { IMPLS, ratio } from '../bench-data.js';
import { t } from '../state.js';

/** Time relative to vanilla JS for one operation, one bar per implementation (shorter is faster). */
export const Bars = op => {
  const max = Math.max(...IMPLS.map(([id]) => ratio(op, id)));
  return html`<figure class="bars">
    <figcaption>${t(op)}</figcaption>
    <ol>
      ${IMPLS.map(([id, name]) => {
        const r = ratio(op, id);
        return html`<li class=${id === 'vanji' ? 'bar us' : 'bar'}>
          <span class="who">${t(name)}</span>
          <span class="track"><span class="fill" style=${`width:${(r / max) * 100}%`}></span></span>
          <span class="val">${r.toFixed(2)}×</span>
        </li>`;
      })}
    </ol>
  </figure>`;
};
