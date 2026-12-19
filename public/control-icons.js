// SPDX-License-Identifier: GPL-3.0-only
const paths = {
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 4.5 4.5"/>',
    artist: '<circle cx="12" cy="8" r="3.2"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
    queue: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1"/>',
    remote: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><circle cx="12" cy="8.5" r="1.7"/><path d="M10 14h4m-4 3.5h4"/>',
    score: '<path d="M5 19v-6m5 6V5m5 14V9m5 10V3"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="1.5" fill="currentColor" stroke="none"/>',
    back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
    play: '<path d="m8 5 11 7-11 7Z"/>',
    pause: '<path d="M9 5v14m6-14v14"/>',
    rewind: '<path d="M11 6 3 12l8 6V6Zm10 0-8 6 8 6V6Z"/>',
    forward: '<path d="m3 6 8 6-8 6V6Zm10 0 8 6-8 6V6Z"/>',
    connect: '<path d="M3 3h6v6H3Zm12 0h6v6h-6ZM3 15h6v6H3Zm12 0h3v3h3v3m-6-3v3"/>',
    open: '<path d="M14 4h6v6m0-6-9 9m7 1v5H5V6h5"/>',
    display: '<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 21h8m-4-4v4"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 4v4m8 2v4m-6 2v4" stroke-width="3"/>',
};
export function controlIcon(name) {
    if (!Object.hasOwn(paths, name)) return '';
    return '<svg class="control-icon" width="21" height="21" viewBox="0 0 24 24" fill="none" ' +
        'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ' +
        'aria-hidden="true" focusable="false">' + paths[name] + '</svg>';
}

