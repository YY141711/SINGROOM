import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { esc, rubyHTML } from './model.js';
import { captionCharacters } from './caption-edit.js';
import { splitCue } from './timeline-edit-model.js';
import { splitCueKeepingText } from './timeline-edit-model.js';
export async function chooseCaptionSplit(cue, time) {
    const chars = captionCharacters(cue.text || '');
    if (cue.end - cue.start <= 0.08) throw Error(uiText('timeline-split-ui.4c1f21160284'));
    const dialog = document.createElement('dialog');
    dialog.className = 'caption-split-dialog';
    dialog.innerHTML =
        '<h2>字幕を分割</h2><p class="muted">文字の間をクリックするか線を左右に動かして、切れ目を選んでください。</p><div class="split-text-scroll"><div class="split-text">' +
        chars.map((c) => '<span class="split-character">' + esc(c) + '</span>').join('') +
        '<span class="split-marker" role="slider" aria-label="文章の分割位置" tabindex="0"></span></div></div><label>文章の分割位置<input class="split-index" type="range" min="1" max="' +
        (chars.length - 1) +
        '" step="1"></label><label>分割する時刻（秒）<input class="split-time" type="number" step="any"></label><div class="split-preview"></div><div class="dialog-actions"><button type="button" data-split-cancel>戻る</button><button type="button" data-split-apply class="primary">分割する</button></div>';
    document.body.append(dialog);
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.textContent = uiText('timeline.split.keep');
    keep.dataset.splitKeep = '';
    dialog.querySelector('.dialog-actions').prepend(keep);
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    const range = dialog.querySelector('.split-index'),
        input = dialog.querySelector('.split-time'),
        marker = dialog.querySelector('.split-marker'),
        letters = [...dialog.querySelectorAll('.split-character')],
        line = dialog.querySelector('.split-text');
    range.value = Math.max(
        1,
        Math.min(
            chars.length - 1,
            Math.round((chars.length * (time - cue.start)) / (cue.end - cue.start)),
        ),
    );
    input.value = Math.max(cue.start + 0.041, Math.min(cue.end - 0.041, time));
    const position = () => Array.from(chars.slice(0, Number(range.value)).join('')).length;
    function render() {
        const index = Number(range.value);
        marker.style.left = (letters[index]?.offsetLeft ?? letters[0]?.offsetLeft ?? 0) - 2 + 'px';
        marker.setAttribute('aria-valuemin', '1');
        marker.setAttribute('aria-valuemax', String(chars.length - 1));
        marker.setAttribute('aria-valuenow', String(index));
        try {
            const halves = splitCue(cue, Number(input.value), false, position());
            dialog.querySelector('.split-preview').innerHTML =
                halves.map((h) => '<p>' + rubyHTML(h) + '</p>').join('') +
                (halves.some((h) => h.readingCandidates?.length)
                    ? uiText('timeline-split-ui.b3037099b3a9')
                    : '');
        } catch (e) {
            dialog.querySelector('.split-preview').textContent = e.message;
        }
    }
    function pick(e) {
        const x = e.clientX - line.getBoundingClientRect().left;
        let closest = 1;
        for (let i = 2; i < chars.length; i++)
            if (Math.abs(letters[i].offsetLeft - x) < Math.abs(letters[closest].offsetLeft - x))
                closest = i;
        range.value = closest;
        render();
    }
    line.onpointerdown = (e) => {
        if (e.target === marker) return;
        e.preventDefault();
        pick(e);
    };
    let dragging = false;
    marker.onpointerdown = (e) => {
        e.preventDefault();
        dragging = true;
        marker.setPointerCapture(e.pointerId);
    };
    marker.onpointermove = (e) => {
        if (!dragging) return;
        pick(e);
    };
    marker.onpointerup = marker.onpointercancel = () => (dragging = false);
    marker.onkeydown = (e) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        range.value = Number(range.value) + (e.key === 'ArrowLeft' ? -1 : 1);
        render();
    };
    range.oninput = input.oninput = render;
    return new Promise((resolve) => {
        let result = null;
        keep.onclick = () => {
            try {
                splitCueKeepingText(cue, Number(input.value));
                result = { time: Number(input.value), keepText: true };
                dialog.close();
            } catch (error) {
                dialog.querySelector('.split-preview').textContent = error.message;
            }
        };
        dialog.querySelector('[data-split-apply]').onclick = () => {
            try {
                splitCue(cue, Number(input.value), false, position());
                result = { time: Number(input.value), index: position() };
                dialog.close();
            } catch (e) {
                dialog.querySelector('.split-preview').textContent = e.message;
            }
        };
        dialog.querySelector('[data-split-cancel]').onclick = () => dialog.close();
        dialog.addEventListener(
            'close',
            () => {
                dialog.remove();
                resolve(result);
            },
            { once: true },
        );
        dialog.showModal();
        render();
    });
}
