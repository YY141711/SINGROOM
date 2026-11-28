import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
export function userMessage(error) {
    const message = String(error?.message || error || uiText('user-errors.6178dcdd71c1'));
    const name = error?.name || '';
    if (/setSinkId|setSinkld|sink.*device|device.*not found/i.test(message))
        return uiText('user-errors.f7b6d80438ab');
    if (name === 'NotAllowedError' || /permission denied|notallowederror/i.test(message))
        return uiText('user-errors.1b6e3223ab6d');
    if (name === 'NotFoundError' || /requested device not found|notfounderror/i.test(message))
        return uiText('user-errors.8848822e05b8');
    if (name === 'NotReadableError' || /could not start audio|notreadableerror/i.test(message))
        return uiText('user-errors.40e88ca3167d');
    if (name === 'OverconstrainedError') return uiText('user-errors.f02455fccd04');
    if (/failed to fetch|networkerror|load failed/i.test(message))
        return uiText('user-errors.673254aa57ab');
    if (/quotaexceeded|enospc|disk.*full/i.test(message)) return uiText('user-errors.1fe581f5bd99');
    if (/enoent/i.test(message)) return uiText('user-errors.4b09222e0b19');
    if (/eacces|eperm|access.*denied/i.test(message)) return uiText('user-errors.c2124cf5bb8c');
    if (/not supported|notsupportederror|no supported source/i.test(message))
        return uiText('user-errors.a478c5628439');
    return message;
}
const unavailable = new WeakMap();
export async function selectOutput(target, id = '', notify = () => {}) {
    if (!target?.setSinkId) return false;
    if (unavailable.get(target) === id) return false;
    if (target.sinkId === id) return true;
    try {
        await target.setSinkId(id);
        unavailable.delete(target);
        return true;
    } catch (error) {
        if (!id) throw Error(userMessage(error));
        try {
            await target.setSinkId('');
        } catch (fallback) {
            throw Error(userMessage(fallback));
        }
        unavailable.set(target, id);
        notify(userMessage('setSinkId: device not found') + uiText('user-errors.4be8e590019a'));
        return false;
    }
}
