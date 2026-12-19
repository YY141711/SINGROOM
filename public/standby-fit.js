// SPDX-License-Identifier: GPL-3.0-only
export const standbyFits = ['cover', 'height', 'width', 'contain'];
export const standbyFit = value => standbyFits.includes(value) ? value : 'cover';

