'use strict';
const black = m => [1, 3, 6, 8, 10].includes(m % 12);
const nameOf = m => 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[m % 12] + (Math.floor(m / 12) - 1);
let white = 0;
const keys = Array.from({ length: 88 }, (_, i) => {
    const midi = i + 21, dark = black(midi);
    return { midi, dark, x: dark ? white - .31 : white++, w: dark ? .62 : 1 };
});
// Repeat one basic triad drill at different subdivisions.
const notes = [4, 2, 1, 4 / 3].flatMap((step, bar) => Array.from({ length: Math.round(4 / step) }, (_, i) => [48, 55, 60, 64, 67].map(midi => ({
    midi, hand: midi < 60 ? 'left' : 'right', start: bar * 4 + i * step, duration: step * .78
}))).flat());
function position(beat, from, to, loop) {
    if (beat < to)
        return Math.max(from, beat);
    return loop ? from + (beat - from) % (to - from) : to;
}
function active(list, beat, hand) {
    return list.filter(n => (hand === 'both' || hand === n.hand) && n.start <= beat && beat < n.start + n.duration);
}

function indexAt(items, value, point) {
    let low = 0, high = items.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (point(items[mid]) <= value + 1e-9)
            low = mid + 1;
        else
            high = mid;
    }
    return Math.max(0, low - 1);
}
// A segment starts at the same instant in beat space and in clock seconds.
function tempoClock(changes) {
    const unique = new Map([[0, 80]]);
    for (const change of changes)
        unique.set(change.at, change.bpm);
    const segments = [...unique].sort((a, b) => a[0] - b[0]).map(([at, bpm]) => ({ at, bpm, seconds: 0 }));
    for (let i = 1; i < segments.length; i++) {
        const prev = segments[i - 1];
        segments[i].seconds = prev.seconds + (segments[i].at - prev.at) * 60 / prev.bpm;
    }
    const atBeat = (beat) => segments[indexAt(segments, beat, s => s.at)];
    return {
        bpm: (beat) => atBeat(beat).bpm,
        seconds(beat) {
            const s = atBeat(beat);
            return s.seconds + (beat - s.at) * 60 / s.bpm;
        },
        beat(seconds) {
            const s = segments[indexAt(segments, seconds, t => t.seconds)];
            return s.at + (seconds - s.seconds) * s.bpm / 60;
        }
    };
}
// Retain each printed notehead, but sustain a tied sound across bar lines.
function combineTies(bars) {
    const open = new Map(), events = [];
    const sounds = new Map();
    let incomplete = false;
    for (const bar of bars)
        for (const m of bar.marks) {
            if (m.pitch === undefined)
                continue;
            const key = m.voice + '/' + m.pitch;
            const prior = open.get(key), start = bar.start + m.at;
            let event;
            if (m.tieStop && prior && Math.abs(prior.start + prior.duration - start) < 1e-6) {
                prior.duration += m.length;
                event = prior;
            }
            else {
                if (m.tieStop || prior)
                    incomplete = true;
                event = { start, duration: m.length, hand: m.hand, midi: m.pitch };
                events.push(event);
            }
            sounds.set(m, event);
            if (m.tieStart)
                open.set(key, event);
            else
                open.delete(key);
        }
    return { events: events.sort((a, b) => a.start - b.start), incomplete: incomplete || open.size > 0, sounds };
}


const epsilon = 1e-7;
// Resolve collisions in score time, so a held note keeps its width even when
// its neighbour scrolls on or off screen. Playback still uses the original events.
function layoutRoll(events, hand) {
    const lanes = keys.map(() => []);
    const changes = keys.map(() => []);
    for (const n of events) {
        if (hand !== 'both' && hand !== n.hand)
            continue;
        changes[n.midi - 21].push({ at: n.start, side: n.hand, delta: 1 }, { at: n.start + n.duration, side: n.hand, delta: -1 });
    }
    changes.forEach((points, i) => {
        points.sort((a, b) => a.at - b.at);
        const counts = { left: 0, right: 0 }, lane = lanes[i], k = keys[i];
        for (let j = 0; j < points.length;) {
            const at = points[j].at;
            let attack = false;
            while (j < points.length && points[j].at - at < epsilon) {
                const p = points[j++];
                counts[p.side] += p.delta;
                if (p.delta > 0)
                    attack = true;
            }
            if (!points[j] || (!counts.left && !counts.right))
                continue;
            const side = counts.left ? (counts.right ? 'both' : 'left') : 'right';
            const last = lane[lane.length - 1], end = points[j].at;
            if (!attack && last && last.hand === side && Math.abs(last.end - at) < epsilon)
                last.end = end;
            else
                lane.push({ midi: k.midi, hand: side, start: at, end, attack, center: k.x + k.w / 2, width: k.dark ? .75 : 1 });
        }
    });
    // Black keys sit half a white key from their neighbours. Only narrow bars
    // that actually sound together, keeping both centered on the matching keys.
    for (let i = 1; i < lanes.length; i++) {
        const a = lanes[i - 1], b = lanes[i];
        if (!a.length || !b.length || b[0].center - a[0].center > .51)
            continue;
        let x = 0, y = 0;
        while (x < a.length && y < b.length) {
            const l = a[x], r = b[y];
            if (l.start < r.end - epsilon && r.start < l.end - epsilon)
                l.width = r.width = .5;
            if (l.end <= r.end)
                x++;
            else
                y++;
        }
    }
    return lanes.flat().sort((a, b) => a.start - b.start);
}
// The gap is taken from the tail, never from the note's attack at the strike line.
function blockBox(n, beat, limit, height, lookAhead) {
    const scale = height / lookAhead;
    const bottom = Math.max(0, (n.start - beat) * scale);
    const gap = Math.min(3, (n.end - n.start) * scale * .18, (Math.min(n.end, limit) - beat) * scale * .25);
    const top = Math.min(height, (Math.min(n.end, limit) - beat) * scale - gap);
    return { bottom, height: Math.max(0, top - bottom) };
}


