// Compact binary LAN codec for Hero Isle (zero-GC DataView packing for 1,000+ mobs & 8 LAN players).
// Mob type indices are derived automatically from Object.keys(MOB) in deterministic order so any future mob works immediately.

export const OP_MOBS = 1; // Host -> All guests: packed mob delta/full snapshot
export const OP_POS = 2;  // Guest -> Host: 10-byte position/heading update
export const OP_CAST = 3; // Guest -> Host: 4-byte instant ability cast

const POS_SCALE = 256; // +/-128 world units at ~0.004u precision
const PI2 = Math.PI * 2;
const encAng = (a) => Math.round((((a % PI2) + PI2) % PI2) / PI2 * 255) & 255;
const decAng = (b) => (b / 255) * PI2;
const clampI16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v)));

export const createNetCodec = (MOB, STATES) => {
  const types = Object.keys(MOB).sort();
  const typeToId = new Map(types.map((k, i) => [k, i]));
  const stateToId = new Map(STATES.map((k, i) => [k, i]));

  let scratch = new ArrayBuffer(32768);
  let dv = new DataView(scratch);

  // Encode mob snapshot.
  // Header (8 bytes): [op=1, target=0(all), from=0, flags(bit0=keyframe), count(u16), keySeq(u16)]
  //   keyframe: lists every living mob and gets a new keySeq. Deltas carry the keySeq of the keyframe they were built on.
  // Record: flags byte = bit0 isNew (type + maxHp follow), bits 1..4 = state index
  //   living delta (12 bytes): [flags(u8), id(u16), x(i16), z(i16), ry(u8), hp(u32)]
  //   living new   (17 bytes): the delta plus [type(u8), maxHp(u32)]
  //   dead removal  (3 bytes): [flags(u8), id(u16)]  (sent once, so a killed mob leaves every screen at once)
  const deadId = stateToId.get('dead') ?? 0;
  const encodeMobs = (mobs, full, lastStateMap, keySeq = 0) => {
    if (mobs.length > 0xffff) throw new RangeError('Mob count exceeds snapshot format');
    const capacity = 8 + mobs.length * 17;
    if (capacity > scratch.byteLength) {
      scratch = new ArrayBuffer(Math.max(capacity, scratch.byteLength * 2));
      dv = new DataView(scratch);
    }
    if (full) lastStateMap.clear();
    let off = 8, count = 0;
    for (const m of mobs) {
      const st = stateToId.get(m.state) ?? 0;
      if (m.state === 'dead') {
        const prev = lastStateMap.get(m.id);
        if (full || (prev && prev.st === deadId)) continue;
        dv.setUint8(off, (deadId & 15) << 1); off += 1;
        dv.setUint16(off, m.id & 0xffff, true); off += 2;
        lastStateMap.set(m.id, { st: deadId });
        count++;
        continue;
      }
      const qx = clampI16(m.x * POS_SCALE), qz = clampI16(m.z * POS_SCALE), qry = encAng(m.ry);
      const hp = Math.max(0, Math.round(m.hp));
      const prev = lastStateMap.get(m.id);
      const isNew = !prev || full;
      if (!isNew && prev.qx === qx && prev.qz === qz && prev.qry === qry && prev.st === st && prev.hp === hp) continue;
      const flags = (isNew ? 1 : 0) | ((st & 15) << 1);
      dv.setUint8(off, flags); off += 1;
      dv.setUint16(off, m.id & 0xffff, true); off += 2;
      dv.setInt16(off, qx, true); off += 2;
      dv.setInt16(off, qz, true); off += 2;
      dv.setUint8(off, qry); off += 1;
      dv.setUint32(off, hp, true); off += 4;
      if (isNew) {
        dv.setUint8(off, typeToId.get(m.type) ?? 0); off += 1;
        dv.setUint32(off, Math.max(1, Math.round(m.max)), true); off += 4;
      }
      lastStateMap.set(m.id, { qx, qz, qry, st, hp });
      count++;
    }
    dv.setUint8(0, OP_MOBS);
    dv.setUint8(1, 0); // target 0 = broadcast to all guests
    dv.setUint8(2, 0); // filled by relay with sender id
    dv.setUint8(3, full ? 1 : 0);
    dv.setUint16(4, count, true);
    dv.setUint16(6, keySeq & 0xffff, true);
    return scratch.slice(0, off);
  };

  const decodeMobs = (buf) => {
    const view = new DataView(buf);
    const full = (view.getUint8(3) & 1) === 1;
    const count = view.getUint16(4, true), keySeq = view.getUint16(6, true);
    const list = [];
    let off = 8;
    for (let i = 0; i < count; i++) {
      const flags = view.getUint8(off); off += 1;
      const isFull = (flags & 1) === 1;
      const stIdx = (flags >> 1) & 15;
      const id = view.getUint16(off, true); off += 2;
      if (STATES[stIdx] === 'dead') { list.push({ id, isFull: false, type: null, st: 'dead', x: 0, z: 0, ry: 0, hp: 0, max: 0 }); continue; }
      const x = view.getInt16(off, true) / POS_SCALE; off += 2;
      const z = view.getInt16(off, true) / POS_SCALE; off += 2;
      const ry = decAng(view.getUint8(off)); off += 1;
      const hp = view.getUint32(off, true); off += 4;
      let type = null, max = 0;
      if (isFull) {
        type = types[view.getUint8(off)] || types[0]; off += 1;
        max = view.getUint32(off, true); off += 4;
      }
      list.push({ id, isFull, type, st: STATES[stIdx] || 'chase', x, z, ry, hp, max });
    }
    return { full, keySeq, list };
  };

  const encodePos = (x, z, ry, ep) => {
    const b = new ArrayBuffer(10), v = new DataView(b);
    v.setUint8(0, OP_POS);
    v.setUint8(1, 1); // target 1 = host
    v.setUint8(2, 0);
    v.setInt16(3, clampI16(x * POS_SCALE), true);
    v.setInt16(5, clampI16(z * POS_SCALE), true);
    v.setUint8(7, encAng(ry));
    v.setUint16(8, ep & 0xffff, true);
    return b;
  };

  const decodePos = (buf) => {
    const v = new DataView(buf);
    return {
      from: v.getUint8(2),
      x: v.getInt16(3, true) / POS_SCALE,
      z: v.getInt16(5, true) / POS_SCALE,
      ry: decAng(v.getUint8(7)),
      ep: v.getUint16(8, true),
    };
  };

  const encodeCast = (slotIdx) => {
    const b = new ArrayBuffer(4), v = new DataView(b);
    v.setUint8(0, OP_CAST);
    v.setUint8(1, 1); // target 1 = host
    v.setUint8(2, 0);
    v.setUint8(3, slotIdx & 255);
    return b;
  };

  const decodeCast = (buf) => {
    const v = new DataView(buf);
    return { from: v.getUint8(2), i: v.getUint8(3) };
  };

  return { encodeMobs, decodeMobs, encodePos, decodePos, encodeCast, decodeCast };
};
