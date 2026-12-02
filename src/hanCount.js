/** 只計算漢字的字數：不計標點、空白與英數 */
export function countHanChars(text) {
  const matches = text.match(/\p{Script=Han}/gu);
  return matches ? matches.length : 0;
}
