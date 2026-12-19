// SPDX-License-Identifier: GPL-3.0-only
// BGM references and their display metadata must always come from the same edit.
const groups = [
    ['standbyBgms', 'standbyBgm', 'standbyBgmName', 'standbyTrackVolume'],
    ['resultBgm', 'resultBgmName', 'resultTrackVolume'],
];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function changedSettings(initial, draft) {
    const changed = new Set(Object.keys(draft).filter(key => !same(initial[key], draft[key])));
    for (const group of groups) {
        if (group.some(key => changed.has(key))) group.forEach(key => changed.add(key));
    }
    return Object.fromEntries([...changed].map(key => [key, draft[key]]));
}

export function conflictingSettings(original, latest, draft) {
    const keys = Object.keys(draft);
    const conflicts = [];
    for (const key of keys) {
        const group = groups.find(g => g.includes(key)) || [key];
        if (conflicts.includes(group[0])) continue;
        if (group.some(k => !same(original[k], latest[k])) &&
            group.some(k => !same(latest[k], draft[k]))) conflicts.push(group[0]);
    }
    return conflicts;
}

export function keepRemote(draft, conflicts) {
    const result = { ...draft };
    for (const key of conflicts) {
        for (const field of groups.find(g => g.includes(key)) || [key]) delete result[field];
    }
    return result;
}

