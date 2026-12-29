// Adaptive layout checks (no server needed): npx tsx tests/verify-adaptive-layout.mjs
import fs from 'fs';
import path from 'path';
import { classifyViewport } from '../src/utils/deviceClass.ts';
import { computeFitScale } from '../src/utils/fitScale.ts';

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) {
    passed++;
    console.log(`✅ PASS [Adaptive] ${name}${detail ? ' -> ' + detail : ''}`);
  } else {
    failed++;
    console.log(`❌ FAIL [Adaptive] ${name}${detail ? ' -> ' + detail : ''}`);
  }
};

const devices = [
  ['iPhone SE (375x667)', 375, 667, 'compact'],
  ['iPhone 13 mini (375x812)', 375, 812, 'compact'],
  ['iPhone 14 (390x844)', 390, 844, 'regular'],
  ['iPhone 15 Pro (393x852)', 393, 852, 'regular'],
  ['iPhone 15 Pro Max (430x932)', 430, 932, 'large'],
  ['iPhone 16 Pro Max (440x956)', 440, 956, 'large'],
  ['iPad portrait (820x1180)', 820, 1180, 'tablet'],
  ['iPad mini portrait (744x1133)', 744, 1133, 'tablet']
];
for (const [name, w, h, expected] of devices) {
  const got = classifyViewport(w, h);
  check(`${name} is "${expected}"`, got === expected, got);
}