function childrenOf(parent, name) {
    return Array.from(parent.children).filter(e => e.localName === name);
}
function child(parent, name) {
    return parent && Array.from(parent.children).find(e => e.localName === name);
}
function value(parent, name) {
    return child(parent, name)?.textContent?.trim() || '';
}
function numeric(raw, description, min = 0, max = 1e8) {
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n < min || n > max)
        throw Error('Invalid ' + description + '. Check the MusicXML export.');
    return n;
}
function xmlRoot(xml) {
    if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml))
        throw Error('XML entity declarations are unsupported.');
    const doc = new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length)
        throw Error('The XML is malformed. Export the score again as MusicXML.');
    return doc.documentElement;
}
const units = { breve: 8, whole: 4, half: 2, quarter: 1, eighth: .5, '16th': .25, '32nd': .125, '64th': .0625, '128th': .03125 };
function unitLength(name) {
    return Object.hasOwn(units, name) ? units[name] : 0;
}
function tempoIn(el) {
    const raw = (el.localName === 'sound' ? el : child(el, 'sound'))?.getAttribute('tempo');
    if (raw && Number(raw) !== 0)
        return numeric(raw, 'tempo', 1, 1000);
    const met = child(child(el, 'direction-type'), 'metronome');
    if (!met)
        return;
    const unit = unitLength(value(met, 'beat-unit')), rate = value(met, 'per-minute');
    if (unit && Number(rate) > 0)
        return numeric(rate, 'tempo', 1, 1000) * unit * (child(met, 'beat-unit-dot') ? 1.5 : 1);
}
function parseScore(xml, filename = 'Imported score') {
    const root = xmlRoot(xml);
    if (root.localName !== 'score-partwise')
        throw Error('Choose a partwise MusicXML piano score (.musicxml, .xml or .mxl).');
    const parts = childrenOf(root, 'part');
    if (!parts.length || parts.length > 2)
        throw Error('Export the piano alone, as one part or two separate hand parts.');
    const warnings = new Set();
    let count = 0;
    const all = parts.map((part, partIndex) => {
        let divisions = 0, beats = 4, denominator = 4;
        const measures = childrenOf(part, 'measure');
        if (!measures.length || measures.length > 2000)
            throw Error('Choose a score with 1 to 2,000 measures.');
        const label = Array.from(root.getElementsByTagNameNS('*', 'score-part')).find(e => e.id === part.id);
        const partName = value(label, 'part-name');
        const lower = /\b(left|lh|bass)\b/i.test(partName) || (!/\b(right|rh|treble)\b/i.test(partName) && partIndex === 1);
        let bassOnly = false, staves = 1;
        return measures.map((measure, index) => {
            let cursor = 0, extent = 0, last = -1;
            const marks = [], tempos = [];
            const duration = (el) => {
                if (!divisions)
                    throw Error('Missing timing divisions in measure ' + (index + 1) + '.');
                return numeric(value(el, 'duration'), 'duration in measure ' + (index + 1), .000001) / divisions;
            };
            for (const el of Array.from(measure.children)) {
                const tag = el.localName;
                if (tag === 'attributes') {
                    if (child(el, 'divisions'))
                        divisions = numeric(value(el, 'divisions'), 'divisions', 1);
                    if (child(el, 'staves'))
                        staves = numeric(value(el, 'staves'), 'staff count', 1, 2);
                    if (child(el, 'clef'))
                        bassOnly = value(child(el, 'clef'), 'sign') === 'F';
                    const time = child(el, 'time');
                    if (time) {
                        if (childrenOf(time, 'beats').length !== 1)
                            throw Error('Unsupported meter in measure ' + (index + 1) + '.');
                        beats = value(time, 'beats').split('+').reduce((sum, b) => sum + numeric(b, 'meter', 1, 128), 0);
                        denominator = numeric(value(time, 'beat-type'), 'beat type', 1, 128);
                    }
                    if (child(el, 'transpose'))
                        throw Error('Please export the piano in concert pitch.');
                }
                else if (tag === 'backup' || tag === 'forward') {
                    cursor += (tag === 'backup' ? -1 : 1) * duration(el);
                    if (cursor < -1e-6)
                        throw Error('Invalid voice timing in measure ' + (index + 1) + '.');
                    cursor = Math.max(0, cursor);
                    extent = Math.max(extent, cursor);
                    last = -1;
                }
                else if (tag === 'sound' || tag === 'direction') {
                    const bpm = tempoIn(el);
                    if (bpm) {
                        const offset = numeric(value(el, 'offset') || '0', 'tempo offset', -1e8) / (divisions || 1);
                        tempos.push({ at: Math.max(0, cursor + offset), bpm });
                    }
                }
                else if (tag === 'barline' && child(el, 'repeat')) {
                    warnings.add('Repeats play once in written order.');
                }
                else if (tag === 'note') {
                    if (child(el, 'grace')) {
                        warnings.add('Grace notes omitted.');
                        continue;
                    }
                    if (++count > 30000)
                        throw Error('Please export a shorter section (up to 30,000 notes and rests).');
                    const length = duration(el), chord = !!child(el, 'chord');
                    if (!chord)
                        last = cursor;
                    if (last < 0)
                        throw Error('Chord missing its first note in measure ' + (index + 1) + '.');
                    if (!chord)
                        cursor += length;
                    extent = Math.max(extent, last + length);
                    const staffNo = numeric(value(el, 'staff') || '1', 'staff', 1, 2);
                    const staff = staffNo === 2 || (staves === 1 && (lower || (parts.length === 1 && bassOnly))) ? 2 : 1;
                    const voice = partIndex + '/' + staffNo + '/' + (value(el, 'voice') || '1');
                    const mod = child(el, 'time-modification'), dots = childrenOf(el, 'dot').length;
                    const tuplet = mod ? numeric(value(mod, 'actual-notes'), 'tuplet', 1, 128) : 0;
                    const factor = mod ? numeric(value(mod, 'normal-notes'), 'tuplet', 1, 128) / tuplet : 1;
                    const unit = unitLength(value(el, 'type')) || length / (2 - 2 ** -dots) / factor;
                    const mark = { at: last, length, staff, hand: staff === 2 ? 'left' : 'right', voice, dots, tuplet, unit };
                    if (!child(el, 'rest')) {
                        const pitch = child(el, 'pitch'), letter = value(pitch, 'step'), octave = numeric(value(pitch, 'octave'), 'octave', 0, 9);
                        const step = 'CDEFGAB'.indexOf(letter), alter = numeric(value(pitch, 'alter') || '0', 'accidental', -2, 2);
                        if (letter.length !== 1 || step < 0 || !Number.isInteger(alter) || !Number.isInteger(octave))
                            throw Error('Unsupported pitch in measure ' + (index + 1) + '.');
                        mark.pitch = 12 * (octave + 1) + [0, 2, 4, 5, 7, 9, 11][step] + alter;
                        if (mark.pitch < 21 || mark.pitch > 108)
                            throw Error('Measure ' + (index + 1) + ' has a pitch outside A0–C8.');
                        mark.step = 7 * octave + step;
                        mark.alter = alter;
                        const ties = [...childrenOf(el, 'tie'), ...Array.from(el.getElementsByTagNameNS('*', 'tied'))].map(t => t.getAttribute('type'));
                        mark.tieStart = ties.includes('start') || ties.includes('continue');
                        mark.tieStop = ties.includes('stop') || ties.includes('continue');
                    }
                    marks.push(mark);
                }
            }
            const nominal = beats * 4 / denominator;
            if (extent > 1024)
                throw Error('Invalid measure length in measure ' + (index + 1) + '.');
            return { length: extent || nominal, meter: beats + '/' + denominator, nominal, marks, tempos };
        });
    });
    if (all.some(part => part.length !== all[0].length))
        throw Error('The piano parts have different measure counts.');
    const tempos = [];
    let start = 0;
    const bars = all[0].map((base, i) => {
        const slices = all.map(part => part[i]);
        const length = Math.max(...slices.map(s => s.length));
        if (i && i < all[0].length - 1 && Math.abs(length - base.nominal) > 1e-6)
            warnings.add('Uneven measures use their written durations.');
        for (const slice of slices)
            for (const t of slice.tempos)
                tempos.push({ at: start + Math.min(length, t.at), bpm: t.bpm });
        const marks = slices.flatMap(s => s.marks).sort((a, b) => a.at - b.at);
        const bar = { start, end: start + length, meter: base.meter, marks };
        start = bar.end;
        return bar;
    });
    const { events, incomplete } = combineTies(bars);
    if (!events.length)
        throw Error('This score has no playable piano notes.');
    if (incomplete)
        warnings.add('Some ties did not match. Check the sustained notes.');
    if (!tempos.some(t => t.at === 0))
        warnings.add('No opening tempo. Starting at 80 BPM.');
    const title = value(child(root, 'work'), 'work-title') || value(root, 'movement-title') || filename;
    return { title: title.slice(0, 120), bars, events, tempos, notice: [...warnings].join(' ') };
}


const maxBytes = 8 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });
// MusicXML archives carry a manifest naming the score. Read only those two
// entries in memory, with a hard cap on decompressed output.
async function archiveScore(data) {
    const view = new DataView(data);
    const u16 = (n) => view.getUint16(n, true), u32 = (n) => view.getUint32(n, true);
    let end = data.byteLength - 22;
    while (end >= Math.max(0, data.byteLength - 65557) && u32(end) !== 0x06054b50)
        end--;
    if (end < 0 || u32(end) !== 0x06054b50 || u16(end + 10) > 1000)
        throw Error('Unsupported MXL archive.');
    const entries = new Map();
    let offset = u32(end + 16);
    for (let i = 0; i < u16(end + 10); i++) {
        if (u32(offset) !== 0x02014b50)
            throw Error('Broken MXL directory.');
        const size = u16(offset + 28);
        entries.set(utf8.decode(new Uint8Array(data, offset + 46, size)), offset);
        offset += 46 + size + u16(offset + 30) + u16(offset + 32);
    }
    async function readEntry(path, limit) {
        const p = entries.get(path);
        if (p === undefined)
            throw Error('Missing MusicXML file in archive.');
        const method = u16(p + 10), length = u32(p + 24), local = u32(p + 42);
        if (length > limit || u16(p + 8) & 1 || ![0, 8].includes(method) || u32(local) !== 0x04034b50)
            throw Error('Unsupported MXL entry.');
        const start = local + 30 + u16(local + 26) + u16(local + 28);
        const bytes = new Uint8Array(data, start, u32(p + 20));
        if (method === 0 && bytes.length === length)
            return utf8.decode(bytes);
        const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const result = new Uint8Array(length);
        let pos = 0;
        while (true) {
            const chunk = await reader.read();
            if (chunk.done)
                break;
            if (pos + chunk.value.length > length) {
                await reader.cancel();
                throw Error('Invalid decompressed size.');
            }
            result.set(chunk.value, pos);
            pos += chunk.value.length;
        }
        if (pos !== length)
            throw Error('Truncated MXL file.');
        return utf8.decode(result);
    }
    const manifest = xmlRoot(await readEntry('META-INF/container.xml', 65536));
    const path = manifest.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path');
    if (!path)
        throw Error('No root score in MXL.');
    return readEntry(path, maxBytes);
}
async function readMusic(file) {
    if (!/\.(musicxml|xml|mxl)$/i.test(file.name))
        throw Error('For MusicXML import, choose .musicxml, .xml or .mxl.');
    if (!file.size || file.size > maxBytes)
        throw Error('Choose a nonempty file up to 8 MB.');
    let xml;
    try {
        const data = await file.arrayBuffer();
        xml = /\.mxl$/i.test(file.name) ? await archiveScore(data) : utf8.decode(data);
    }
    catch {
        throw Error('Cannot open this file. Try exporting uncompressed MusicXML in UTF-8 (up to 8 MB).');
    }
    return parseScore(xml, file.name.replace(/\.[^.]*$/, ''));
}

