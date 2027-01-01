// Private voice chat: access rules (pure engine) + server / client wiring checks.
import fs from 'node:fs';
import {
  emptyVoice, isVoiceEnabled, canVoiceTalk, setVoiceEnabled, linkVoicePeers, unlinkVoicePeers,
  validateVoiceSignal, voiceViewForClient, VOICE_MAX_PEERS, VOICE_MAX_SIGNAL_BYTES
} from '../src/engine/voiceChat.ts';

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`✅ PASS [Voice] ${name}`); } else { fail++; console.log(`❌ FAIL [Voice] ${name}`); } };
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mk = (...names) => Object.fromEntries(names.map(n => [n, { voiceChat: undefined }]));

// --- rules ---------------------------------------------------------------------------------------------------
{
  const u = mk('a', 'b', 'c', 'd');
  check('nobody has the feature by default', !isVoiceEnabled(u, 'a') && voiceViewForClient(u, 'a') === null);
  check('enabling is per account', setVoiceEnabled(u, 'a', true) && isVoiceEnabled(u, 'a') && !isVoiceEnabled(u, 'b'));
  check('unknown account cannot be enabled', setVoiceEnabled(u, 'ghost', true) === false);
  check('linking needs the feature on BOTH accounts', linkVoicePeers(u, 'a', 'b').ok === false);
  setVoiceEnabled(u, 'b', true); setVoiceEnabled(u, 'c', true);
  check('owner can link two enabled accounts', linkVoicePeers(u, 'a', 'b').ok === true);
  check('linked pair can talk, both directions', canVoiceTalk(u, 'a', 'b') && canVoiceTalk(u, 'b', 'a'));
  check('usernames are normalised (@ / case)', canVoiceTalk(u, '@A', ' B '));
  check('an enabled stranger (c) cannot talk to a or b', !canVoiceTalk(u, 'a', 'c') && !canVoiceTalk(u, 'c', 'b'));
  check('a player WITHOUT the feature (d) can never talk to a linked person', !canVoiceTalk(u, 'a', 'd') && !canVoiceTalk(u, 'd', 'a'));
  check('talking to yourself is refused', !canVoiceTalk(u, 'a', 'a'));
  check('linking is symmetric (stored on both sides)', u.a.voiceChat.peers.includes('b') && u.b.voiceChat.peers.includes('a'));
  check('link with self refused', linkVoicePeers(u, 'a', 'a').ok === false);
  unlinkVoicePeers(u, 'a', 'b');
  check('unlink cuts the voice permission on both sides', !canVoiceTalk(u, 'a', 'b') && !u.a.voiceChat.peers.length && !u.b.voiceChat.peers.length);
  linkVoicePeers(u, 'a', 'b'); linkVoicePeers(u, 'a', 'c');
  setVoiceEnabled(u, 'b', false);
  check('switching an account off removes all of its links and stops the voice', !canVoiceTalk(u, 'a', 'b') && !u.a.voiceChat.peers.includes('b') && u.b.voiceChat.peers.length === 0);
  check('the other links stay intact', canVoiceTalk(u, 'a', 'c'));
  check('a one-sided (tampered) link does not allow talking', (() => { const t = mk('x', 'y'); setVoiceEnabled(t, 'x', true); setVoiceEnabled(t, 'y', true); t.x.voiceChat.peers.push('y'); return !canVoiceTalk(t, 'x', 'y'); })());
  check('client view only lists peers that still have the feature', (() => { const t = mk('p', 'q'); setVoiceEnabled(t, 'p', true); setVoiceEnabled(t, 'q', true); linkVoicePeers(t, 'p', 'q'); t.q.voiceChat.enabled = false; return voiceViewForClient(t, 'p').peers.length === 0; })());
  check('peer limit enforced', (() => { const names = Array.from({ length: VOICE_MAX_PEERS + 2 }, (_, i) => 'u' + i); const t = mk(...names); names.forEach(n => setVoiceEnabled(t, n, true)); let last; for (let i = 1; i < names.length; i++) last = linkVoicePeers(t, 'u0', names[i]); return last.ok === false && t.u0.voiceChat.peers.length === VOICE_MAX_PEERS; })());
  check('signal kinds are whitelisted', validateVoiceSignal('offer', { sdp: 'x' }) && validateVoiceSignal('hangup') && !validateVoiceSignal('eval', {}) && !validateVoiceSignal(5, {}));
  check('oversized signal payloads are rejected', !validateVoiceSignal('offer', { sdp: 'x'.repeat(VOICE_MAX_SIGNAL_BYTES + 10) }));
}

