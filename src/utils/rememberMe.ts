// «تذكرني» في صفحة تسجيل الدخول:
// - مفعّل (الافتراضي): اللاعب يبقى داخل حسابه كل ما فتح اللعبة.
// - غير مفعّل: يُطلب منه تسجيل الدخول من جديد كل ما انفتح التطبيق من الصفر (بعد إغلاقه).
const FLAG_KEY = 'fatteshha_remember_me';
const USERNAME_KEY = 'fatteshha_remembered_username';
const ALIVE_KEY = 'fatteshha_session_alive';

export function getRememberMePreference(): boolean {
  try {
    return localStorage.getItem(FLAG_KEY) !== '0';
  } catch {
    return true;
  }
}

export function getRememberedUsername(): string {
  try {
    return localStorage.getItem(USERNAME_KEY) || '';
  } catch {
    return '';
  }
}

/** Called right after a successful login. `username` is only stored when remember is on. */
export function applyRememberMe(remember: boolean, username?: string): void {
  try {
    localStorage.setItem(FLAG_KEY, remember ? '1' : '0');
    if (remember && username) {
      localStorage.setItem(USERNAME_KEY, username);
    } else {
      localStorage.removeItem(USERNAME_KEY);
    }
    sessionStorage.setItem(ALIVE_KEY, '1');
  } catch {
    /* ignore */
  }
}

/** Run once at app start, before the app reads the saved session. */
export function enforceRememberMeOnLaunch(): void {
  try {
    const alive = sessionStorage.getItem(ALIVE_KEY) === '1';
    if (!alive && localStorage.getItem(FLAG_KEY) === '0') {
      localStorage.removeItem('fatteshha_active_user');
      localStorage.removeItem('fatteshha_active_token');
    }
    sessionStorage.setItem(ALIVE_KEY, '1');
  } catch {
    /* ignore */
  }
}