// The SVG uses a fixed grand staff, with one diatonic step per half space.
// Only internal numbers and fixed symbols are interpolated into SVG.
const ink = '#233046';
function line(x, y, x2, y2, width = 1) {
    return `<path d="M${x} ${y} L${x2} ${y2}" stroke="currentColor" stroke-width="${width}"/>`;
}
function stave(width) {
    return [38, 110].map(top => [0, 8, 16, 24, 32].map(y => line(0, top + y, width, top + y, .8)).join('')).join('');
}
function clefs() {
    return `<svg viewBox="0 0 46 176" aria-hidden="true">${stave(46)}
    <path d="M5 38V142" stroke="currentColor" stroke-width="2"/>
    <g fill="none" stroke="currentColor" stroke-linecap="round">
    <path d="M24 69 C9 58 36 46 36 62 C36 79 10 76 13 58 C14 45 36 41 26 23 C15 33 29 56 29 81 C29 92 16 89 20 83" stroke-width="2"/>
    <path d="M14 56 Q16 51 23 45 T28 28 M21 66 C16 57 34 51 35 63" stroke-width="3"/>
    <path d="M14 119 C13 108 29 107 29 118 Q30 130 14 137" stroke-width="2"/>
    <path d="M26 113 Q33 122 21 132" stroke-width="3"/></g>
    <g fill="currentColor"><circle cx="20" cy="84" r="3"/><circle cx="17" cy="119" r="3.6"/><circle cx="35" cy="114" r="1.7"/><circle cx="35" cy="122" r="1.7"/></g></svg>`;
}
function octaveShift(m) {
    // Fold extreme ledger lines into the staff and print the octave direction.
    const raw = m.staff === 1 ? 70 + (30 - m.step) * 4 : 142 + (18 - m.step) * 4;
    const middle = m.staff === 1 ? 54 : 126;
    return Math.sign(middle - raw) * Math.ceil(Math.max(0, Math.abs(raw - middle) - 32) / 28);
}
const yOf = (m) => (m.staff === 1 ? 70 + (30 - m.step) * 4 : 142 + (18 - m.step) * 4) + 28 * octaveShift(m);
function restShape(x, y, unit) {
    if (unit >= 1.99)
        return `<rect x="${x - 5}" y="${y - (unit >= 3.99 ? 8 : 4)}" width="10" height="4"/>`;
    if (unit >= .99)
        return `<path transform="translate(${x} ${y})" d="M-4 -13 L4 -5 L0 1 L5 7 Q-4 4 1 13 Q-9 4 1 4 L-4 -1 L0 -7Z"/>`;
    return line(x + 4, y - 7, x - 2, y + 11, 1.5) + Array.from({ length: Math.min(5, Math.round(-Math.log2(unit))) }, (_, i) => `<circle cx="${x - 2 - i * 2}" cy="${y - 6 + i * 5}" r="2.5"/>` + line(x - 2 - i * 2, y - 5 + i * 5, x + 4 - i * 2, y - 7 + i * 5, 1.4)).join('');
}
function groupShape(marks, x, next, accidentals) {
    const first = marks[0], middle = first.staff === 1 ? 54 : 126;
    const color = first.hand === 'left' ? '#2369cf' : '#108143';
    let svg = '';
    const notes = marks.filter(m => m.pitch !== undefined).sort((a, b) => yOf(a) - yOf(b));
    if (!notes.length) {
        svg += restShape(x, middle, first.unit);
        if (first.dots)
            svg += `<circle cx="${x + 10}" cy="${middle - 4}" r="1.5"/>`;
        return '<g fill="currentColor">' + svg + '</g>';
    }
    const top = yOf(notes[0]), bottom = yOf(notes[notes.length - 1]);
    const up = (top + bottom) / 2 >= middle, dir = up ? -1 : 1;
    const stem = x - dir * 4.5, tip = (up ? top : bottom) + dir * 25;
    if (first.unit < 3.99) {
        svg += line(stem, up ? bottom : top, stem, tip, 1.35);
        for (let f = 0; f < Math.min(5, Math.round(-Math.log2(first.unit))); f++)
            svg += `<path d="M${stem} ${tip - dir * f * 5} q13 ${-dir * 8} 6 ${-dir * 17} q3 ${dir * 8} -6 ${dir * 11}Z"/>`;
    }
    let shifted = false, previous = -100, accLane = 0;
    for (const m of notes) {
        const y = yOf(m);
        shifted = y - previous === 4 && !shifted;
        previous = y;
        const cx = x + (shifted ? -dir * 9 : 0);
        const shift = octaveShift(m);
        if (shift) {
            const label = (7 * Math.abs(shift) + 1) + (shift > 0 ? 'va' : 'vb');
            svg += `<text x="${cx}" y="${shift > 0 ? middle - 37 : middle + 43}" font-size="10" text-anchor="middle">${label}</text>`;
        }
        for (let j = 24; j <= Math.abs(y - middle); j += 8) {
            const ly = middle + Math.sign(y - middle) * j;
            svg += line(cx - 8, ly, cx + 8, ly, 1);
        }
        if ((accidentals.get(m.step) || 0) !== m.alter) {
            const sign = ['𝄫', '♭', '♮', '♯', '𝄪'][m.alter + 2];
            svg += `<text x="${x - 17 - 8 * accLane++}" y="${y + 6}" font-size="18">${sign}</text>`;
            accidentals.set(m.step, m.alter);
        }
        svg += `<ellipse transform="translate(${cx} ${y}) rotate(-18)" rx="${m.unit >= 3.99 ? 6 : 4.7}" ry="3.35" stroke="currentColor" stroke-width="1.45" fill="${m.unit >= 1.99 ? '#fff' : 'currentColor'}"/>`;
        for (let d = 0; d < Math.min(m.dots, 3); d++)
            svg += `<circle cx="${cx + 9 + d * 4}" cy="${y - (y % 8 === 6 ? 4 : 0)}" r="1.5"/>`;
        if (m.tieStart)
            svg += `<path d="M${cx + 4} ${y - dir * 5} Q${(cx + next) / 2} ${y - dir * 14} ${next - 3} ${y - dir * 5}" fill="none" stroke="currentColor" stroke-width="1.4"/>`;
        if (m.tieStop && m.at === 0)
            svg += `<path d="M1 ${y - dir * 5} Q${cx / 2} ${y - dir * 14} ${cx - 4} ${y - dir * 5}" fill="none" stroke="currentColor"/>`;
    }
    if (first.tuplet)
        svg += `<text x="${x}" y="${up ? Math.min(top - 29, middle - 21) : Math.max(bottom + 35, middle + 27)}" font-size="11" text-anchor="middle">${first.tuplet}</text>`;
    return `<g data-side="${first.hand}" color="${color}" fill="currentColor">${svg}</g>`;
}
function scoreStrip(host, bars, jump) {
    host.innerHTML = '<div class="clefs">' + clefs() + '</div><div class="paper"></div>';
    const paper = host.querySelector('.paper');
    const cellWidth = paper.clientWidth * 176 / Math.max(1, host.clientHeight) / Math.min(4, bars.length);
    const measures = bars.map((bar, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', 'Select measure ' + (index + 1) + ', ' + bar.meter);
        button.onclick = () => jump(index);
        const groups = new Map(), acc = [new Map(), new Map()];
        let smallest = bar.end - bar.start, last = 0;
        for (const m of bar.marks) {
            const id = m.at.toFixed(6) + '/' + m.voice + '/' + m.staff + '/' + m.hand;
            if (!groups.has(id))
                groups.set(id, []);
            groups.get(id).push(m);
            if (m.at - last > 1e-5)
                smallest = Math.min(smallest, m.at - last);
            last = m.at;
        }
        const showMeter = !index || bar.meter !== bars[index - 1].meter;
        const indent = showMeter ? 53 : 32, span = bar.end - bar.start;
        const width = Math.max(200, Math.floor(cellWidth * .94), Math.min(3000, Math.ceil(span / smallest * 33) + indent + 16));
        const xAt = (beat) => indent + (width - indent - 8) * beat / span;
        const [num, den] = bar.meter.split('/').map(Number);
        let svg = stave(width) + line(width - 1, 38, width - 1, 142, 1.4);
        if (showMeter)
            for (const y of [54, 126])
                svg += `<g text-anchor="middle" font-family="Georgia" font-size="19" font-weight="bold"><text x="14" y="${y - 1}">${num}</text><text x="14" y="${y + 14}">${den}</text></g>`;
        for (const group of groups.values()) {
            const m = group[0];
            svg += groupShape(group, xAt(m.at), xAt(m.at + m.length), acc[m.staff - 1]);
        }
        button.style.minWidth = width / 176 * 1.02 + 'em';
        button.innerHTML = `<svg viewBox="0 0 ${width} 176" preserveAspectRatio="none" aria-hidden="true" color="${ink}"><text x="8" y="15" font-size="12" font-weight="bold" fill="#596979">${index + 1}</text>${svg}<rect class="cursor" x="0" y="21" width="2" height="138" fill="#139672"/></svg>`;
        paper.append(button);
        return { button, cursor: button.querySelector('rect.cursor'), xAt, width };
    });
    let previous = -1;
    return (index, beat) => {
        const { button, cursor, xAt, width } = measures[index];
        const x = xAt(beat - bars[index].start);
        cursor.setAttribute('x', String(x));
        const left = button.offsetLeft, px = left + x / width * button.offsetWidth;
        if (index !== previous) {
            measures[previous]?.button.removeAttribute('aria-current');
            button.setAttribute('aria-current', 'true');
            if (left < paper.scrollLeft || left + button.offsetWidth > paper.scrollLeft + paper.clientWidth)
                paper.scrollLeft = left;
            previous = index;
        }
        if (button.offsetWidth > paper.clientWidth && (px < paper.scrollLeft || px > paper.scrollLeft + paper.clientWidth - 8))
            paper.scrollLeft = px - 30;
    };
}