// --- server ----------------------------------------------------------------------------------------------------
const server = read('server.ts');
const sec = read('src/engine/serverSecurity.ts');
check('players cannot add peers themselves (no user-side request/respond/remove routes)', !/\/api\/voice\/(request|respond|remove)/.test(server));
check('only the admin session can switch the feature on and link people', /app\.post\('\/api\/admin\/voice\/grant'[\s\S]{0,200}requireAdminSessionOrReply/.test(server) && /app\.post\('\/api\/admin\/voice\/link'[\s\S]{0,200}requireAdminSessionOrReply/.test(server));
check('every player route 404s for accounts without the feature (invisible)', /function voiceCaller[\s\S]{0,400}isVoiceEnabled[\s\S]{0,120}status\(404\)/.test(server));
check('state / ice routes use the guard', /\/api\/voice\/state', \(req, res\) => \{\s*const user = voiceCaller/.test(server) && /\/api\/voice\/ice', \(req, res\) => \{\s*const user = voiceCaller/.test(server));
check('websocket signalling verifies the caller token and canVoiceTalk before forwarding', /case 'VOICE_SIGNAL': \{[\s\S]{0,700}verifySocketCaller[\s\S]{0,500}canVoiceTalk[\s\S]{0,300}sendToUserSockets/.test(server));
check('signalling drops silently (no error reveals the feature)', !/VOICE_SIGNAL': \{[\s\S]{0,900}code: 'FORBIDDEN/.test(server));
check('voice data is never sent to the client inside the user object', /voiceChat: _voiceChat/.test(sec) && /'voiceChat'>/.test(sec));
check('TURN relay is configurable through env only', /FATTESHHA_TURN_URLS/.test(server) && /FATTESHHA_TURN_CREDENTIAL/.test(server));

// --- client -----------------------------------------------------------------------------------------------------
const home = read('src/screens/HomeScreen.tsx');
const app = read('src/App.tsx');
const svc = read('src/services/voiceChat.ts');
const admin = read('src/screens/AdminModerationScreen.tsx');
check('home button only renders when the server says the feature is on', /voiceAccess\.enabled && \(\s*<button[\s\S]{0,200}home-voice-chat/.test(home));
check('voice screen redirects accounts without the feature', /VoiceChatScreen/.test(app) && /!enabled/.test(read('src/screens/VoiceChatScreen.tsx')));
check('call overlay renders nothing without the feature', /if \(!enabled\) return null/.test(read('src/components/VoiceCallOverlay.tsx')));
check('quick mic button works in every mode but only lists the linked people (and nothing for others)', /voice-quick-button/.test(read('src/components/VoiceCallOverlay.tsx')) && /peers\.length === 0/.test(read('src/components/VoiceCallOverlay.tsx')) && /currentScreen=\{currentScreen\}/.test(app));
check('the call lives outside any screen, so it keeps running while a game starts', /<VoiceCallOverlay/.test(app) && !/VoiceCallOverlay/.test(read('src/screens/HomeScreen.tsx')));
check('microphone is requested only when a call starts / is accepted', !/getUserMedia/.test(read('src/App.tsx')) && /async function buildConnection[\s\S]{0,120}getMic\(\)/.test(svc));
check('app forwards VOICE_SIGNAL from the presence socket', /VOICE_SIGNAL[\s\S]{0,120}handleVoiceSignal/.test(app));
check('admin panel can enable, disable, link and unlink', /voice\/grant/.test(admin) && /voice\/link/.test(admin) && /link: false/.test(admin));
check('iOS asks for microphone permission with an explanation', /NSMicrophoneUsageDescription/.test(read('ios/App/App/Info.plist')));

console.log(`\n=== VOICE CHAT SUMMARY: ${pass}/${pass + fail} PASSED ===`);
process.exit(fail ? 1 : 0);
