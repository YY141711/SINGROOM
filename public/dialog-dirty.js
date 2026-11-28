// SPDX-License-Identifier: GPL-3.0-only
const states = new WeakMap(),
    extras = new WeakMap();
export function registerDialogState(dialog, getState) {
    extras.set(dialog, getState);
}
function controls(dialog) {
    return JSON.stringify(
        [...dialog.querySelectorAll('input,select,textarea')]
            .filter((e) => !e.readOnly && !e.closest('[data-transient]'))
            .map((e) => ({
                id: e.id || e.name,
                value:
                    e.type === 'file'
                        ? [...e.files].map((f) => [f.name, f.size, f.lastModified])
                        : e.type === 'checkbox' || e.type === 'radio'
                          ? e.checked
                          : ['number', 'range'].includes(e.type) &&
                              e.value !== '' &&
                              Number.isFinite(Number(e.value))
                            ? Number(e.value)
                            : e.value,
            })),
    );
}
function extra(dialog) {
    return JSON.stringify(extras.get(dialog)?.() ?? null);
}
export function markDialogClean(dialog) {
    states.set(dialog, { controls: controls(dialog), extra: extra(dialog), interacted: false });
}
export function touchDialog(dialog) {
    const s = states.get(dialog);
    if (s) s.interacted = true;
}
export function dialogChanged(dialog) {
    const s = states.get(dialog);
    return !s || s.controls !== controls(dialog) || s.extra !== extra(dialog);
}
export function watchDialog(dialog) {
    new MutationObserver(() => {
        if (dialog.open) markDialogClean(dialog);
        else states.delete(dialog);
    }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    const prepare = () => {
        const s = states.get(dialog);
        if (s && !s.interacted) {
            s.controls = controls(dialog);
            s.extra = extra(dialog);
        }
    };
    dialog.addEventListener(
        'pointerdown',
        (e) => {
            prepare();
            const s = states.get(dialog);
            if (s && e.target.closest('button,input,select,textarea')) s.interacted = true;
        },
        true,
    );
    dialog.addEventListener('focusin', prepare, true);
    dialog.addEventListener(
        'keydown',
        (e) => {
            if (['Enter', ' '].includes(e.key)) {
                prepare();
                const s = states.get(dialog);
                if (s) s.interacted = true;
            }
        },
        true,
    );
    for (const event of ['input', 'change'])
        dialog.addEventListener(
            event,
            () => {
                const s = states.get(dialog);
                if (s) s.interacted = true;
            },
            true,
        );
}
