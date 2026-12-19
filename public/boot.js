// SPDX-License-Identifier: GPL-3.0-only
const retry = document.getElementById('bootRetry');
retry.addEventListener('click', () => location.reload());
setTimeout(() => {
    if (document.body.hasAttribute('data-booting')) retry.hidden = false;
}, 12000);

