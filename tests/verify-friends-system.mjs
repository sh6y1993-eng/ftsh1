/**
 * End-to-end verification of the Friends & Room-Invite system for «فتّشها».
 *
 * Covers: user search, friend requests (send / duplicate / mutual auto-accept / accept /
 * decline / cancel), friend list consistency on both sides, removal, blocking side-effects,
 * Online / In-Room / Offline presence over WebSocket, account switching on one socket,
 * room-invite validation (friends only, live WAITING room, membership, spoofed metadata),
 * live delivery of requests & invites, invite dismissal / expiry, and auth / spoofing guards.
 *
 * Runs strictly against the isolated test database (`x-test-db-isolation: 1`).
 * Requires a local dev server: `npm run dev` (http://localhost:3000).
 */
import WebSocket from 'ws';

const BASE_URL = process.env.FATTESHHA_BASE_URL || 'http://localhost:3000';
const WS_URL = process.env.FATTESHHA_WS_URL || 'ws://localhost:3000/ws';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`✅ PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`❌ FAIL ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function api(route, method = 'GET', body = null, token = null) {
  const headers = { 'Content-Type': 'application/json', 'x-test-db-isolation': '1' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  const opts = { method, headers };
  if (body !== null && method !== 'GET') opts.body = JSON.stringify(body);
  const res = await fetch(`${BASE_URL}${route}`, opts);
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

function connectWs(token = null) {
  return new Promise((resolve, reject) => {
    const url = token ? `${WS_URL}?token=${encodeURIComponent(token)}` : WS_URL;
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', buf => {
      try {
        messages.push(JSON.parse(buf.toString()));
      } catch {
        // ignore
      }
    });
    ws._messages = messages;
    ws.waitFor = (predicate, timeoutMs = 4000) =>
      new Promise((resWait, rejWait) => {
        const start = Date.now();
        const tick = () => {
          const found = messages.find(predicate);
          if (found) return resWait(found);
          if (Date.now() - start > timeoutMs) return rejWait(new Error(`WS waitFor timeout after ${timeoutMs}ms`));
          setTimeout(tick, 25);
        };
        tick();
      });
    ws.waitForOrNull = (predicate, timeoutMs = 4000) => ws.waitFor(predicate, timeoutMs).catch(() => null);
    ws.clear = () => {
      messages.length = 0;
    };
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

const presenceOf = (msg, username) =>
  msg?.type === 'FRIENDS_PRESENCE_UPDATED'
    ? (msg.payload?.friends || []).find(f => f.username === username)?.onlineStatus
    : undefined;

async function register(username, displayName) {
  const res = await api('/api/auth/register', 'POST', {
    username,
    displayName,
    password: `StrongPass#2026_${username.slice(-4)}`
  });
  if (res.status !== 200 || !res.data?.authToken) {
    throw new Error(`register ${username} failed: ${res.status} ${JSON.stringify(res.data)}`);
  }
  return res.data.authToken;
}

async function run() {
  const reset = await api('/api/test/reset-isolated-db', 'POST', {});
  if (reset.status !== 200) throw new Error(`Failed to reset isolated test DB: ${JSON.stringify(reset)}`);

  const ts = Date.now().toString(36);
  const A = `test_iso_fa_${ts}`;
  const B = `test_iso_fb_${ts}`;
  const C = `test_iso_fc_${ts}`;
  const D = `test_iso_fd_${ts}`;
  const tA = await register(A, 'لاعب ألف');
  const tB = await register(B, 'لاعب باء');
  const tC = await register(C, 'لاعب جيم');
  const tD = await register(D, 'لاعب دال');

  // ---------------------------------------------------------------- SEARCH
  {
    const unauth = await api(`/api/friends/search?q=${B}`);
    check('Search: rejects unauthenticated callers (401)', unauth.status === 401, `status=${unauth.status}`);

    const short = await api('/api/friends/search?q=t', 'GET', null, tA);
    check('Search: queries shorter than 2 chars return no results', short.status === 200 && short.data.results?.length === 0);

    const exact = await api(`/api/friends/search?q=${encodeURIComponent('@' + B.toUpperCase())}`, 'GET', null, tA);
    check(
      'Search: exact username (case-insensitive, leading @) ranks first',
      exact.status === 200 && exact.data.results?.[0]?.username === B,
      `first=${exact.data.results?.[0]?.username}`
    );
    check(
      'Search: result has requestStatus NONE and no private fields',
      exact.data.results?.[0]?.requestStatus === 'NONE' &&
        !('passwordHash' in (exact.data.results?.[0] || {})) &&
        !('coins' in (exact.data.results?.[0] || {}))
    );

    const byName = await api(`/api/friends/search?q=${encodeURIComponent('لاعب باء')}`, 'GET', null, tA);
    check('Search: finds players by display name', byName.data.results?.some(r => r.username === B));

    const self = await api(`/api/friends/search?q=${A}`, 'GET', null, tA);
    check('Search: never returns the caller', !self.data.results?.some(r => r.username === A));

    const spoof = await api(`/api/friends/search?q=${B}&username=${C}`, 'GET', null, tA);
    check('Search: username spoofing rejected (403)', spoof.status === 403, `status=${spoof.status}`);

    const guest = await api('/api/auth/guest', 'POST', { guestId: `guest_fz${ts}`, displayName: 'ضيف' });
    const guestName = guest.data?.user?.username;
    const guestPartial = await api(`/api/friends/search?q=${encodeURIComponent(guestName.slice(0, 8))}`, 'GET', null, tA);
    const guestExact = await api(`/api/friends/search?q=${encodeURIComponent(guestName)}`, 'GET', null, tA);
    check(
      'Search: guest accounts discoverable only by exact username',
      !guestPartial.data.results?.some(r => r.username === guestName) &&
        guestExact.data.results?.some(r => r.username === guestName),
      guestName
    );
  }

  // ---------------------------------------------------------------- FRIEND REQUESTS
  const wsA = await connectWs(tA);
  const wsB = await connectWs(tB);
  wsA.send(JSON.stringify({ type: 'REGISTER_PRESENCE', authToken: tA, payload: { username: A } }));
  wsB.send(JSON.stringify({ type: 'REGISTER_PRESENCE', authToken: tB, payload: { username: B } }));
  await wsA.waitFor(m => m.type === 'FRIENDS_PRESENCE_UPDATED');
  await wsB.waitFor(m => m.type === 'FRIENDS_PRESENCE_UPDATED');

  {
    const unauth = await api('/api/friends/request', 'POST', { username: A, friendUsername: B });
    check('Request: unauthenticated send rejected (401)', unauth.status === 401);

    const spoof = await api('/api/friends/request', 'POST', { username: A, friendUsername: C }, tB);
    check('Request: sending on behalf of another user rejected (403)', spoof.status === 403);

    const selfReq = await api('/api/friends/request', 'POST', { username: A, friendUsername: A }, tA);
    check('Request: cannot befriend yourself (400)', selfReq.status === 400);

    const missing = await api('/api/friends/request', 'POST', { username: A, friendUsername: `nobody_${ts}` }, tA);
    check('Request: unknown username returns 404', missing.status === 404);

    const internal = await api('/api/friends/request', 'POST', { username: A, friendUsername: 'social_cache_x' }, tA);
    check('Request: internal cache accounts cannot be targeted', internal.status === 404);

    wsB.clear();
    const send = await api('/api/friends/request', 'POST', { username: A, friendUsername: B }, tA);
    check(
      'Request: A -> B creates a pending request (not an instant friendship)',
      send.status === 200 &&
        send.data.status === 'REQUEST_SENT' &&
        !send.data.friends?.some(f => f.username === B) &&
        send.data.outgoingRequests?.some(r => r.username === B),
      `status=${send.data.status}`
    );
    const live = await wsB.waitForOrNull(m => m.type === 'FRIEND_REQUEST_RECEIVED');
    check('Request: B receives FRIEND_REQUEST_RECEIVED instantly over WS', live?.payload?.from?.username === A);
    const livePresence = await wsB.waitForOrNull(
      m => m.type === 'FRIENDS_PRESENCE_UPDATED' && m.payload?.incomingRequests?.some(r => r.username === A)
    );
    check('Request: B receives an updated snapshot listing the incoming request', Boolean(livePresence));

    const dup = await api('/api/friends/request', 'POST', { username: A, friendUsername: B }, tA);
    const listB = await api(`/api/friends?username=${B}`, 'GET', null, tB);
    check(
      'Request: duplicate send is idempotent (single pending entry)',
      dup.status === 200 &&
        dup.data.status === 'ALREADY_REQUESTED' &&
        listB.data.incomingRequests?.filter(r => r.username === A).length === 1
    );

    const searchStatus = await api(`/api/friends/search?q=${B}`, 'GET', null, tA);
    const searchStatusB = await api(`/api/friends/search?q=${A}`, 'GET', null, tB);
    check(
      'Search: reflects OUTGOING / INCOMING request status',
      searchStatus.data.results?.[0]?.requestStatus === 'OUTGOING' &&
        searchStatusB.data.results?.[0]?.requestStatus === 'INCOMING'
    );

    const inviteBeforeAccept = await api('/api/rooms/create', 'POST', {
      roomName: 'غرفة قبل القبول',
      player: { id: `p_pre_${ts}`, username: A, displayName: 'لاعب ألف', avatar: '' },
      isPublic: false
    }, tA);
    const preCode = inviteBeforeAccept.data.room?.code;
    const preInvite = await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: B, roomCode: preCode }, tA);
    check('Invite: pending (unaccepted) request does not allow invites (403 NOT_FRIENDS)', preInvite.status === 403 && preInvite.data.code === 'NOT_FRIENDS');
    await api('/api/rooms/leave', 'POST', { code: preCode, playerId: `p_pre_${ts}`, username: A }, tA);

    const decline = await api('/api/friends/requests/decline', 'POST', { username: B, fromUsername: A }, tB);
    const afterDeclineA = await api(`/api/friends?username=${A}`, 'GET', null, tA);
    check(
      'Request: decline removes the request on both sides',
      decline.status === 200 &&
        !decline.data.incomingRequests?.some(r => r.username === A) &&
        !afterDeclineA.data.outgoingRequests?.some(r => r.username === B) &&
        !afterDeclineA.data.friends?.some(f => f.username === B)
    );

    await api('/api/friends/request', 'POST', { username: A, friendUsername: B }, tA);
    const cancel = await api('/api/friends/requests/cancel', 'POST', { username: A, toUsername: B }, tA);
    const afterCancelB = await api(`/api/friends?username=${B}`, 'GET', null, tB);
    check(
      'Request: cancel removes the request on both sides',
      cancel.status === 200 &&
        !cancel.data.outgoingRequests?.some(r => r.username === B) &&
        !afterCancelB.data.incomingRequests?.some(r => r.username === A)
    );

    const acceptMissing = await api('/api/friends/requests/accept', 'POST', { username: B, fromUsername: A }, tB);
    check('Request: accepting a non-existent request returns 404', acceptMissing.status === 404);

    await api('/api/friends/request', 'POST', { username: A, friendUsername: B }, tA);
    wsA.clear();
    const accept = await api('/api/friends/requests/accept', 'POST', { username: B, fromUsername: A }, tB);
    const listA = await api(`/api/friends?username=${A}`, 'GET', null, tA);
    check(
      'Request: accept creates a mutual friendship visible on both sides',
      accept.status === 200 &&
        accept.data.status === 'ACCEPTED' &&
        accept.data.friends?.some(f => f.username === A) &&
        listA.data.friends?.some(f => f.username === B) &&
        listA.data.outgoingRequests?.length === 0 &&
        accept.data.incomingRequests?.length === 0
    );
    const acceptedLive = await wsA.waitForOrNull(m => m.type === 'FRIEND_REQUEST_ACCEPTED');
    check('Request: A is notified live when B accepts', acceptedLive?.payload?.by?.username === B);
    const friendLive = await wsA.waitForOrNull(m => presenceOf(m, B) === 'ONLINE');
    check('Presence: newly accepted friend appears ONLINE in the live snapshot', Boolean(friendLive));

    const already = await api('/api/friends/request', 'POST', { username: A, friendUsername: B }, tA);
    check('Request: re-adding an existing friend returns 400 ALREADY_FRIENDS', already.status === 400 && already.data.code === 'ALREADY_FRIENDS');

    // Mutual intent: C -> A pending, then A -> C auto-accepts
    await api('/api/friends/request', 'POST', { username: C, friendUsername: A }, tC);
    const mutual = await api('/api/friends/request', 'POST', { username: A, friendUsername: C }, tA);
    const listC = await api(`/api/friends?username=${C}`, 'GET', null, tC);
    check(
      'Request: crossing requests auto-accept into a friendship',
      mutual.data.status === 'ACCEPTED' && listC.data.friends?.some(f => f.username === A),
      `status=${mutual.data.status}`
    );

    const searchFriend = await api(`/api/friends/search?q=${B}`, 'GET', null, tA);
    check('Search: friends are flagged isFriend / FRIEND', searchFriend.data.results?.[0]?.isFriend === true && searchFriend.data.results?.[0]?.requestStatus === 'FRIEND');
  }

  // ---------------------------------------------------------------- LEGACY APP BUILDS (/api/friends/add)
  {
    const L1 = `test_iso_fl1_${ts}`;
    const L2 = `test_iso_fl2_${ts}`;
    const tL1 = await register(L1, 'قديم أول');
    const tL2 = await register(L2, 'قديم ثاني');

    const legacySend = await api('/api/friends/add', 'POST', { username: L1, friendUsername: L2 }, tL1);
    check(
      'Legacy: /add pending request is NOT reported as success (old builds cannot show «تمت الإضافة»)',
      legacySend.status === 200 &&
        legacySend.data.success === false &&
        legacySend.data.pending === true &&
        legacySend.data.status === 'REQUEST_SENT' &&
        typeof legacySend.data.error === 'string' &&
        legacySend.data.error.includes('طلب صداقة'),
      `success=${legacySend.data.success}, pending=${legacySend.data.pending}`
    );
    check(
      'Legacy: pending /add response does not leak the friends snapshot',
      !('friends' in legacySend.data) && !('user' in legacySend.data)
    );

    const legacyDup = await api('/api/friends/add', 'POST', { username: L1, friendUsername: L2 }, tL1);
    check(
      'Legacy: repeated /add reports ALREADY_REQUESTED as pending, not success',
      legacyDup.data.success === false && legacyDup.data.status === 'ALREADY_REQUESTED'
    );

    const l2List = await api(`/api/friends?username=${L2}`, 'GET', null, tL2);
    check(
      'Legacy: incoming requester listed first in suggestions (flagged INCOMING) for builds without a requests section',
      l2List.data.suggestions?.[0]?.username === L1 && l2List.data.suggestions?.[0]?.requestStatus === 'INCOMING'
    );

    const legacyAccept = await api('/api/friends/add', 'POST', { username: L2, friendUsername: L1 }, tL2);
    const l1List = await api(`/api/friends?username=${L1}`, 'GET', null, tL1);
    check(
      'Legacy: tapping «إضافة» on the requester accepts (success=true, mutual friends)',
      legacyAccept.data.success === true &&
        legacyAccept.data.status === 'ACCEPTED' &&
        legacyAccept.data.friends?.some(f => f.username === L1) &&
        l1List.data.friends?.some(f => f.username === L2)
    );
    check(
      'Legacy: friends never appear in suggestions',
      !l1List.data.suggestions?.some(sg => sg.username === L2)
    );
  }

  // ---------------------------------------------------------------- PRESENCE
  {
    const wsC = await connectWs(tC);
    wsC.send(JSON.stringify({ type: 'REGISTER_PRESENCE', authToken: tC, payload: { username: C } }));
    const cOnline = await wsA.waitForOrNull(m => presenceOf(m, C) === 'ONLINE');
    check('Presence: friend C connecting shows ONLINE for A in real time', Boolean(cOnline));

    wsA.clear();
    wsC.close();
    const cOffline = await wsA.waitForOrNull(m => presenceOf(m, C) === 'OFFLINE');
    check('Presence: friend C disconnecting shows OFFLINE for A in real time', Boolean(cOffline));

    const restList = await api(`/api/friends?username=${A}`, 'GET', null, tA);
    check(
      'Presence: REST snapshot agrees (B ONLINE, C OFFLINE)',
      restList.data.friends?.find(f => f.username === B)?.onlineStatus === 'ONLINE' &&
        restList.data.friends?.find(f => f.username === C)?.onlineStatus === 'OFFLINE'
    );

    // Account switch on one socket: socket registered as C, then re-registers as D
    const wsSwitch = await connectWs(tC);
    wsSwitch.send(JSON.stringify({ type: 'REGISTER_PRESENCE', authToken: tC, payload: { username: C } }));
    await wsA.waitForOrNull(m => presenceOf(m, C) === 'ONLINE');
    wsA.clear();
    wsSwitch.send(JSON.stringify({ type: 'REGISTER_PRESENCE', authToken: tD, payload: { username: D } }));
    const switched = await wsA.waitForOrNull(m => presenceOf(m, C) === 'OFFLINE');
    check('Presence: switching accounts on a socket drops the previous account to OFFLINE', Boolean(switched));
    wsSwitch.close();
    // Let the legitimate OFFLINE update for the closed socket settle before measuring
    await sleep(400);

    const dedupeStart = wsA._messages.length;
    await api(`/api/friends?username=${A}`, 'GET', null, tA);
    await api('/api/moderation/unblock', 'POST', { username: A, targetUsername: `nobody_${ts}` }, tA);
    await sleep(300);
    const dupSnapshots = wsA._messages.slice(dedupeStart).filter(m => m.type === 'FRIENDS_PRESENCE_UPDATED').length;
    check('Presence: unchanged snapshots are not re-broadcast', dupSnapshots === 0, `extra=${dupSnapshots}`);
  }

  // ---------------------------------------------------------------- ROOM INVITES
  {
    const roomRes = await api('/api/rooms/create', 'POST', {
      roomName: 'غرفة ألف الخاصة',
      player: { id: `p_a_${ts}`, username: A, displayName: 'لاعب ألف', avatar: '' },
      categoryId: 'kuwait_heritage',
      stagesCount: 10,
      isPublic: false
    }, tA);
    const code = roomRes.data.room?.code;
    check('Invite: host room created', Boolean(code), code);

    const inRoom = await wsB.waitForOrNull(m => presenceOf(m, A) === 'IN_ROOM' && m.payload.friends.find(f => f.username === A)?.activeRoomCode === code);
    check('Presence: B sees A as IN_ROOM with the room code', Boolean(inRoom));

    const unauth = await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: B, roomCode: code });
    check('Invite: unauthenticated invite rejected (401)', unauth.status === 401);

    const spoofed = await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: B, roomCode: code }, tB);
    check('Invite: invite on behalf of another user rejected (403)', spoofed.status === 403);

    const nonFriend = await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: D, roomCode: code }, tA);
    check('Invite: non-friends cannot be invited (403 NOT_FRIENDS)', nonFriend.status === 403 && nonFriend.data.code === 'NOT_FRIENDS');

    const ghostRoom = await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: B, roomCode: 'ZZZZ9' }, tA);
    check('Invite: non-existent room rejected (404 ROOM_NOT_FOUND)', ghostRoom.status === 404 && ghostRoom.data.code === 'ROOM_NOT_FOUND');

    const notMember = await api('/api/friends/invite', 'POST', { fromUsername: C, toUsername: A, roomCode: code }, tC);
    check('Invite: sender must be a member of the room (403 NOT_ROOM_MEMBER)', notMember.status === 403 && notMember.data.code === 'NOT_ROOM_MEMBER');

    wsB.clear();
    const invite = await api('/api/friends/invite', 'POST', {
      fromUsername: A,
      toUsername: B,
      roomCode: code.toLowerCase(),
      roomName: '<script>spoofed</script>',
      stagesCount: 9999
    }, tA);
    check(
      'Invite: valid invite to a friend succeeds and is delivered live',
      invite.status === 200 && invite.data.deliveredLive === true,
      `status=${invite.status}`
    );
    check(
      'Invite: room metadata comes from the server, not the client',
      invite.data.invite?.roomName === 'غرفة ألف الخاصة' && invite.data.invite?.stagesCount === 10 && invite.data.invite?.roomCode === code
    );
    const liveInvite = await wsB.waitForOrNull(m => m.type === 'ROOM_INVITE_RECEIVED');
    check('Invite: B receives ROOM_INVITE_RECEIVED in real time', liveInvite?.payload?.invite?.roomCode === code);

    const listB = await api(`/api/friends?username=${B}`, 'GET', null, tB);
    check('Invite: pending invite listed for B', listB.data.pendingInvites?.some(i => i.roomCode === code));

    await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: B, roomCode: code }, tA);
    const listB2 = await api(`/api/friends?username=${B}`, 'GET', null, tB);
    check('Invite: repeated invite to the same room is de-duplicated', listB2.data.pendingInvites?.filter(i => i.roomCode === code).length === 1);

    wsA.clear();
    wsA.send(JSON.stringify({ type: 'SEND_ROOM_INVITE', authToken: tA, payload: { fromUsername: A, toUsername: D, roomCode: code } }));
    const wsFail = await wsA.waitForOrNull(m => m.type === 'ROOM_INVITE_FAILED');
    check('Invite: WS SEND_ROOM_INVITE applies the same validation (non-friend fails)', wsFail?.payload?.code === 'NOT_FRIENDS');

    wsA.send(JSON.stringify({ type: 'SEND_ROOM_INVITE', authToken: tA, payload: { fromUsername: A, toUsername: C, roomCode: code } }));
    const wsOk = await wsA.waitForOrNull(m => m.type === 'ROOM_INVITE_SENT');
    check('Invite: WS SEND_ROOM_INVITE to a friend succeeds', wsOk?.payload?.invite?.toUsername === C);

    const dismiss = await api('/api/friends/invites/dismiss', 'POST', { username: B, inviteId: listB2.data.pendingInvites?.[0]?.id }, tB);
    check('Invite: dismiss removes the invite', dismiss.status === 200 && !dismiss.data.pendingInvites?.some(i => i.roomCode === code));

    // Invite becomes invalid once the host leaves (room closes)
    await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: B, roomCode: code }, tA);
    await api('/api/rooms/leave', 'POST', { code, playerId: `p_a_${ts}`, username: A }, tA);
    const listB3 = await api(`/api/friends?username=${B}`, 'GET', null, tB);
    check('Invite: invites to closed rooms are pruned automatically', !listB3.data.pendingInvites?.some(i => i.roomCode === code));
    const listC3 = await api(`/api/friends?username=${C}`, 'GET', null, tC);
    check('Invite: WS-sent invite also pruned after room closes', !listC3.data.pendingInvites?.some(i => i.roomCode === code));
  }

  // ---------------------------------------------------------------- PRIVATE ROOM CODE VISIBILITY
  {
    // A (friend of B, not of D) waits in a private room
    const privRoom = await api('/api/rooms/create', 'POST', {
      roomName: 'غرفة سرية',
      player: { id: `p_priv_${ts}`, username: A, displayName: 'لاعب ألف', avatar: '' },
      isPublic: false
    }, tA);
    const privCode = privRoom.data.room?.code;
    const strangerSearch = await api(`/api/friends/search?q=${A}`, 'GET', null, tD);
    const strangerHit = strangerSearch.data.results?.find(r => r.username === A);
    const strangerSugg = (await api(`/api/friends?username=${D}`, 'GET', null, tD)).data.suggestions?.find(s => s.username === A);
    check(
      'Privacy: non-friends never receive a private room code (search + suggestions)',
      Boolean(privCode) && strangerHit && !strangerHit.activeRoomCode && !strangerHit.activeRoomName &&
        (!strangerSugg || (!strangerSugg.activeRoomCode && !strangerSugg.activeRoomName)),
      `search code=${strangerHit?.activeRoomCode}, suggestion code=${strangerSugg?.activeRoomCode}`
    );
    const friendView = (await api(`/api/friends?username=${B}`, 'GET', null, tB)).data.friends?.find(f => f.username === A);
    check('Privacy: mutual friends still see the room code (join button keeps working)', friendView?.activeRoomCode === privCode);

    // D sends a request to A: the request summary A receives must not leak D's room either, and vice versa
    const dRoom = await api('/api/rooms/create', 'POST', {
      roomName: 'غرفة دال',
      player: { id: `p_d_${ts}`, username: D, displayName: 'لاعب دال', avatar: '' },
      isPublic: false
    }, tD);
    await api('/api/friends/request', 'POST', { username: D, friendUsername: A }, tD);
    const aIncoming = (await api(`/api/friends?username=${A}`, 'GET', null, tA)).data.incomingRequests?.find(r => r.username === D);
    check('Privacy: friend-request summaries hide the requester room code', aIncoming && !aIncoming.activeRoomCode, `code=${aIncoming?.activeRoomCode}`);

    // Accepting a request that does not exist must not cancel the caller's own outgoing request
    const wrongAccept = await api('/api/friends/requests/accept', 'POST', { username: D, fromUsername: A }, tD);
    const dOut = (await api(`/api/friends?username=${D}`, 'GET', null, tD)).data.outgoingRequests?.some(r => r.username === A);
    const aIn = (await api(`/api/friends?username=${A}`, 'GET', null, tA)).data.incomingRequests?.some(r => r.username === D);
    check('Request: accepting a non-existent request (404) leaves the caller\'s outgoing request intact', wrongAccept.status === 404 && dOut && aIn);

    await api('/api/friends/requests/cancel', 'POST', { username: D, toUsername: A }, tD);
    await api('/api/rooms/leave', 'POST', { code: privCode, playerId: `p_priv_${ts}`, username: A }, tA);
    await api('/api/rooms/leave', 'POST', { code: dRoom.data.room?.code, playerId: `p_d_${ts}`, username: D }, tD);
  }

  // ---------------------------------------------------------------- REMOVE & BLOCK
  {
    const room2 = await api('/api/rooms/create', 'POST', {
      roomName: 'غرفة ثانية',
      player: { id: `p_a2_${ts}`, username: A, displayName: 'لاعب ألف', avatar: '' },
      isPublic: false
    }, tA);
    const code2 = room2.data.room?.code;
    await api('/api/friends/invite', 'POST', { fromUsername: A, toUsername: C, roomCode: code2 }, tA);

    const remove = await api('/api/friends/remove', 'POST', { username: A, friendUsername: C }, tA);
    const listC = await api(`/api/friends?username=${C}`, 'GET', null, tC);
    check(
      'Remove: friendship removed on both sides and pending invites dropped',
      remove.status === 200 &&
        !remove.data.friends?.some(f => f.username === C) &&
        !listC.data.friends?.some(f => f.username === A) &&
        !listC.data.pendingInvites?.some(i => i.roomCode === code2)
    );

    const removeEmpty = await api('/api/friends/remove', 'POST', { username: A, friendUsername: '' }, tA);
    check('Remove: empty target rejected (400)', removeEmpty.status === 400);

    await api('/api/friends/request', 'POST', { username: D, friendUsername: A }, tD);
    const block = await api('/api/moderation/block', 'POST', { username: A, targetUsername: B }, tA);
    await api('/api/moderation/block', 'POST', { username: A, targetUsername: D }, tA);
    const listA = await api(`/api/friends?username=${A}`, 'GET', null, tA);
    const listB = await api(`/api/friends?username=${B}`, 'GET', null, tB);
    const listD = await api(`/api/friends?username=${D}`, 'GET', null, tD);
    check(
      'Block: blocking removes the friendship on both sides',
      block.status === 200 &&
        !listA.data.friends?.some(f => f.username === B) &&
        !listB.data.friends?.some(f => f.username === A)
    );
    check(
      'Block: blocking clears pending friend requests',
      !listA.data.incomingRequests?.some(r => r.username === D) && !listD.data.outgoingRequests?.some(r => r.username === A)
    );
    const reqBlocked = await api('/api/friends/request', 'POST', { username: B, friendUsername: A }, tB);
    check('Block: blocked user cannot send a friend request (403)', reqBlocked.status === 403);
    const searchBlocked = await api(`/api/friends/search?q=${A}`, 'GET', null, tB);
    check('Block: blocked user hidden from search', !searchBlocked.data.results?.some(r => r.username === A));
    const sugg = listB.data.suggestions || [];
    check('Block: blocked user hidden from suggestions', !sugg.some(s => s.username === A));
  }

  wsA.close();
  wsB.close();

  console.log('');
  console.log(`=== FRIENDS SYSTEM VERIFICATION: ${passed}/${passed + failed} PASSED ===`);
  if (failed > 0) {
    console.log('Failed checks:');
    failures.forEach(f => console.log(`  - ${f}`));
    process.exit(1);
  }
  process.exit(0);
}

run().catch(err => {
  console.error('Friends system verification crashed:', err);
  process.exit(1);
});