function correctNote(score, mark, pitch, hand) {
    const { sounds } = combineTies(score.bars);
    const target = sounds.get(mark);
    if (!target || !Number.isInteger(pitch) || pitch < 21 || pitch > 108)
        throw Error('Select a piano note.');
    // An edit to a tied continuation also updates the attack in the earlier bar.
    for (const [m, event] of sounds) {
        if (event !== target)
            continue;
        if (m.pitch !== pitch) {
            m.pitch = pitch;
            m.step = (Math.floor(pitch / 12) - 1) * 7 + 'CDEFGAB'.indexOf(nameOf(pitch)[0]);
            m.alter = Number(keys[pitch - 21].dark);
        }
        m.hand = hand;
    }
    score.events = combineTies(score.bars).events;
}
async function sendPDF(file, path, signal) {
    const result = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-PianoFlow': '1' }, body: file, signal });
    if (!result.ok) {
        const detail = await result.json().catch(() => null);
        throw Error(detail?.detail || 'The local PDF service could not process this file.');
    }
    return result;
}
function reviewPanel(root, apply) {
    const panel = document.createElement('dialog');
    panel.id = 'review';
    panel.setAttribute('aria-labelledby', 'review-title');
    panel.innerHTML = `
    <section><div><small>PIANOFLOW · LOCAL IMPORT</small><h2 id="review-title">Import PDF</h2></div>
    <button id="dismiss" aria-label="Close">✕</button></section>
    <p id="review-info" role="status"></p>
    <div id="pdf-import" hidden>
      <button id="pick-pdf" type="button" aria-describedby="pdf-hint">
        <svg width="36" height="36" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21V4M9 11l7-7 7 7M5 19v6a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3v-6"/></svg>
        <span id="pdf-name">Drop a PDF here</span>
        <span id="pdf-hint">Up to 24 pages · 15 MiB maximum</span>
        <span id="pdf-browse">Choose PDF</span>
      </button>
      <progress id="pdf-progress" aria-label="Recognizing sheet music" hidden></progress>
    </div>
    <div class="review-grid">
      <div id="original" hidden>
        <section><b>Original PDF</b><label>Page <select id="source-page"></select></label></section>
        <div class="page-image"><img alt="Selected sheet music page"><span id="page-error" role="status"></span></div>
      </div>
      <div id="correction" hidden>
        <section><b>Practice score</b><label>Measure <select id="review-bar"></select></label></section>
        <div id="review-staff"></div>
        <div class="note-list"><table><thead><tr><th>Position ♩</th><th>Note</th><th>Hand</th></tr></thead><tbody></tbody></table></div>
        <p>Position counts quarter notes from the start of this measure. Tied notes change together.</p>
      </div>
    </div>
    <section class="review-actions"><button id="cancel-review">Cancel</button>
    <a id="server-link" href="http://127.0.0.1:8765/#import-pdf" target="_blank" rel="noopener noreferrer" hidden>Open local PianoFlow ↗</a>
    <button id="upload-pdf" hidden disabled>Upload &amp; import</button>
    <button id="pair" hidden>Pair with MusicXML</button>
    <button id="accept" hidden>Apply &amp; practise</button></section>
    <input id="pdf-file" type="file" accept="application/pdf,.pdf" hidden>
    <input id="paired-file" type="file" accept=".xml,.musicxml,.mxl" hidden>`;
    root.append(panel);
    const get = (id) => panel.querySelector('#' + id);
    const info = get('review-info'), img = panel.querySelector('img');
    let draft, source, request = new AbortController(), imageURL = '', pageId = 0;
    let tools = { audiveris: false, pdfinfo: false, pdftoppm: false };
    function clearImage() {
        if (imageURL)
            URL.revokeObjectURL(imageURL);
        imageURL = '';
        img.removeAttribute('src');
        img.hidden = true;
    }
    function reset() {
        request.abort();
        pageId++;
        clearImage();
        draft = undefined;
        source = undefined;
        panel.querySelector('tbody').replaceChildren();
        get('review-staff').replaceChildren();
        for (const id of ['accept', 'pair', 'pdf-import', 'upload-pdf', 'pdf-progress', 'correction', 'original', 'server-link'])
            get(id).hidden = true;
        get('pick-pdf').classList.remove('dragging');
        get('pick-pdf').disabled = false;
        get('upload-pdf').disabled = true;
        get('pdf-name').textContent = 'Drop a PDF here';
        get('pdf-hint').textContent = 'Up to 24 pages · 15 MiB maximum';
        get('pdf-browse').textContent = 'Choose PDF';
        panel.classList.remove('wide');
        info.textContent = '';
    }
    function close() { reset(); panel.close(); }
    get('dismiss').onclick = close;
    get('cancel-review').onclick = close;
    panel.oncancel = e => { e.preventDefault(); close(); };
    function start(title) {
        reset();
        request = new AbortController();
        get('review-title').textContent = title;
        panel.showModal();
    }
    function fail(err) {
        info.textContent = err instanceof Error ? err.message : 'Could not read the score.';
    }
    function drawBar() {
        if (!draft)
            return;
        const i = Number(get('review-bar').value), bar = draft.bars[i];
        const follow = scoreStrip(get('review-staff'), [bar], () => { });
        follow(0, bar.start);
        const label = get('review-staff').querySelector('text');
        if (label)
            label.textContent = String(i + 1);
    }
    function drawRows() {
        if (!draft)
            return;
        drawBar();
        const bar = draft.bars[+get('review-bar').value];
        const body = panel.querySelector('tbody');
        body.replaceChildren();
        let rowIndex = 0;
        for (const m of bar.marks) {
            if (m.pitch === undefined)
                continue;
            const row = body.insertRow();
            row.insertCell().textContent = String(+m.at.toFixed(3)) + (m.tieStop || m.tieStart ? ' · tie' : '');
            const pitch = document.createElement('select'), side = document.createElement('select');
            pitch.setAttribute('aria-label', 'Pitch ' + (++rowIndex));
            side.setAttribute('aria-label', 'Hand ' + rowIndex);
            for (const k of keys)
                pitch.add(new Option(nameOf(k.midi), String(k.midi)));
            side.add(new Option('Left', 'left'));
            side.add(new Option('Right', 'right'));
            side.value = m.hand;
            pitch.value = String(m.pitch);
            side.dataset.side = m.hand;
            row.insertCell().append(pitch);
            row.insertCell().append(side);
            pitch.onchange = side.onchange = () => {
                if (!draft)
                    return;
                correctNote(draft, m, +pitch.value, side.value === 'left' ? 'left' : 'right');
                side.dataset.side = m.hand;
                if (m.tieStart || m.tieStop)
                    drawRows();
                else
                    drawBar();
            };
        }
        if (!rowIndex)
            body.insertRow().insertCell().textContent = 'Rest';
    }
    function edit(score, index) {
        draft = structuredClone(score);
        get('review-title').textContent = 'Review notes';
        panel.classList.add('wide');
        get('correction').hidden = get('accept').hidden = false;
        get('pair').hidden = get('pdf-import').hidden = get('upload-pdf').hidden = true;
        info.textContent = (source ? 'Check the pitches and hands against your PDF. ' : 'Changes stay in this session. ') + draft.notice;
        get('review-bar').innerHTML = draft.bars.map((_, i) => `<option value="${i}">${i + 1}</option>`).join('');
        get('review-bar').value = String(index);
        drawRows();
    }
    get('review-bar').onchange = drawRows;
    get('accept').onclick = () => {
        if (!draft)
            return;
        const next = draft, file = source, i = +get('review-bar').value;
        close();
        apply(next, file, i);
    };
    async function preview(page) {
        if (!source)
            return;
        const id = ++pageId, signal = request.signal;
        get('original').hidden = false;
        panel.classList.add('wide');
        clearImage();
        get('page-error').textContent = 'Rendering page…';
        get('source-page').disabled = true;
        try {
            const result = await sendPDF(source, '/api/page/' + page, signal);
            const blob = await result.blob();
            if (signal.aborted || id !== pageId)
                return;
            const count = Number(result.headers.get('X-Page-Count'));
            get('source-page').innerHTML = Array.from({ length: count }, (_, i) => `<option>${i + 1}</option>`).join('');
            get('source-page').value = String(page);
            imageURL = URL.createObjectURL(blob);
            img.src = imageURL;
            img.hidden = false;
            get('page-error').textContent = '';
        }
        catch (err) {
            if (!signal.aborted && pageId === id)
                get('page-error').textContent = err instanceof Error ? err.message : 'Preview unavailable.';
        }
        finally {
            if (id === pageId)
                get('source-page').disabled = false;
        }
    }
    get('source-page').onchange = () => void preview(+get('source-page').value);
    get('pick-pdf').onclick = () => get('pdf-file').click();
    get('pair').onclick = () => get('paired-file').click();
    get('paired-file').onchange = async () => {
        const file = get('paired-file').files?.[0], signal = request.signal;
        get('paired-file').value = '';
        if (!file)
            return;
        try {
            const score = await readMusic(file);
            if (!signal.aborted) {
                edit(score, 0);
                if (source && tools.pdftoppm)
                    void preview(1);
            }
        }
        catch (error) {
            if (!signal.aborted)
                fail(error);
        }
    };
    const picker = get('pick-pdf'), upload = get('upload-pdf');
    function selectPDF(files) {
        if (picker.disabled || !files?.length)
            return;
        const file = files[0];
        reset();
        request = new AbortController();
        get('pdf-import').hidden = false;
        upload.hidden = !tools.audiveris;
        upload.textContent = 'Upload & import';
        if (files.length !== 1) {
            info.textContent = 'Select one piano score at a time.';
            return;
        }
        if (!/\.pdf$/i.test(file.name) || !file.size || file.size > 15 * 1024 * 1024) {
            info.textContent = 'Choose a nonempty .pdf up to 15 MiB.';
            return;
        }
        source = file;
        get('pdf-name').textContent = file.name;
        get('pdf-hint').textContent = file.size < 1048576 ? Math.ceil(file.size / 1024) + ' KiB' : (file.size / 1048576).toFixed(1) + ' MiB';
        get('pdf-browse').textContent = 'Change PDF';
        info.textContent = tools.audiveris ? 'Ready to import. The score will open in the player when recognition finishes.' : 'Choose the matching MusicXML file to review it alongside this PDF.';
        get('pair').hidden = tools.audiveris;
        upload.disabled = !tools.audiveris;
        if (tools.audiveris)
            upload.focus();
    }
    get('pdf-file').onchange = () => {
        selectPDF(get('pdf-file').files);
        get('pdf-file').value = '';
    };
    picker.ondragover = e => { e.preventDefault(); if (!picker.disabled)
        picker.classList.add('dragging'); };
    picker.ondragleave = () => picker.classList.remove('dragging');
    picker.ondrop = e => {
        e.preventDefault();
        picker.classList.remove('dragging');
        selectPDF(e.dataTransfer?.files || null);
    };
    upload.onclick = async () => {
        if (!source || upload.disabled)
            return;
        const file = source, signal = request.signal;
        picker.disabled = upload.disabled = true;
        get('pair').hidden = true;
        get('pdf-progress').hidden = false;
        upload.textContent = 'Importing…';
        get('pdf-browse').textContent = 'Processing locally';
        info.textContent = 'Checking the PDF on your computer…';
        try {
            info.textContent = 'Recognizing the printed score with Audiveris. This can take up to four minutes…';
            const result = await sendPDF(file, '/api/recognize', signal);
            const data = await result.blob();
            const ext = result.headers.get('X-Score-Extension') || '.mxl';
            const score = await readMusic(new File([data], file.name.slice(0, -4) + ext));
            if (signal.aborted)
                return;
            close();
            apply(score, file, 0);
        }
        catch (error) {
            if (signal.aborted)
                return;
            fail(error);
            get('pair').hidden = false;
            picker.disabled = upload.disabled = false;
            get('pdf-progress').hidden = true;
            upload.textContent = 'Retry import';
            get('pdf-browse').textContent = 'Change PDF';
        }
    };
    return {
        async openPDF() {
            start('Import PDF');
            const signal = request.signal;
            if (location.protocol === 'file:') {
                info.textContent = 'This is the offline player. For PDF recognition, run SetupPDF.cmd once and StartPianoFlow.cmd in your PianoFlow folder. Keep its terminal open. If the server is already running, use the link below.';
                get('server-link').hidden = false;
                return;
            }
            info.textContent = 'Checking local PDF tools…';
            try {
                const result = await fetch('/api/status', { signal });
                if (!result.ok)
                    throw Error();
                const status = await result.json();
                if (signal.aborted)
                    return;
                tools = status;
                if (!tools.pdfinfo) {
                    info.textContent = 'Run SetupPDF.cmd to install Poppler, then restart PianoFlow.';
                    return;
                }
                get('pdf-import').hidden = false;
                upload.hidden = !tools.audiveris;
                upload.textContent = 'Upload & import';
                info.textContent = tools.audiveris ? 'Select a printed piano score, up to 24 pages and 15 MiB. Recognition runs on this computer.' : 'Audiveris is missing. Run SetupPDF.cmd to enable automatic recognition. You can preview a PDF and pair it with MusicXML now.';
            }
            catch {
                if (!signal.aborted)
                    info.textContent = 'Start the local server with StartPianoFlow.cmd and use the tab it opens.';
            }
        },
        openEditor(score, file, index) {
            start('Review notes');
            source = file;
            if (file)
                void preview(1);
            edit(score, index);
        },
        destroy() { close(); panel.remove(); }
    };
}

