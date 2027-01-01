import { nanoid } from 'nanoid';

export const newId = (): string => nanoid(10);

/** 由字符串生成稳定正整数（用于 rough.js seed） */
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2147483647;
}
