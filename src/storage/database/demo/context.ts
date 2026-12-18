import {createHash} from 'node:crypto';

/** 日期均以同一北京时间为准。随机数仅用于抽题、编排和模拟练习。 */
export function context(seed: string, now = Date.now()) {
  const local = now + 8 * 3_600_000;
  const date = (day: number) => new Date(local + day * 86_400_000).toISOString().slice(0,10);
  const at = (day: number, time: string) => date(day) + 'T' + time + ':00+08:00';
  let state = createHash('sha256').update(seed).digest().readUInt32LE(0);
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const int = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  return { date, at, now, random, int, hour: new Date(local).getUTCHours() };
}

export type DemoContext = ReturnType<typeof context>;