const tones = {
    warm: 'Warm grand', felt: 'Soft felt', bright: 'Bright piano', electric: 'Electric piano', classic: 'Classic synth'
};
// Short-lived upper partials give the initial hammer sound. The two slightly
// detuned strings beneath them ring out for longer, especially on bass keys.
const voices = {
    warm: { attack: .005, hammer: .43, decay: 1.44, detune: 2.2 },
    felt: { attack: .014, hammer: .10, decay: 1.05, detune: 1.4 },
    bright: { attack: .003, hammer: .82, decay: 1.75, detune: 3.6 }
};
function synth() {
    let ctx, output, body, hammer;
    function init() {
        ctx = new AudioContext({ latencyHint: 'interactive' });
        output = ctx.createDynamicsCompressor();
        output.threshold.value = -13;
        output.ratio.value = 5;
        output.attack.value = .003;
        output.release.value = .18;
        output.connect(ctx.destination);
        const wave = (amps) => ctx.createPeriodicWave(new Float32Array(amps.length), new Float32Array(amps));
        body = wave([0, 1, .38, .15, .043, .018]);
        hammer = wave([0, 0, .65, .55, .33, .1, .19, .07, .04, .032, .026, .02, .012]);
    }
    return {
        now: () => ctx?.currentTime ?? 0,
        resume() { if (!ctx)
            init(); return ctx.resume(); },
        sound(midi, tone = 'warm') {
            const start = ctx.currentTime, f = 440 * 2 ** ((midi - 69) / 12);
            const gate = ctx.createGain(), sources = [];
            gate.connect(output);
            function layer(level, attack, decay) {
                const osc = ctx.createOscillator(), env = ctx.createGain();
                osc.frequency.value = f;
                env.gain.setValueAtTime(0, start);
                env.gain.linearRampToValueAtTime(level, start + attack);
                env.gain.setTargetAtTime(0, start + attack, decay);
                osc.connect(env).connect(gate);
                sources.push(osc);
                return osc;
            }
            if (tone === 'classic') {
                // Preserve the original triangle voice and envelope.
                const osc = ctx.createOscillator();
                gate.disconnect();
                gate.connect(ctx.destination);
                gate.gain.setValueAtTime(0, start);
                gate.gain.linearRampToValueAtTime(.085, start + .006);
                gate.gain.exponentialRampToValueAtTime(.009, start + 2);
                osc.type = 'triangle';
                osc.frequency.value = f;
                osc.connect(gate);
                sources.push(osc);
            }
            else if (tone === 'electric') {
                const carrier = layer(.11, .004, 2.1);
                const mod = ctx.createOscillator(), depth = ctx.createGain();
                mod.frequency.value = f * 2.001;
                depth.gain.setValueAtTime(f * 1.3, start);
                depth.gain.setTargetAtTime(0, start, .19);
                mod.connect(depth).connect(carrier.frequency);
                sources.push(mod);
            }
            else {
                const p = voices[tone], decay = p.decay * Math.min(2, (260 / f) ** .4);
                const direct = layer(.097, p.attack, decay), second = layer(.043, p.attack, decay * .78);
                direct.setPeriodicWave(body);
                second.setPeriodicWave(body);
                second.detune.value = p.detune;
                const strike = layer(.14 * p.hammer, .002, decay * .16);
                strike.setPeriodicWave(hammer);
                strike.detune.value = -1.2;
            }
            for (const source of sources)
                source.start(start);
            let stopped = false;
            return () => {
                if (stopped)
                    return;
                stopped = true;
                const t = ctx.currentTime, release = tone === 'classic' ? .012 : tone === 'felt' ? .03 : .055;
                if (typeof gate.gain.cancelAndHoldAtTime === 'function')
                    gate.gain.cancelAndHoldAtTime(t);
                else {
                    const level = gate.gain.value;
                    gate.gain.cancelScheduledValues(t);
                    gate.gain.setValueAtTime(level, t);
                }
                gate.gain.setTargetAtTime(0, t, release);
                for (const source of sources)
                    source.stop(t + release * 7);
            };
        }
    };
}


const previews = [3, 6, 8, 10];
const toneMenu = Object.entries(tones).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
const wordmark = `<svg viewBox="0 0 36 36" width="34" height="34" aria-hidden="true" fill="none" stroke-linecap="round" stroke-width="6">
  <path stroke="#83cdff" d="M4 15v14M13 6v19"/><path stroke="#ffd076" d="M22 11v19M31 6v14"/></svg>PianoFlow`;
