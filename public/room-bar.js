// SPDX-License-Identifier: GPL-3.0-only
export function setupRoomBar() {
    const more = document.getElementById('roomMore');
    const tools = document.getElementById('roomTools');
    const narrow = matchMedia('(max-width: 767px)');
    function expand(open) {
        more.setAttribute('aria-expanded', String(open));
        tools.hidden = narrow.matches && !open;
    }
    narrow.addEventListener('change', () => expand(false));
    expand(false);
    more.onclick = () => expand(tools.hidden);
    document.addEventListener('click', (event) => {
        if (!narrow.matches || tools.hidden || more.contains(event.target)) return;
        if (tools.contains(event.target)) more.focus({ preventScroll: true });
        expand(false);
    }, true);
    document.addEventListener('focusin', (event) => {
        if (event.target !== more && !tools.contains(event.target)) expand(false);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || tools.hidden || !narrow.matches) return;
        expand(false);
        more.focus();
    });
    window.addEventListener('viewchange', () => {
        const active = tools.querySelector('[aria-current="page"]');
        more.classList.toggle('selected', Boolean(active));
    });
}