const css = fs.readFileSync(path.resolve('src/index.css'), 'utf-8');
check('index.css scales rem by viewport width and height on phones only', /@media \(max-width: 639px\)\s*\{\s*html\s*\{\s*font-size:\s*clamp\(13px, min\(calc\(100vw \/ 24\.5\), calc\(100dvh \/ 53\)\), 17px\)/.test(css));
const main = fs.readFileSync(path.resolve('src/main.tsx'), 'utf-8');
check('main.tsx starts device class tracking', main.includes('startDeviceClassTracking()'));

// the scale formula must give 16px on the reference phone and never leave 13-17px
const px = (w, h) => Math.min(17, Math.max(13, Math.min(w / 24.5, h / 53)));
check('393x852 gives about 16px', Math.abs(px(393, 852) - 16) < 0.2, px(393, 852).toFixed(2));
check('iPhone SE stays readable (>= 13px) and smaller than the reference', px(375, 667) >= 13 && px(375, 667) < 16, px(375, 667).toFixed(2));
check('Pro Max is capped at 17px', px(440, 956) <= 17, px(440, 956).toFixed(2));

// ---- Fit-to-screen (no vertical scrolling on phones)
check('content that already fits keeps scale 1', computeFitScale(760, 700) === 1);
check('content 25% too tall shrinks to 0.8', Math.abs(computeFitScale(760, 950) - 0.8) < 0.001, String(computeFitScale(760, 950)));
check('scale never goes below the readable floor (0.68)', computeFitScale(500, 2000) === 0.68);
check('bad measurements fall back to scale 1', computeFitScale(0, 900) === 1 && computeFitScale(800, 0) === 1);

const read = f => fs.readFileSync(path.resolve(f), 'utf-8');
check('FitToScreen component exists and exposes --fit-vw', /--fit-vw/.test(read('src/components/FitToScreen.tsx')) && /computeFitScale/.test(read('src/components/FitToScreen.tsx')));
check('Home screen content is wrapped in FitToScreen', /<FitToScreen>[\s\S]*<\/FitToScreen>/.test(read('src/screens/HomeScreen.tsx')));
check('Solo game content is wrapped in FitToScreen', /<FitToScreen height=/.test(read('src/screens/SoloGameScreen.tsx')) && /<\/FitToScreen>/.test(read('src/screens/SoloGameScreen.tsx')));
const board = read('src/components/GameBoard.tsx');
check('GameBoard width follows the visible width (board-max-w), no raw 96vw left', board.includes('board-max-w') && !board.includes('96vw'));
check('index.css defines board-max-w with --fit-vw', /\.board-max-w\s*\{[^}]*--fit-vw/.test(css));

// ---- Phase 3: every gameplay / lobby screen fits the screen
for (const f of ['SoloGameScreen', 'OnlineGameScreen', 'LocalMultiGameScreen', 'DailyChallengeScreen', 'OnlineLobbyScreen', 'HomeScreen']) {
  check(`${f} uses FitToScreen`, /<FitToScreen/.test(read(`src/screens/${f}.tsx`)) && /<\/FitToScreen>/.test(read(`src/screens/${f}.tsx`)));
}
check('OnlineLobbyScreen wraps its 3 views (waiting room, entry, create/join)', (read('src/screens/OnlineLobbyScreen.tsx').match(/<FitToScreen>/g) || []).length === 3);
// position:fixed elements break inside a scaled (transformed) parent: no modal/overlay may live inside a FitToScreen
for (const f of ['SoloGameScreen', 'OnlineGameScreen', 'LocalMultiGameScreen', 'DailyChallengeScreen', 'OnlineLobbyScreen', 'HomeScreen']) {
  const src = read(`src/screens/${f}.tsx`);
  let ok = true;
  let from = 0;
  while (true) {
    const a = src.indexOf('<FitToScreen', from);
    if (a < 0) break;
    const b = src.indexOf('</FitToScreen>', a);
    const seg = src.slice(a, b);
    if (/\bfixed\b|<\w*Modal\b|<\w*Dialog\b/.test(seg)) ok = false;
    from = b + 1;
  }
  check(`${f}: no fixed overlay / modal inside FitToScreen`, ok);
}
const soloSrc = read('src/screens/SoloGameScreen.tsx');
check('Solo game shows the stage, not a fake "room code"', !soloSrc.includes('رمز الغرفة') && !soloSrc.includes('stageRoomCode') && soloSrc.includes('>المرحلة<'));
const splash = read('src/screens/SplashScreen.tsx');
check('Splash shows the whole trimmed artwork (contain, no zoom/crop, no framed asset)', splash.includes('fatteshha_splash_art.png') && !splash.includes('fatteshha_subtitle_corrected') && !/object-cover/.test(splash.slice(splash.indexOf('<img'), splash.indexOf('/>', splash.indexOf('<img')))) && fs.existsSync(path.resolve('public/assets/aistudio/fatteshha_splash_art.png')));
const fit = read('src/components/FitToScreen.tsx');
check('FitToScreen is direction-independent (absolute + top-left origin, no margin-left hack)', /position: 'absolute'/.test(fit) && /transformOrigin: 'top left'/.test(fit) && !/marginLeft/.test(fit));
check('FitToScreen falls back to scrolling instead of cutting content (needsScroll)', /needsScroll/.test(fit) && /overflowY: needsScroll/.test(fit));

check('Solo play never waits on a dead network (4s timeout, local fallback)', soloSrc.includes('SOLO_NETWORK_TIMEOUT_MS') && soloSrc.includes('controller.abort()'));
const localSrc = read('src/screens/LocalMultiGameScreen.tsx');
check('Local multiplayer makes no network calls (works offline)', !/\bfetch\(|apiFetch|WebSocket|XMLHttpRequest/.test(localSrc));
const indexHtml = read('index.html');
check('No external fonts/CDN scripts needed to start the app', !/fonts\.googleapis|cdn\.|<script[^>]+src="https?:/.test(indexHtml));
const onlineSrc = read('src/screens/OnlineGameScreen.tsx');
check('Speed mode shows an always-visible turn indicator above the board', onlineSrc.includes('data-testid="turn-indicator"') && onlineSrc.indexOf('turn-indicator') < onlineSrc.indexOf('<GameBoard'));
check('Speed mode alerts (sound + haptic) when the turn becomes mine', /wasMyTurnRef/.test(onlineSrc) && /triggerHapticVictory\(\)/.test(onlineSrc));

const boardSrc = read('src/components/GameBoard.tsx');
check('Board letters are large and bold (readable after fit-to-screen scaling)', boardSrc.includes('text-[27px]') && boardSrc.includes('text-[23px]') && boardSrc.includes('text-[19px]') && /leading-none font-black/.test(boardSrc) && boardSrc.includes("'text-white [text-shadow"));
const homeSrc = read('src/screens/HomeScreen.tsx');
const appSrc = read('src/App.tsx');
const badgeSrc = read('src/hooks/useFriendsBadge.ts');
check('Friends: Home shows a real count badge (requests + room invites), not a constant dot', homeSrc.includes('useFriendsBadge(') && homeSrc.includes('friends-badge-top') && homeSrc.includes('friends-badge-tab') && !homeSrc.includes('w-2 h-2 rounded-full bg-lime-400 animate-pulse'));
check('Friends: badge refreshes on mount, on app resume and every 30s (not only by socket push)', /BADGE_REFRESH_MS = 30_000/.test(badgeSrc) && badgeSrc.includes('fatteshha:app-resumed') && badgeSrc.includes('/api/friends?username='));
check('Friends: an incoming request shows a visible toast on any screen', appSrc.includes('friend-request-toast') && appSrc.includes('setFriendRequestToast(msg.payload.from)'));

const notifSrc = read('src/components/NotificationsModal.tsx');
check('Bell: shows real friend requests + room invites from the server, with accept / decline / join', notifSrc.includes('/api/friends/requests/accept') && notifSrc.includes('/api/friends/requests/decline') && notifSrc.includes('/api/friends/invites/dismiss') && notifSrc.includes('incomingRequests') && notifSrc.includes('pendingInvites'));
check('Bell: no hard-coded fake notifications left on Home, and the bell has a count badge', !homeSrc.includes('تحديث التحليلات والرسوم البيانية') && !homeSrc.includes('مكافأة الدخول اليومي جاهزة') && homeSrc.includes('NotificationsModal') && homeSrc.includes('bell-badge'));


const onlineSrc2 = read('src/screens/OnlineGameScreen.tsx');
check('Online: toasts (word snatch, disconnect, commentary) float over the word bank instead of pushing the board down', onlineSrc2.includes('data-testid="toast-overlay"') && /toast-overlay"[\s\S]{0,200}?\{raceFlash && \(/.test(onlineSrc2) === false || onlineSrc2.indexOf('{raceFlash && (') > onlineSrc2.indexOf('data-testid="toast-overlay"'));
check('Online: header HUD slimmed to a leave button + report / block icons (stage, mode, difficulty, room code, sound, score rows and progress bar removed)', onlineSrc2.includes('data-testid="online-top-bar"') && onlineSrc2.includes('data-testid="players-moderation"') && !onlineSrc2.includes('data-testid="players-strip"') && !onlineSrc2.includes('الصعوبة: {') && !onlineSrc2.includes('مؤثرات النقاط') && !onlineSrc2.includes('متبقي في الطاولة') && !onlineSrc2.includes('غرفة #{room.code}') && onlineSrc2.includes('setReportTarget({ username: p.username') && onlineSrc2.includes('handleBlockOpponent(p.username, p.displayName)') && onlineSrc2.includes('data-testid="leave-online-room"'));
check('Online speed mode: turn banner shows whose turn it is with a small 20s counter', onlineSrc2.includes('data-testid="turn-timer"') && onlineSrc2.includes('دورك الآن'));
check('Online: turn indicator keeps the same height (progress bar always rendered)', onlineSrc2.includes("activeId ? '' : 'invisible'"));


const lobbySrcQM = read('src/screens/OnlineLobbyScreen.tsx');
const serverSrcQM = read('server.ts');
check('Find-a-player: entry button sends QUICK_MATCH (1v1, 10 stages) and the waiting room explains the search', lobbySrcQM.includes('data-testid="find-player-button"') && lobbySrcQM.includes("type: 'QUICK_MATCH'") && lobbySrcQM.includes('maxPlayers: 2') && lobbySrcQM.includes('data-testid="quick-match-searching"'));
check('Find-a-player: server waits 10 s for a real player, then adds a clearly labelled robot and starts', serverSrcQM.includes('QUICK_MATCH_BOT_DELAY_MS = 10_000') && serverSrcQM.includes('function scheduleQuickMatchBot') && serverSrcQM.includes('🤖 روبوت') && /case 'QUICK_MATCH'[\s\S]{0,16000}scheduleQuickMatchBot\(code\)/.test(serverSrcQM));
check('Find-a-player: every robot rival carries the 🤖 label', (serverSrcQM.match(/displayName: `🤖 \$\{pickedName\}`/g) || []).length === 2);
check('Find-a-player: robot only joins a still-waiting quick-match room with exactly one human', /function scheduleQuickMatchBot[\s\S]{0,700}humans\.length !== 1/.test(serverSrcQM) && serverSrcQM.includes("room.state !== 'WAITING'"));


check('Find-a-player: when a player is found, the waiting player is asked "تبي تلعب؟" (ابدأ / اطلع) and the finder sees a waiting note', lobbySrcQM.includes('data-testid="quick-match-found"') && lobbySrcQM.includes('data-testid="quick-match-accept"') && lobbySrcQM.includes('data-testid="quick-match-decline"') && lobbySrcQM.includes('data-testid="quick-match-found-wait"') && lobbySrcQM.includes("type: 'QUICK_MATCH_RESPOND'"));
check('Find-a-player: server holds the start until the waiting player accepts, auto-starts after 10 s, and re-searches (robot) if they leave', serverSrcQM.includes('quickMatchPending = true') && serverSrcQM.includes('function scheduleQuickMatchAutoStart') && serverSrcQM.includes("case 'QUICK_MATCH_RESPOND'") && /case 'ROOM_LEAVE'[\s\S]{0,4000}scheduleQuickMatchBot\(room\.code\)/.test(serverSrcQM));
check('Find-a-player: only the host of a pending quick-match room can accept', /case 'QUICK_MATCH_RESPOND'[\s\S]{0,700}room\.hostId !== playerId\) break/.test(serverSrcQM));


const onlineSrcLeave = read('src/screens/OnlineGameScreen.tsx');
check('Online: the header "مغادرة" button really leaves the room on the server (waits for it) before going to the lobby', onlineSrcLeave.includes('data-testid="leave-online-room"') && /data-testid="leave-online-room"/.test(onlineSrcLeave) && onlineSrcLeave.includes('exitFinishedMatch();') && !/sounds\.playTap\(\);\s*onExit\(\);/.test(onlineSrcLeave) && onlineSrcLeave.includes("fetch('/api/rooms/leave'") && onlineSrcLeave.includes('Promise.race'));
check('Online: leaving is not limited to finished matches any more', !onlineSrcLeave.includes("current.state === 'FINISHED' || current.seriesCompleted)) {"));


const serverSrcDc = read('server.ts');
check('Rooms: a player who drops mid-match can come back within 90 s, then the seat is freed (no stuck tables)', serverSrcDc.includes('PLAYING_ROOM_RECONNECT_GRACE_MS = 90_000') && serverSrcDc.includes('function schedulePlayingRoomDisconnectCleanup') && /ws\.on\('close'[\s\S]{0,2500}schedulePlayingRoomDisconnectCleanup\(boundRoomCode, boundPlayerId\)/.test(serverSrcDc) && /function schedulePlayingRoomDisconnectCleanup[\s\S]{0,900}player\.connected\) return/.test(serverSrcDc));

check('Online: pressing مغادرة sends ROOM_LEAVE over the socket immediately, plus REST as a safety net', /exitFinishedMatch = useCallback[\s\S]{0,1500}type: 'ROOM_LEAVE'[\s\S]{0,900}fetch\('\/api\/rooms\/leave'/.test(onlineSrcLeave));


const appSrcAu = read('src/App.tsx');
const sbSrcAu = read('src/services/supabaseClient.ts');
check('Apple sign-in (iPhone): no second Supabase session is created next to the server session', !/signInWithIdToken\(/.test(sbSrcAu.slice(sbSrcAu.indexOf('export async function signInWithAppleOAuth'), sbSrcAu.indexOf('export async function authenticateWithAppleAccount'))));
check('Apple sign-in: a leftover Supabase session never replaces the account that has a real server session (and old Apple sessions are signed out)', appSrcAu.includes('hasServerSession') && appSrcAu.includes("provider === 'apple' && isNativeIOSApp()") && appSrcAu.includes("signOut({ scope: 'local' })"));

check('Home screen has a timed announcement banner fed by the server (starts/ends, removable by admin)',
  /AnnouncementBanner/.test(read('src/screens/HomeScreen.tsx')) &&
  /\/api\/announcements\/active/.test(read('src/components/AnnouncementBanner.tsx')) &&
  /startsAt <= now && a\.endsAt > now/.test(read('server.ts')) &&
  /app\.post\('\/api\/admin\/announcements'/.test(read('server.ts')) &&
  /app\.delete\('\/api\/admin\/announcements/.test(read('server.ts')) &&
  /announcement-form/.test(read('src/screens/AdminModerationScreen.tsx')));

{
  const gb = read('src/components/GameBoard.tsx');
  const css = read('src/index.css');
  check('Online board has a magnifier toggle that is OFF unless the screen asks for it (solo/local unchanged)',
    /letterMagnifier = false/.test(gb) && /\{letterMagnifier && \(/.test(gb) && /\bletterMagnifier\b\s*\/>/.test(read('src/screens/OnlineGameScreen.tsx')) && !/letterMagnifier/.test(read('src/screens/SoloGameScreen.tsx')) && !/letterMagnifier/.test(read('src/screens/LocalMultiGameScreen.tsx')));
  check('Magnifier choice is remembered and only restyles the letters/gaps (no height-changing props)',
    /fatteshha_letter_magnifier/.test(gb) && /letter-grid-magnified/.test(gb) && !/magnif[\s\S]{0,80}(aspect|min-h|height)/i.test(css.slice(css.indexOf('.letter-grid-magnified'))));
  check('Magnified letters scale from the real tile width (container query) with a safe fallback',
    /container-type: inline-size/.test(css) && /@supports \(width: 1cqw\)/.test(css) && /100cqw/.test(css));
  check('Magnifier keeps selection/hit-testing intact (cells keep data-cell-row/col, only classes change)',
    /data-cell-row=\{rIdx\}/.test(gb) && /isMagnified \? 'letter-grid-magnified p-1 sm:p-2'/.test(gb));
  check('Grids bigger than 8x8 keep large letters (letter-grid-boost, layout untouched)',
    /gridSize > 8 \? 'letter-grid-boost p-2 sm:p-4'/.test(gb) && /\.letter-grid-boost \[data-cell-row\]/.test(css));
  {
    const bt = read('src/utils/bigText.ts');
    const st = read('src/screens/SettingsScreen.tsx');
    check('Big-text mode: persisted toggle in settings applies html.big-text, enlarging text and grid letters',
      /big-text/.test(bt) && /big-text-toggle/.test(st) && /html\.big-text \.letter-grid/.test(css) && /html\.big-text \{\s*font-size: 125%/.test(css));
  }
  {
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const open = (noComments.match(/\{/g) || []).length;
    const close = (noComments.match(/\}/g) || []).length;
    check('index.css has balanced braces (a broken CSS file fails the Render build)', open === close);
  }
  {
    const gcm = await import('../src/engine/gameCategories.ts');
    const first = gcm.getLevelConfig('kuwait_heritage', 5);
    const late = gcm.getLevelConfig('food_cuisine', 30);
    const last = gcm.getLevelConfig('sports_championships', 50);
    check('Stages 1-10: one 8x8 board with 5 words', first.gridSize === 8 && first.wordCount === 5 && (first.rounds || 1) === 1 && first.words.length === 5);
    check('Stages 11+: the SAME 8x8 board size (same letter size) with 5 words per round, 2 rounds (10 words total)',
      late.gridSize === 8 && late.wordCount === 5 && late.rounds === 2 && late.words.length === 10 && last.gridSize === 8 && last.rounds === 2 && last.words.length === 10);
    check('Two-round stages never repeat a word inside the same stage',
      new Set(late.words.map(w => w.replace(/[ةه]/g, 'ه'))).size === late.words.length);
    const srv = read('server.ts');
    check('Server: round advance builds a NEW board for the next 5 words and returns it sanitized (no coordinates)',
      /function advanceStageRoundIfNeeded/.test(srv) && /nextRound: \{[\s\S]{0,300}sanitizeWordPlacementsForClient\(session\.secretPlacements, new Set\(\), false\)/.test(srv) && /\.\.\.advanceStageRoundIfNeeded\(session\)/.test(srv));
    const solo2 = read('src/screens/SoloGameScreen.tsx');
    check('Client: switches to the next round board (nextRound) and shows the round indicator',
      /nextRoundData/.test(solo2) && /round-indicator/.test(solo2) && /120 \* totalRounds/.test(solo2));
    const fts = read('src/components/FitToScreen.tsx');
    check('FitToScreen: quantized scale + growth hysteresis (+5%) so the page cannot shake back and forth',
      /Math\.floor\(next \* 100\) \/ 100/.test(fts) && /target - prevScale < 0\.05/.test(fts) && /lockedRef/.test(fts));
  }
  {
    const so = read('src/screens/SoloGameScreen.tsx');
    check('Rounds follow the server (an old server never shows a fake "round 1 of 2")',
      /setServerRounds\(Math\.max\(1, Number\(data\.totalRounds\) \|\| 1\)\)/.test(so) && /serverRounds \?\? Math\.max\(1, levelInfo\.rounds/.test(so));
  }
  {
    const app2 = read('src/App.tsx');
    const prof = read('src/screens/ProfileScreen.tsx');
    check('A crashing screen shows a friendly error with a way home instead of a blank navy screen (ScreenErrorBoundary)',
      /<ScreenErrorBoundary resetKey=\{currentScreen\}/.test(app2) && /getDerivedStateFromError/.test(read('src/components/ScreenErrorBoundary.tsx')));
    check('Profile screen tolerates odd saved stage records (null / text / numeric dates)',
      /rawVal && typeof rawVal === 'object'/.test(prof) && /typeof val\.completedAt === 'string'/.test(prof) && /Number\(val\.bestTime\)/.test(prof));
  }
  {
    const srv3 = read('server.ts');
    check('Admin grant-levels stores completedAt as an ISO string (a number used to crash the profile page)',
      /completedAt: new Date\(now\)\.toISOString\(\) \} as any/.test(srv3) && /typeof rec\.completedAt === 'number'/.test(srv3));
  }
  {
    const nav = read('src/components/Navbar.tsx');
    const set = read('src/screens/SettingsScreen.tsx');
    check('Navbar keeps clear of the iPhone status bar / Dynamic Island (safe-area top padding)', /paddingTop: 'calc\(env\(safe-area-inset-top, 0px\) \+ 0\.75rem\)'/.test(nav));
    check('Settings page does not use .safe-screen (its padding shorthand wiped the side padding and doubled the top gap)',
      !/className="safe-screen/.test(set) && /data-testid="settings-screen"/.test(set) && /safe-area-inset-bottom/.test(set));
  }
  {
    const srv = read('server.ts');
    const app = read('src/App.tsx');
    const cli = read('src/services/supabaseClient.ts');
    check('Server has /api/profile/set-display-name that rejects "ضيف فتّشها" names and runs moderation',
      /\/api\/profile\/set-display-name/.test(srv) && /GUEST_DISPLAY_NAME_RE\.test\(clean\)/.test(srv) && /checkTextModeration\(clean/.test(srv));
    check('Client detects the default guest name and the prompt is mandatory (no close button) on HOME',
      /hasDefaultGuestDisplayName/.test(cli) && /<GuestNamePrompt/.test(app) && !/onClose|إغلاق|لاحقاً/.test(read('src/components/GuestNamePrompt.tsx')));
  }
  {
    const auth = read('src/screens/AuthScreen.tsx');
    check('Guest login asks for a name before entering (name screen shown while the guest still has the default name)',
      /setPendingGuest\(guestUser\)/.test(auth) && /<GuestNamePrompt/.test(auth) && /hasDefaultGuestDisplayName\(guestUser\)/.test(auth));
  }
  {
    const srv = read('server.ts');
    check('Admin can list/delete empty "ضيف فتّشها" accounts; server re-checks xp=0/no levels/no email before deleting',
      /empty-guests'/.test(srv) && /empty-guests\/delete/.test(srv) && /isEmptyGuestNamedAccount\(u\) && \(!only/.test(srv)
      && /<EmptyGuestsPanel/.test(read('src/screens/AdminModerationScreen.tsx')));
  }
  {
    const app5 = read('src/App.tsx');
    const cli5 = read('src/services/supabaseClient.ts');
    check('Anonymous Supabase listener never jumps over the guest name screen (guest-login-in-flight flag + guest session kept)',
      /isGuestLoginInFlight\(\)/.test(app5) && /guestLoginInFlight = true/.test(cli5) && /is_anonymous/.test(app5));
    check('Default-name detection also covers "لاعب" / "لاعب فتّشها"', /لاعب\\s\*فت\|لاعب\\s\*\$/.test(cli5));
  }
  {
    const cli6 = read('src/services/supabaseClient.ts');
    check('Name is always saved on the server (no device-only copy); local-only quick profiles are repaired with a real server guest account',
      /changeDisplayName\(profile: PlayerProfile/.test(cli6) && !/saveLocally/.test(cli6) && /res\.status === 400 && data\?\.error/.test(cli6) && /allowRepair/.test(cli6));
  }
  {
    const cli7 = read('src/services/supabaseClient.ts');
    check('Name save sends the player\'s own token explicitly (login screen has no active session for apiFetch to use)',
      /const ownToken = pickServerAuthToken\(profile\.authToken, getStoredAuthToken\(profile\.username\)\)/.test(cli7) && /headers: authHeaders/.test(cli7));
  }
  {
    const cli8 = read('src/services/supabaseClient.ts');
    check('Guest session keeps the GAME-SERVER token (fts_tok), never the Supabase JWT, for server calls',
      /pickServerAuthToken\(apiData\.authToken, apiData\.user\.authToken, supabaseAccessToken\)/.test(cli8)
      && /startsWith\('fts_tok\.'\)/.test(cli8)
      && /pickServerAuthToken\(profile\.authToken, getStoredAuthToken\(profile\.username\)\)/.test(cli8)
      && !/setItem\('fatteshha_active_token', supabaseAccessToken\)/.test(cli8));
  }
  {
    const noComfort = ['src/App.tsx','src/components/Navbar.tsx','src/screens/SettingsScreen.tsx','src/components/GameBoard.tsx']
      .every(f => !/eyeComfort|eye-comfort-shield|onToggleEyeComfort/.test(read(f)));
    check('Eye Comfort Mode (full-screen tint/backdrop-filter overlay) is removed from the app, settings and board',
      noComfort && !/\.eye-comfort-shield/.test(read('src/index.css')) && /removeItem\('fatteshha_eye_comfort_mode'\)/.test(read('src/App.tsx')));
  }
  {
    const srv9 = read('server.ts');
    const onl = read('src/screens/OnlineGameScreen.tsx');
    check('Daily streak only resets after more than 3 days away (numbers stay consecutive)',
      /const STREAK_GRACE_DAYS = 3/.test(srv9) && /daysBetweenDateKeys\(today, previousActiveDate\) > STREAK_GRACE_DAYS/.test(srv9)
      && /streak\.currentStreak = Math\.max\(0, streak\.currentStreak\) \+ 1/.test(srv9));
    check('Online match rewards also add season XP, are sent in GAME_FINISHED and the client refreshes the profile',
      /u\.seasonXp = \(u\.seasonXp \|\| 0\) \+ rewardXp/.test(srv9) && /rewards: matchRewards/.test(srv9)
      && /syncProfileWithSupabase\(meNow as PlayerProfile\)/.test(onl));
  }
  {
    const srvG = read('server.ts');
    const ipa = read('src/engine/iapProducts.ts');
    const eng = read('src/engine/serverAuthoritativeEngine.ts');
    check('Gems: separate premium currency (IAP packs, refunds, ledger), spent server-side on extra time / hints / feature unlocks',
      /gems: 20/.test(ipa) && /grantedGems/.test(srvG) && /EXTRA_TIME_GEM_PRICE/.test(srvG) && /\/api\/gems\/buy-hints/.test(srvG)
      && /\/api\/gems\/unlock-feature/.test(srvG) && /GEM_FEATURES/.test(srvG));
    check('Promo codes can grant gems (private codes via env FATTESHHA_PROMO_CODES)',
      /gems\?: number/.test(eng) && /gemsGain/.test(eng) && /gems <= 100_000/.test(eng));
    check('Home shows gems (not hints) next to the pink diamond',
      /const displayGems = Number\(user\?\.gems\) \|\| 0/.test(read('src/screens/HomeScreen.tsx')));
  }
  {
    const en = read('src/engine/energy.ts');
    const srvE = read('server.ts');
    check('Energy bar: max 50, +1 every 2 minutes, 2 per game (shared helpers)',
      /ENERGY_MAX = 50/.test(en) && /ENERGY_REGEN_MS = 2 \* 60 \* 1000/.test(en) && /GAME_ENERGY_COST = 2/.test(en));
    check('Energy is charged on the server for solo stages and every fresh online start (rematch rounds are charged too)',
      /spendGameEnergy\(user\)/.test(srvE) && /function startRoomBoardAndCharge/.test(srvE) && /INSUFFICIENT_ENERGY/.test(srvE)
      && /assignAuthoritativeBoardToRoom\(room, true\);\s*chargeRoomEnergy\(room\)/.test(srvE));
    check('Home shows the energy pill instead of the coins pill',
      /<EnergyPill user=\{user\} \/>/.test(read('src/screens/HomeScreen.tsx')) && !/displayCoins/.test(read('src/screens/HomeScreen.tsx')));
    check('Solo screen shows a blocking message when the server says the energy is empty',
      /INSUFFICIENT_ENERGY/.test(read('src/screens/SoloGameScreen.tsx')) && /data-testid="energy-block"/.test(read('src/screens/SoloGameScreen.tsx')));
  }
}

console.log(`\n=== ADAPTIVE LAYOUT SUMMARY: ${passed}/${passed + failed} PASSED ===`);
process.exit(failed ? 1 : 0);