function welcome(local) {
    return `<div id="welcome">
    <div class="brand">${wordmark}</div>
    <div class="intro">
      <div class="eyebrow">Piano practice</div>
      <h2>Play at <em>your</em><br>own pace.</h2>
      <p>See the notes coming, find the keys, and play along with one hand or both.</p>
      <fieldset><legend>How far ahead do you want to see?</legend>
        <div id="times">${previews.map(s => `<button value="${s}" aria-pressed="false">${s} sec</button>`).join('')}</div>
      </fieldset>
      <div class="sound-row"><label for="home-tone">Piano sound</label><select id="home-tone">${toneMenu}</select>
        <button id="listen" title="Preview a C major chord"><svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14"/></svg>Preview</button>
      </div>
      <button id="start">Start practice <span aria-hidden="true">→</span></button>
      <div class="start-files">Open a score <button id="home-xml">MusicXML</button>${local ? '<button id="home-pdf">PDF</button>' : ''}</div>
      <div id="home-message" role="status"></div>
    </div>
    <div class="hero"><canvas id="landscape" aria-hidden="true"></canvas></div>
  </div>`;
}
// Keep only a short piece identifier and a preset name in browser storage.
function soundKey(score) {
    let id = 0;
    function add(v) { id = (Math.imul(id, 31) + v) | 0; }
    for (const c of score.title)
        add(c.charCodeAt(0));
    for (const n of score.events) {
        add(n.midi);
        add(Math.round(n.start * 960));
        add(Math.round(n.duration * 960));
    }
    return 'pianoflow.tone.' + id;
}
// Original, offline artwork. Generate it only when the home screen changes size.
function paintCover(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h)
        return;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const g = canvas.getContext('2d');
    g.scale(dpr, dpr);
    let seed = 342;
    const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
    function gradient(y, depth, ...colors) {
        const fill = g.createLinearGradient(0, y, 0, y + depth);
        colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c));
        return fill;
    }
    function rect(x, y, width, height, r, fill) {
        g.fillStyle = fill;
        g.beginPath();
        g.roundRect(x, y, width, height, r);
        g.fill();
    }
    g.fillStyle = gradient(0, h, '#0a1020', '#192d55', '#646b99', '#e9a980', '#26385d', '#080e1b');
    g.fillRect(0, 0, w, h);
    const x = w * .66, y = h * .279, r = Math.min(w, h) * .061;
    const halo = g.createRadialGradient(x, y, r * .4, x, y, r * 5);
    halo.addColorStop(0, '#ffdeaabe');
    halo.addColorStop(.35, '#fbc69838');
    halo.addColorStop(1, '#ffdb9900');
    g.fillStyle = halo;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 480; i++) {
        g.fillStyle = 'rgba(236,241,255,' + random() * .8 + ')';
        const size = random() * 1.8;
        g.fillRect(random() * w, random() * h * .53, size, size);
    }
    g.fillStyle = '#ffedc9';
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fill();
    for (let j = 0; j < 4; j++) {
        g.fillStyle = ['#6a6783', '#454f75', '#27385c', '#14233f'][j];
        g.beginPath();
        g.moveTo(0, h);
        let noise = 0;
        for (let i = 0; i <= w + 3; i += 3) {
            const t = i / w;
            noise = noise * .89 + (random() - .5) * .011;
            const ridge = .043 * Math.sin(15 * t + 5 * j) + .016 * Math.cos(32 * t + j) + .009 * Math.sin(60 * t);
            g.lineTo(i, h * (.565 + j * .053 - .31 * Math.abs(t - .56) + ridge + noise));
        }
        g.lineTo(w, h);
        g.fill();
    }
    g.fillStyle = '#0c182e';
    for (let i = 0; i < w * .52; i++) {
        const cx = random() * w, edge = Math.abs(cx / w - .55);
        const base = h * (.82 - .38 * edge), size = h * (.06 + random() * .21) * (edge * 1.7 + .12);
        for (let k = 0; k < 9; k++) {
            const half = size * (k + 1) * .02;
            g.beginPath();
            g.moveTo(cx, base - size + size * k * .1);
            g.lineTo(cx + half, base - size * .69 + size * k * .1);
            g.lineTo(cx - half, base - size * .69 + size * k * .1);
            g.fill();
        }
    }
    g.fillStyle = gradient(h * .54, h * .3, '#0d1a3200', '#0b1428', '#080e1b');
    g.fillRect(0, h * .54, w, h * .46);
    const step = w / 21, line = .81 * h;
    for (let i = 0; i < 21; i++) {
        g.fillStyle = '#caddff15';
        g.fillRect(i * step, 0, 1, line);
        const white = gradient(line, h - line, '#bcc6d6', '#e5ebf3', '#fafbff');
        rect(i * step, line, step - 1, h - line, 3, i === 6 ? '#83ccff' : i === 11 || i === 14 ? '#ffd078' : white);
    }
    for (let i = 0; i < 21; i++)
        if (![2, 6].includes(i % 7)) {
            rect((i + .7) * step, line, .6 * step, (h - line) * .61, 3, gradient(line, h * .12, '#05070c', '#1e2532', '#05070c'));
        }
    for (const [i, t, d] of [[6, .67, .14], [8, .53, .09], [10, .37, .119], [8, .23, .07], [6, .1, .086], [11, .63, .18], [14, .63, .18], [16, .51, .066], [15, .4, .064], [17, .29, .067], [18, .13, .11], [15, .02, .06], [12, .48, .086], [10, .06, .085]]) {
        const color = i < 11 ? '#83ccff' : '#ffd078';
        g.shadowBlur = 12;
        g.shadowColor = color + '55';
        rect((i + .085) * step, h * t, step * .83, h * d, 6, gradient(h * t, h * d, color, i < 11 ? '#4396f2' : '#e99a35'));
        g.shadowBlur = 0;
        rect((i + .16) * step, h * t + 2, step * .68, 1.5, 1, '#ffffff88');
    }
}









