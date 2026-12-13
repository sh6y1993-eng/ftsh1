import fs from 'fs';
import path from 'path';

let passed = 0, failed = 0;
const check = (name, ok) => { if (ok) { passed++; console.log(`✅ PASS [Link] ${name}`); } else { failed++; console.log(`❌ FAIL [Link] ${name}`); } };
const read = f => fs.readFileSync(path.resolve(f), 'utf-8');

// ---- «تذكرني»: real util with in-memory storage
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.localStorage = mem();
globalThis.sessionStorage = mem();
const rm = await import('../src/utils/rememberMe.ts');

check('remember-me defaults to ON (nothing saved yet)', rm.getRememberMePreference() === true);
localStorage.setItem('fatteshha_active_user', 'alice');
localStorage.setItem('fatteshha_active_token', 'tok');
rm.applyRememberMe(true, 'alice');
globalThis.sessionStorage = mem(); // app restarted
rm.enforceRememberMeOnLaunch();
check('remember ON: the session survives an app restart', localStorage.getItem('fatteshha_active_user') === 'alice' && rm.getRememberedUsername() === 'alice');

rm.applyRememberMe(false, 'alice');
check('remember OFF: the username is not kept', rm.getRememberedUsername() === '');
rm.enforceRememberMeOnLaunch();
check('remember OFF: same app run keeps the session (sessionStorage still alive)', localStorage.getItem('fatteshha_active_user') === 'alice');
globalThis.sessionStorage = mem(); // app restarted
rm.enforceRememberMeOnLaunch();
check('remember OFF: after an app restart the saved session is cleared', localStorage.getItem('fatteshha_active_user') === null && localStorage.getItem('fatteshha_active_token') === null);

const auth = read('src/screens/AuthScreen.tsx');
check('login form has the «تذكرني» checkbox wired to applyRememberMe', /data-testid="remember-me"/.test(auth) && /applyRememberMe\(rememberMe, cleanUser\)/.test(auth));
check('guest / Apple / register logins reset remember-me to ON (never leave a stale OFF)', (auth.match(/applyRememberMe\(true\)/g) || []).length >= 4);
check('enforceRememberMeOnLaunch runs before the app starts', /enforceRememberMeOnLaunch\(\);\s*startDeviceClassTracking/.test(read('src/main.tsx')));

// ---- server
const srv = read('server.ts');
const emailRoute = srv.slice(srv.indexOf("app.post('/api/auth/link-email'"), srv.indexOf("app.post('/api/auth/link-apple'"));
const appleRoute = srv.slice(srv.indexOf("app.post('/api/auth/link-apple'"), srv.indexOf('// Permanent Account Deletion'));
check('link-email requires the signed-in owner (requireVerifiedRequestUser)', /requireVerifiedRequestUser\(req, res, username\)/.test(emailRoute));
check('link-email rejects an e-mail that already belongs to another account', /EMAIL_IN_USE/.test(emailRoute));
check('link-email demands a 6+ char password and a valid e-mail', /password\.trim\(\)\.length < 6/.test(emailRoute) && /LINK_EMAIL_RE\.test\(cleanEmail\)/.test(emailRoute));
check('guest link needs a real username (3-20, no guest_ prefix, moderated, not taken or deleted)',
  /\[a-z0-9_\]\{3,20\}/.test(emailRoute) && /startsWith\('guest_'\)/.test(emailRoute) && /checkTextModeration\(wanted/.test(emailRoute) && /USERNAME_TAKEN/.test(emailRoute) && /isTombstonedUsername\(wanted\)/.test(emailRoute));
check('guest progress moves with the account (same record, same id) and a new token is issued', /moveUserRecordToUsername\(user, finalUsername\)/.test(emailRoute) && /createAuthToken\(linked\.username, linked\.id\)/.test(emailRoute));
check('moveUserRecordToUsername keeps the record (id/progress) and deletes only the old key', /delete db\.users\[oldUsername\];[\s\S]{0,120}user\.username = newUsername;[\s\S]{0,80}db\.users\[newUsername\] = user;/.test(srv));
check('an account that already has an e-mail cannot be re-linked by someone holding only a token', /ALREADY_LINKED/.test(emailRoute));
check('link-apple verifies the Apple signature (verifyAppleIdentityToken) before anything', /verifyAppleIdentityToken\(/.test(appleRoute) && appleRoute.indexOf('verifyAppleIdentityToken') < appleRoute.indexOf('appleSub = sub'));
check('link-apple refuses an Apple id already bound to another account (no takeover)', /APPLE_IN_USE/.test(appleRoute) && /u\.appleSub === sub/.test(appleRoute));
check('link-apple never uses the Apple e-mail to find or merge accounts', !/find\([^)]*email/.test(appleRoute.replace(/const taken[\s\S]*?\);/, '')));
check('the Apple subject stays on the server (only hasAppleLink is sent to the app)', /hasAppleLink/.test(read('src/engine/serverSecurity.ts')) && /appleSub: _appleSub/.test(read('src/engine/serverSecurity.ts')));

// ---- client
const svc = read('src/services/supabaseClient.ts');
check('after linking, the old guest identity is removed from the device (never revived)', /localStorage\.removeItem\('fatteshha_guest_id'\)/.test(svc) && /delete map\[prevKey\]/.test(svc));
const card = read('src/components/LinkAccountCard.tsx');
check('settings has the link-account card', /<LinkAccountCard user=\{user\} onUpdateUser=\{onUpdateUser\} \/>/.test(read('src/screens/SettingsScreen.tsx')));
check('card: guests are told progress is on this device only, and get e-mail + Apple options', /تقدمك محفوظ على هذا الجهاز فقط/.test(card) && /link-email-open/.test(card) && /link-apple/.test(card));
check('card: Apple linking is offered only inside the iPhone app', /const canApple = isNativeIOSApp\(\)/.test(card));
check('card: inputs use text >= 16px (text-base) so iOS does not zoom', (card.match(/text-base/g) || []).length >= 3);

console.log(`\n=== ACCOUNT LINKING SUMMARY: ${passed}/${passed + failed} PASSED ===`);
process.exit(failed ? 1 : 0);
