// وضع «الخط الكبير» لكبار السن والشاشات الكبيرة: يكبّر النصوص وحروف الشبكة في كل اللعبة.
const KEY = 'fatteshha_big_text';

export function isBigTextEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function applyBigText(enabled: boolean): void {
  try {
    document.documentElement.classList.toggle('big-text', enabled);
  } catch {
    /* ignore */
  }
}

export function setBigTextEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEY, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
  applyBigText(enabled);
}