function exercise() {
    const events = notes.map(n => ({ ...n, hand: n.hand }));
    const bars = [4, 2, 1, 4 / 3].map((length, i) => ({
        start: 4 * i, end: 4 * i + 4, meter: '4/4',
        marks: events.filter(n => Math.floor(n.start / 4) === i).map(n => ({
            at: n.start - 4 * i, length, hand: n.hand, voice: n.hand, staff: n.hand === 'left' ? 2 : 1,
            pitch: n.midi, step: Math.floor(n.midi / 12 - 1) * 7 + 'CDEFGAB'.indexOf(nameOf(n.midi)[0]),
            alter: 0, dots: 0, unit: i === 3 ? 2 : length, tuplet: i === 3 ? 3 : 0
        }))
    }));
    return { title: 'C major · Chord practice', bars, events, tempos: [{ at: 0, bpm: 80 }], notice: '' };
}
function mount(root, audio, publicBeta = false, browserPDF) {
    let closeReader;
    root.innerHTML = `
  ${welcome(!publicBeta || !!browserPDF)}
  <header><button id="home" class="brand" title="Return home" aria-label="PianoFlow home">${wordmark}</button>
    <div class="files">
      <button id="demo" hidden>Load drill</button>
      <button id="review-notes" hidden>Review notes</button>
      <input id="file" type="file" accept=".xml,.musicxml,.mxl" hidden>
      <button id="import">Import MusicXML</button>
      <button id="pdf-open">↑ Import PDF</button>
    </div>
  </header>
  <main>
    <section class="summary"><div class="track"><h1></h1><div id="message" role="status"></div></div>
      <div id="hands"><button data-hand="both">Both hands</button><button data-hand="left">● Left</button><button data-hand="right">● Right</button></div>
    </section>
    <article class="transport">
      <section class="navigation">
        <div><b id="measure"></b><span id="tempo"></span><button id="show-sheet" aria-pressed="false">Sheet music</button></div>
        <div><label>Range <select id="from" aria-label="First measure"></select> – <select id="to" aria-label="Last measure"></select></label>
        <button id="single">One bar</button><button id="all">All bars</button></div>
      </section>
      <div id="sheet" aria-label="Sheet music" hidden></div>
      <input type="range" id="seek" aria-label="Playback position" min="0" step="any" value="0">
      <section class="controls">
        <div><button id="prev" title="Previous measure">❮</button><button id="restart" title="Restart">↺</button>
          <button id="play">▶ Play</button><button id="stop" title="Stop">■</button><button id="next" title="Next measure">❯</button></div>
        <div><button id="lead" aria-pressed="true" title="Give the first notes time to fall before playing">Lead-in</button>
          <button id="loop" aria-pressed="false">↻ Loop</button>
          <select id="speed" aria-label="Playback speed"><option>0.5×</option><option>0.75×</option><option selected>1×</option><option>1.25×</option></select></div>
      </section>
    </article>
    <section class="preferences">
      <div><label>See ahead <select id="ahead">${previews.map(s => `<option value="${s}">${s} sec</option>`).join('')}</select></label>
      <label>Sound <select id="tone">${toneMenu}</select></label>
      <button id="preview">Preview</button></div>
      <span id="countdown"></span>
    </section>
    <article class="instrument"><div id="scroll"><div id="stage"><div id="roll"></div><div id="keyboard"></div></div></div></article>
    <section class="footer">
      <div class="view-options">
        <label><input type="checkbox" id="labels" checked> Key labels</label>
        <select id="fit" aria-label="Keyboard view"><option value="piece">Fit piece</option><option value="full">88 keys</option></select>
        <button id="focus" aria-pressed="false">Focus view</button>
      </div>
      <div id="sounding" aria-label="Current pitches"><span id="left-pitches"></span><span id="right-pitches"></span></div>
      <span id="status"></span>
    </section>
  </main>`;
    const el = (id) => root.querySelector('#' + id);
    const landscape = root.querySelector('#landscape');
    if (publicBeta) {
        if (!browserPDF) {
            el('pdf-open').remove();
            el('import').classList.add('primary-import');
        }
        el('home').insertAdjacentHTML('afterend', '<small class="beta">WEB BETA</small>');
    }
    let score = exercise(), clock = tempoClock(score.tempos);
    let beat = 0, base = 0, time = 0, speed = 1, playing = false, loop = false, first = 0, last = 0, frame = 0;
    let hand = 'both';
    let follow;
    let pending = 0, loadId = 0, swapped = false, dirty = true;
    const voices = new Map(), held = new Map();
    const blocks = new Map();
    let rollNotes = [], lookAhead = 6;
    let tone = 'warm', pieceKey = '', lead = true, remaining = 0, ready = true;
    let previewTimer = 0, previewId = 0, previewStops = [];
    function saved(key) {
        try {
            return localStorage.getItem(key);
        }
        catch {
            return null;
        }
    }
    function remember(key, value) {
        try {
            localStorage.setItem(key, value);
        }
        catch { /* Private mode may disable storage. */ }
    }
    function setTone(value, save = true) {
        tone = Object.hasOwn(tones, value) ? value : 'warm';
        el('tone').value = el('home-tone').value = tone;
        if (save)
            remember(pieceKey, tone);
    }
    function stopPreview() {
        previewId++;
        clearTimeout(previewTimer);
        previewStops.forEach(stop => stop());
        previewStops = [];
    }
    async function preview() {
        pause();
        const id = ++previewId;
        try {
            await audio.resume();
            if (id !== previewId)
                return;
            previewStops = [60, 64, 67].map(m => audio.sound(m, tone));
            previewTimer = window.setTimeout(stopPreview, 1500);
        }
        catch {
            update(el('welcome').hidden ? 'message' : 'home-message', 'Enable audio in your browser and try again.');
        }
    }
    function enter() {
        stopPreview();
        el('welcome').hidden = true;
        root.classList.remove('at-home');
        fitKeyboard();
    }
    function home() {
        silence();
        el('welcome').hidden = false;
        root.classList.add('at-home');
        update('start', el('demo').hidden ? 'Start practice →' : 'Resume practice →');
        update('home-message', '');
        paintCover(landscape);
    }
    const from = () => score.bars[first].start, to = () => score.bars[last].end;
    const current = () => Math.min(last, indexAt(score.bars, beat, b => b.start));
    function off() { voices.forEach(stop => stop()); voices.clear(); }
    function anchor(value, prepare = false, delay = 0) {
        dirty = true;
        beat = value;
        ready = prepare && !playing;
        remaining = prepare && playing && lead ? lookAhead : delay;
        base = clock.seconds(value) - remaining * speed;
        time = audio.now();
        off();
    }
    function range(a, b) {
        first = a;
        last = b;
        el('from').value = String(a);
        el('to').value = String(b);
        el('seek').min = String(from());
        el('seek').max = String(to());
        anchor(from(), true);
    }
    function jump(i) {
        if (i < 0 || i >= score.bars.length)
            return;
        if (i < first || i > last) {
            if (first === last)
                range(i, i);
            else
                range(0, score.bars.length - 1);
        }
        anchor(score.bars[i].start, true);
    }
    function pause() { pending++; playing = false; dirty = true; off(); stopPreview(); }
    function selectHand() {
        rollNotes = layoutRoll(score.events, hand);
        dirty = true;
        root.querySelectorAll('[data-hand]').forEach(b => {
            b.classList.toggle('on', hand === b.dataset.hand);
            b.setAttribute('aria-pressed', String(hand === b.dataset.hand));
        });
        el('sheet').dataset.hand = hand;
    }
    function showSheet() {
        follow = scoreStrip(el('sheet'), score.bars, jump);
        selectHand();
    }
    let originalPDF;
    function load(next, imported, file, editing = false) {
        pause();
        originalPDF = file;
        el('review-notes').hidden = !imported;
        score = next;
        clock = tempoClock(score.tempos);
        if (!editing)
            pieceKey = soundKey(score);
        setTone(saved(pieceKey) ?? (imported ? tone : 'warm'));
        hand = 'both';
        swapped = false;
        root.querySelector('h1').textContent = score.title;
        el('message').textContent = score.notice || (publicBeta && !imported
            ? browserPDF ? 'Press Play to try the drill, or import MusicXML or a printed PDF on this device.'
                : 'Press Play to try the drill, or open a MusicXML file on this device. PDF recognition is available in the desktop version.'
            : '');
        el('message').classList.toggle('intro', publicBeta && !imported);
        el('demo').hidden = !imported;
        const options = score.bars.map((_, i) => `<option value="${i}">${i + 1}</option>`).join('');
        el('from').innerHTML = options;
        el('to').innerHTML = options;
        range(0, score.bars.length - 1);
        showSheet();
        el('status').innerHTML = imported ? 'Hands by staff · <button id="swap">Swap hands</button>' : 'Practice drill · 88 keys';
        if (imported)
            el('swap').onclick = () => {
                const flip = (h) => h === 'left' ? 'right' : 'left';
                off();
                for (const e of score.events)
                    e.hand = flip(e.hand);
                for (const bar of score.bars)
                    for (const m of bar.marks)
                        m.hand = flip(m.hand);
                swapped = !swapped;
                el('swap').textContent = swapped ? 'Restore hands' : 'Swap hands';
                el('roll').replaceChildren();
                blocks.clear();
                showSheet();
            };
        if (imported)
            enter();
        else
            fitKeyboard();
    }
    const review = reviewPanel(root, (next, file, index) => {
        load(next, true, file, reviewing);
        jump(index);
    });
    let reviewing = false;
    if (!publicBeta || browserPDF)
        el('home-pdf').onclick = el('pdf-open').onclick = () => {
            pause();
            stopPreview();
            reviewing = false;
            loadId++;
            if (browserPDF)
                closeReader = browserPDF(file => void importMusic(file, true));
            else
                void review.openPDF();
        };
    el('review-notes').onclick = () => { pause(); reviewing = true; loadId++; review.openEditor(score, originalPDF, current()); };
    el('home-xml').onclick = () => el('file').click();
    el('start').onclick = enter;
    el('home').onclick = home;
    el('import').onclick = () => el('file').click();
    el('file').onchange = () => {
        const file = el('file').files?.[0];
        if (file)
            return importMusic(file);
    };
    async function importMusic(file, recognized = false) {
        const id = ++loadId;
        el('file').value = '';
        pause();
        el('message').classList.remove('intro');
        el('message').textContent = 'Reading score locally…';
        update('home-message', 'Reading score locally…');
        try {
            const next = await readMusic(file);
            if (recognized)
                next.notice = ('PDF beta · Check pitches and timing. Use Review notes to fix pitches or hands. ' + next.notice).trim();
            if (id === loadId)
                load(next, true);
        }
        catch (error) {
            if (id === loadId) {
                const message = error instanceof Error ? error.message : 'Could not read the score.';
                update('message', message);
                update('home-message', message);
            }
        }
    }
    el('demo').onclick = () => { loadId++; load(exercise(), false); };
    el('from').onchange = () => range(+el('from').value, Math.max(+el('from').value, last));
    el('to').onchange = () => range(Math.min(first, +el('to').value), +el('to').value);
    el('single').onclick = () => range(current(), current());
    el('all').onclick = () => range(0, score.bars.length - 1);
    el('prev').onclick = () => jump(current() - 1);
    el('next').onclick = () => jump(current() + 1);
    el('restart').onclick = () => anchor(from(), true);
    el('stop').onclick = () => { pause(); anchor(from(), true); };
    el('play').onclick = async () => {
        if (playing)
            return pause();
        stopPreview();
        const id = ++pending;
        try {
            await audio.resume();
            if (id === pending) {
                playing = true;
                anchor(beat >= to() ? from() : beat, ready || beat >= to(), remaining);
            }
        }
        catch {
            el('message').textContent = 'Enable audio in your browser and try again.';
        }
    };
    el('loop').onclick = () => {
        loop = !loop;
        el('loop').classList.toggle('on', loop);
        el('loop').setAttribute('aria-pressed', String(loop));
    };
    el('speed').onchange = () => { speed = parseFloat(el('speed').value); anchor(beat, ready, remaining); };
    el('seek').oninput = () => anchor(Math.max(from(), Math.min(to(), +el('seek').value)));
    root.querySelectorAll('[data-hand]').forEach(b => {
        b.onclick = () => { hand = b.dataset.hand; off(); selectHand(); };
    });
    el('labels').onchange = () => {
        el('keyboard').classList.toggle('hide', !el('labels').checked);
        el('roll').classList.toggle('no-labels', !el('labels').checked);
    };
    function fitKeyboard() {
        const scroll = el('scroll'), stage = el('stage');
        const fit = el('fit').value === 'piece';
        let low = 52, high = 0;
        for (const n of score.events) {
            const k = keys[n.midi - 21];
            low = Math.min(low, k.x);
            high = Math.max(high, k.x + k.w);
        }
        const count = fit ? Math.min(52, Math.max(24, Math.ceil(high - low) + 4)) : 52;
        // Keep the entire instrument scrollable while enlarging the score's register.
        stage.style.width = Math.max(fit ? 20 * 52 : 884, scroll.clientWidth * 52 / count) + 'px';
        const center = fit ? (low + high) / 2 : 26;
        scroll.scrollLeft = center * stage.offsetWidth / 52 - scroll.clientWidth / 2;
        dirty = true;
    }
    el('fit').onchange = fitKeyboard;
    function setAhead(value) {
        lookAhead = previews.includes(value) ? value : 6;
        el('ahead').value = String(lookAhead);
        el('roll').style.setProperty('--beat-height', 100 / lookAhead + '%');
        for (const b of root.querySelectorAll('#times button'))
            b.setAttribute('aria-pressed', String(+b.value === lookAhead));
        remember('pianoflow.ahead', String(lookAhead));
        if (remaining > 0)
            anchor(beat, false, Math.min(lookAhead, remaining));
        dirty = true;
    }
    for (const b of root.querySelectorAll('#times button'))
        b.onclick = () => setAhead(+b.value);
    el('ahead').onchange = () => setAhead(+el('ahead').value);
    el('home-tone').onchange = () => { setTone(el('home-tone').value); void preview(); };
    el('tone').onchange = () => { stopPreview(); off(); setTone(el('tone').value); if (!playing)
        void preview(); };
    el('listen').onclick = el('preview').onclick = preview;
    el('lead').onclick = () => {
        lead = !lead;
        el('lead').setAttribute('aria-pressed', String(lead));
        if (!lead && remaining > 0)
            anchor(beat);
        if (lead && !playing && beat === from())
            ready = true;
        dirty = true;
    };
    el('show-sheet').onclick = () => {
        const show = el('sheet').hidden;
        el('sheet').hidden = !show;
        el('show-sheet').setAttribute('aria-pressed', String(show));
        if (show)
            showSheet();
        dirty = true;
    };
    el('focus').onclick = () => {
        const focus = root.classList.toggle('focused');
        el('focus').setAttribute('aria-pressed', String(focus));
        update('focus', focus ? 'Exit focus' : 'Focus view');
        fitKeyboard();
    };
    const buttons = keys.map(k => {
        const b = document.createElement('button');
        b.style.left = k.x * 100 / 52 + '%';
        b.style.width = k.w * 100 / 52 + '%';
        b.className = k.dark ? 'black' : 'white';
        b.title = nameOf(k.midi);
        b.setAttribute('aria-label', b.title);
        if (k.midi % 12 === 0)
            b.textContent = b.title;
        b.onpointerdown = e => {
            b.setPointerCapture(e.pointerId);
            void audio.resume();
            held.set(e.pointerId, audio.sound(k.midi, tone));
            b.classList.add('held');
        };
        b.onlostpointercapture = e => {
            held.get(e.pointerId)?.();
            held.delete(e.pointerId);
            b.classList.remove('held');
        };
        el('keyboard').append(b);
        return b;
    });
    function paintRoll() {
        const roll = el('roll'), height = roll.clientHeight, whiteWidth = roll.clientWidth / 52;
        const seconds = clock.seconds(beat) - remaining * speed;
        const until = Math.min(to(), clock.beat(seconds + lookAhead * speed));
        const keep = new Set();
        for (const n of rollNotes) {
            if (n.start >= until - 1e-7)
                break;
            if (n.end <= beat + 1e-7)
                continue;
            keep.add(n);
            let d = blocks.get(n);
            const pitch = nameOf(n.midi);
            if (!d) {
                d = document.createElement('div');
                d.className = n.hand;
                d.dataset.midi = String(n.midi);
                d.title = pitch + ' · ' + (n.hand === 'both' ? 'Both hands' : n.hand === 'left' ? 'Left hand' : 'Right hand');
                d.style.left = 'calc(' + ((n.center - n.width / 2) * 100 / 52) + '% + 1px)';
                d.style.width = 'calc(' + (n.width * 100 / 52) + '% - 2px)';
                roll.append(d);
                blocks.set(n, d);
            }
            // Use the tempo map for both endpoints so tempo changes never move the strike.
            const start = clock.seconds(Math.max(n.start, remaining > 0 ? beat : from()));
            const box = blockBox({ ...n, start, end: clock.seconds(n.end) }, seconds, clock.seconds(to()), height, lookAhead * speed);
            d.style.height = box.height + 'px';
            d.style.bottom = box.bottom + 'px';
            d.classList.toggle('striking', !remaining && n.start <= beat);
            const width = n.width * whiteWidth - 2;
            const sharp = keys[n.midi - 21].dark;
            const label = box.height < 16 || width < (sharp ? 16 : 10) ? '' :
                width >= (sharp ? 27 : 22) ? pitch : pitch.slice(0, -1);
            if (d.textContent !== label)
                d.textContent = label;
        }
        blocks.forEach((d, n) => { if (!keep.has(n)) {
            d.remove();
            blocks.delete(n);
        } });
    }
    function update(id, text) {
        if (el(id).textContent !== text)
            el(id).textContent = text;
    }
    function draw() {
        if (!playing && !dirty) {
            frame = requestAnimationFrame(draw);
            return;
        }
        dirty = false;
        if (playing) {
            const seconds = base + (audio.now() - time) * speed;
            const end = clock.seconds(to());
            const next = position(seconds, clock.seconds(from()), end, loop);
            remaining = Math.max(0, (clock.seconds(beat) - seconds) / speed);
            if (remaining > 0) { /* Hold the score cursor while the initial notes descend. */ }
            else if (!loop && seconds >= end) {
                beat = to();
                pause();
            }
            else {
                beat = clock.beat(next);
                if (seconds >= end) {
                    off();
                    base = next;
                    time = audio.now();
                }
            }
        }
        const live = remaining > 0 || beat >= to() ? [] : active(score.events, beat, hand);
        voices.forEach((stop, n) => { if (!live.includes(n)) {
            stop();
            voices.delete(n);
        } });
        if (playing)
            for (const n of live)
                if (!voices.has(n))
                    voices.set(n, audio.sound(n.midi, tone));
        const colors = new Map();
        for (const n of live) {
            const prev = colors.get(n.midi);
            colors.set(n.midi, prev && prev !== n.hand ? 'both' : n.hand);
        }
        buttons.forEach((b, i) => {
            const color = colors.get(i + 21) || '';
            if (b.dataset.active !== color) {
                b.dataset.active = color;
                const k = keys[i];
                b.textContent = color ? (k.dark ? b.title.slice(0, -1) : b.title) : k.midi % 12 === 0 ? b.title : '';
            }
        });
        for (const side of ['left', 'right']) {
            const pitches = [...colors.keys()].filter(m => colors.get(m) === side || colors.get(m) === 'both').sort((a, b) => a - b);
            update(side + '-pitches', pitches.length ? (side === 'left' ? 'L  ' : 'R  ') + pitches.map(nameOf).join('  ') : '');
        }
        paintRoll();
        const i = current();
        follow(i, beat);
        update('measure', 'Measure ' + (i + 1) + ' / ' + score.bars.length);
        update('countdown', remaining > 0 ? 'Starts in ' + Math.ceil(remaining) + 's' : ready && lead ? lookAhead + 's lead-in' : '');
        update('tempo', Math.round(clock.bpm(beat) * speed) + ' BPM · ' + score.bars[i].meter);
        update('play', playing ? 'Ⅱ Pause' : '▶ Play');
        el('seek').value = String(beat);
        frame = requestAnimationFrame(draw);
    }
    function silence() { pause(); held.forEach(stop => stop()); held.clear(); buttons.forEach(b => b.classList.remove('held')); }
    function resize() { if (el('welcome').hidden)
        fitKeyboard();
    else
        paintCover(landscape); }
    window.addEventListener('resize', resize);
    window.addEventListener('blur', silence);
    setAhead(Number(saved('pianoflow.ahead')));
    load(score, false);
    home();
    draw();
    if (!publicBeta && location.protocol === 'http:' && location.hash === '#import-pdf') {
        history.replaceState(null, '', location.pathname + location.search);
        void review.openPDF();
    }
    return () => { loadId++; closeReader?.(); review.destroy(); cancelAnimationFrame(frame); silence(); window.removeEventListener('blur', silence); window.removeEventListener('resize', resize); };
}

mount(document.getElementById("root"),synth(),true)
