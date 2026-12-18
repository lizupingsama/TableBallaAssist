'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const {
  OP,
  FOUL_TURN_TIMER_TIMED_OUT,
  BALL_STATE_ON_TABLE,
  createInitialSnookerBalls,
  parseAimEventQueue,
  parseShotPacket,
  readBallUpdates,
  PacketWriter,
  PacketReader,
  decodeC2S,
  encodeS2C,
  parseSnkMotionComplete,
  writeSnkClubUser,
  encodeEnterRoom,
  encodeEndGame,
  encodeBallPositionSync,
} = require('./protocol.cjs');

const DASHBOARD_PATH = path.join(__dirname, 'dashboard.html');
const SOUNDS_DIR = path.join(__dirname, 'sounds');
let DASHBOARD_HTML = '<html><body><h1>Snooker Friend Server</h1></body></html>';
let DASHBOARD_BUILD = 'init';
let DASHBOARD_MTIME = 0;

function loadDashboardFresh() {
  try {
    const st = fs.statSync(DASHBOARD_PATH);
    if (st.mtimeMs !== DASHBOARD_MTIME) {
      const raw = fs.readFileSync(DASHBOARD_PATH, 'utf8');
      const m = raw.match(/DASHBOARD_BUILD\s*=\s*['"]([^'"]+)['"]/);
      const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 10);
      DASHBOARD_BUILD = (m && m[1] && m[1] !== '__DASHBOARD_BUILD__') ? m[1] : hash;
      DASHBOARD_HTML = raw.replace(/__DASHBOARD_BUILD__/g, DASHBOARD_BUILD);
      DASHBOARD_MTIME = st.mtimeMs;
    }
  } catch (_) {}
  return DASHBOARD_HTML;
}
loadDashboardFresh();

const SOUND_CACHE = new Map();
function readSoundFile(name) {
  if (SOUND_CACHE.has(name)) return SOUND_CACHE.get(name);
  try {
    const buf = fs.readFileSync(path.join(SOUNDS_DIR, name));
    SOUND_CACHE.set(name, buf);
    return buf;
  } catch (_) {
    return null;
  }
}

function createSnookerFriendServer(options = {}) {
  const host = options.host || process.env.HOST || '0.0.0.0';
  const port = options.port != null ? Number(options.port) : Number(process.env.PORT || 18890);
  const defaultTurnTimeSec = options.turnTimeSec || 45;
  const motionReconcileWaitMs = options.motionReconcileWaitMs != null ? options.motionReconcileWaitMs : 2500;
  const motionMaxWaitMs = options.motionMaxWaitMs != null ? options.motionMaxWaitMs : 45000;
  const disconnectForfeitMs = options.disconnectForfeitMs != null ? options.disconnectForfeitMs : 5000;
  const rangGanTimeoutSec = options.rangGanTimeoutSec || 15;
  const logger = options.logger || console;

  const rooms = new Map(); // roomId -> Room
  const connections = new Set(); // active ClientConn
  const startedAt = Date.now();
  let nextGuestId = 900000000;

  // Monitoring & telemetry state
  let totalPackets = 0;
  let packetsThisWindow = 0;
  let packetsPerSec = 0;
  let totalRoomsCreated = 0;
  let totalMatchesCompleted = 0;
  let peakOnlineUsers = 0;
  const recentMatches = []; // newest first, max 30
  const recentEvents = [];  // newest first, max 80
  const samples = [];       // rolling 60 samples (every 2s)
  const endedSnapshots = new Map(); // roomId -> final snapshot (max 15)

  function buildRoomSnapshot(room) {
    return {
      roomId: room.id,
      started: room.started,
      ended: room.ended,
      winnerChair: room.winnerChair || 0,
      winnerName: room.winnerName || '',
      curChairId: room.curChairId,
      inMotion: room.inMotion,
      awaitingRangGan: room.awaitingRangGan,
      isFuzhu: room.isFuzhu,
      turnTimeSec: room.turnTimeSec,
      turnDurationSec: room.turnDurationSec || room.turnTimeSec,
      turnStartedAt: room.turnStartedAt || 0,
      shotSeq: room.shotSeq || 0,
      scores: { 1: (room.scores && room.scores[1]) || 0, 2: (room.scores && room.scores[2]) || 0 },
      stats: {
        1: (room.stats && room.stats[1]) || { shots: 0, inBall: 0, foulTimes: 0, curLianGan: 0, maxLianGan: 0 },
        2: (room.stats && room.stats[2]) || { shots: 0, inBall: 0, foulTimes: 0, curLianGan: 0, maxLianGan: 0 },
      },
      chair1: room.chairs[1] ? {
        userId: room.chairs[1].userId,
        nickname: room.chairs[1].profile.nickname,
        level: room.chairs[1].profile.level,
        usingCubeId: room.chairs[1].profile.usingCubeId,
        ready: room.chairs[1].ready,
        rttMs: room.chairs[1].rttMs,
      } : null,
      chair2: room.chairs[2] ? {
        userId: room.chairs[2].userId,
        nickname: room.chairs[2].profile.nickname,
        level: room.chairs[2].profile.level,
        usingCubeId: room.chairs[2].profile.usingCubeId,
        ready: room.chairs[2].ready,
        rttMs: room.chairs[2].rttMs,
      } : null,
      balls: room.balls || [],
      aim: room.aim || null,
      lastShot: room.lastShot || null,
      chatMessages: room.chatMessages || [],
      shotLog: room.shotLog || [],
      spectatorCount: room.spectators ? room.spectators.size : 0,
      now: Date.now(),
    };
  }

  function emitSpectator(room, eventName, payload) {
    if (!room || !room.spectators || room.spectators.size === 0) return;
    const sseChunk = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    const wsChunk = JSON.stringify({ event: eventName, data: payload });
    for (const sub of [...room.spectators]) {
      try {
        if (sub && sub.__isWsMonitor) {
          if (sub.readyState === WebSocket.OPEN) sub.send(wsChunk);
          else room.spectators.delete(sub);
        } else {
          sub.write(sseChunk);
        }
      } catch (_) {
        room.spectators.delete(sub);
      }
    }
  }

  function closeSpectators(room) {
    if (!room || !room.spectators) return;
    for (const sub of [...room.spectators]) {
      try {
        if (sub && sub.__isWsMonitor) {
          if (sub.subscribedRoom === room) sub.subscribedRoom = null;
        } else {
          sub.end();
        }
      } catch (_) {}
    }
    room.spectators.clear();
  }

  function saveEndedSnapshot(room) {
    const snap = buildRoomSnapshot(room);
    snap.ended = true;
    endedSnapshots.set(room.id, snap);
    while (endedSnapshots.size > 15) {
      const oldestKey = endedSnapshots.keys().next().value;
      endedSnapshots.delete(oldestKey);
    }
    return snap;
  }

  function applyBallUpdatesToRoom(room, updates) {
    if (!Array.isArray(updates) || updates.length === 0) return;
    if (!Array.isArray(room.balls) || room.balls.length === 0) {
      room.balls = createInitialSnookerBalls();
    }
    const byIndex = new Map();
    for (const b of room.balls) byIndex.set(b.ballIndex, b);
    for (const u of updates) {
      byIndex.set(u.ballIndex, {
        state: u.state,
        ballIndex: u.ballIndex,
        ballNumber: u.ballNumber,
        x: u.x || 0,
        y: u.y || 0,
        runnerIndex: u.runnerIndex || 0,
      });
    }
    room.balls = [...byIndex.values()].sort((a, b) => a.ballIndex - b.ballIndex);
  }

  function pushEvent(kind, msg) {
    recentEvents.unshift({ ts: Date.now(), kind, msg });
    if (recentEvents.length > 80) recentEvents.length = 80;
  }

  function log(...args) {
    if (logger && typeof logger.log === 'function') {
      logger.log('[snk-friend]', ...args);
    }
  }

  function sendPacket(conn, code, bodyBuf) {
    if (!conn || !conn.ws || conn.ws.readyState !== WebSocket.OPEN) return;
    try {
      conn.ws.send(encodeS2C(code, bodyBuf));
    } catch (err) {
      log('sendPacket error', code, err.message);
    }
  }

  function sendJsonResp(conn, obj) {
    const w = new PacketWriter(128);
    w.writeUTF(JSON.stringify(obj));
    sendPacket(conn, OP.S2C_SNK_FRIEND_RESP, w.toBuffer());
  }

  function sendSystemNotice(conn, text) {
    const w = new PacketWriter(64);
    w.writeUTF(String(text || ''));
    w.writeInt(0);
    sendPacket(conn, OP.S2C_SYSTEM_NOTICE, w.toBuffer());
  }

  function generateRoomId() {
    for (let attempt = 0; attempt < 200; attempt++) {
      const id = 1000 + Math.floor(Math.random() * 9000);
      if (!rooms.has(id)) return id;
    }
    for (let id = 1000; id <= 9999; id++) {
      if (!rooms.has(id)) return id;
    }
    return 10000 + Math.floor(Math.random() * 89999);
  }

  function getRoomPlayers(room) {
    const list = [];
    if (room.chairs[1]) list.push(room.chairs[1]);
    if (room.chairs[2]) list.push(room.chairs[2]);
    return list;
  }

  function getOpponent(room, chairId) {
    return room.chairs[chairId === 1 ? 2 : 1] || null;
  }

  function getDeduplicatedOnlinePlayers() {
    const byId = new Map();
    const now = Date.now();
    for (const c of connections) {
      if (!c.loggedIn && !c.userId) continue;
      const uid = c.userId || 0;
      if (!uid) continue;
      const existing = byId.get(uid);
      const state = c.room ? (c.room.started ? 'playing' : 'waiting') : 'lobby';
      const priority = state === 'playing' ? 3 : (state === 'waiting' ? 2 : 1);
      if (!existing || priority > existing._priority) {
        byId.set(uid, {
          userId: uid,
          nickname: (c.profile && c.profile.nickname) || ('玩家' + uid),
          level: (c.profile && c.profile.level) || 1,
          usingCubeId: (c.profile && c.profile.usingCubeId) || 90001,
          state,
          roomId: c.room ? c.room.id : 0,
          rttMs: c.rttMs != null ? c.rttMs : (existing ? existing.rttMs : null),
          onlineSec: Math.floor((now - (existing ? Math.min(existing._connectedAt, c.connectedAt) : c.connectedAt)) / 1000),
          _connectedAt: existing ? Math.min(existing._connectedAt, c.connectedAt) : c.connectedAt,
          _priority: priority,
        });
      } else if (existing && c.rttMs != null && existing.rttMs == null) {
        existing.rttMs = c.rttMs;
      }
    }
    const list = [];
    for (const entry of byId.values()) {
      list.push({
        userId: entry.userId,
        nickname: entry.nickname,
        level: entry.level,
        usingCubeId: entry.usingCubeId,
        state: entry.state,
        roomId: entry.roomId,
        rttMs: entry.rttMs,
        onlineSec: entry.onlineSec,
      });
    }
    list.sort((a, b) => (b.roomId ? 1 : 0) - (a.roomId ? 1 : 0) || b.onlineSec - a.onlineSec);
    if (list.length > peakOnlineUsers) peakOnlineUsers = list.length;
    return list;
  }

  function buildStatsPayload() {
    const now = Date.now();
    const onlineList = getDeduplicatedOnlinePlayers();
    const activeRooms = [];
    let waitingRooms = 0;
    let playingRooms = 0;
    for (const room of rooms.values()) {
      if (room.ended) continue;
      if (room.started) playingRooms += 1;
      else waitingRooms += 1;
      activeRooms.push({
        roomId: room.id,
        started: room.started,
        curChairId: room.curChairId,
        isFuzhu: room.isFuzhu,
        turnTimeSec: room.turnTimeSec,
        shotSeq: room.shotSeq,
        score1: room.scores[1] || 0,
        score2: room.scores[2] || 0,
        chatCount: (room.chatMessages && room.chatMessages.length) || 0,
        spectatorCount: (room.spectators && room.spectators.size) || 0,
        ageSec: Math.floor((now - (room.startedAt || room.createdAt)) / 1000),
        chair1: room.chairs[1] ? {
          userId: room.chairs[1].userId,
          nickname: room.chairs[1].profile.nickname,
          ready: room.chairs[1].ready,
        } : null,
        chair2: room.chairs[2] ? {
          userId: room.chairs[2].userId,
          nickname: room.chairs[2].profile.nickname,
          ready: room.chairs[2].ready,
        } : null,
      });
    }
    let lobbyConnections = 0;
    let battleConnections = 0;
    for (const c of connections) {
      if (c.role === 'lobby') lobbyConnections += 1;
      else battleConnections += 1;
    }
    const mem = process.memoryUsage();
    loadDashboardFresh();
    return {
      ok: true,
      service: 'snooker-friend-server',
      dashboardBuild: DASHBOARD_BUILD,
      now,
      startedAt,
      uptimeSec: Math.floor((now - startedAt) / 1000),
      nodeVersion: process.version,
      connections: connections.size,
      lobbyConnections,
      battleConnections,
      onlineUsers: onlineList.length,
      peakOnlineUsers,
      rooms: activeRooms.length,
      waitingRooms,
      playingRooms,
      totalRoomsCreated,
      totalMatchesCompleted,
      totalPackets,
      packetsPerSec,
      memoryMB: {
        rss: Math.round(mem.rss / 1048576),
        heapUsed: Math.round(mem.heapUsed / 1048576),
        heapTotal: Math.round(mem.heapTotal / 1048576),
      },
      activeRooms,
      onlinePlayerList: onlineList,
      recentMatches,
      recentEvents,
      samples,
    };
  }

  function clearRoomTimers(room) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.motionReconcileTimer) {
      clearTimeout(room.motionReconcileTimer);
      room.motionReconcileTimer = null;
    }
    if (room.motionMaxTimer) {
      clearTimeout(room.motionMaxTimer);
      room.motionMaxTimer = null;
    }
    for (const cid of [1, 2]) {
      if (room.disconnectTimers[cid]) {
        clearTimeout(room.disconnectTimers[cid]);
        room.disconnectTimers[cid] = null;
      }
    }
  }

  function destroyRoom(room) {
    clearRoomTimers(room);
    if (!room.ended) {
      room.ended = true;
      const snap = saveEndedSnapshot(room);
      emitSpectator(room, 'ended', snap);
    }
    closeSpectators(room);
    for (const p of getRoomPlayers(room)) {
      if (p.room === room) {
        p.room = null;
        p.chairId = 0;
        p.ready = false;
        p.viewReady = false;
      }
    }
    room.chairs[1] = null;
    room.chairs[2] = null;
    rooms.delete(room.id);
    log('room destroyed', room.id);
    pushEvent('room', `房间 #${room.id} 已回收`);
  }

  function broadcastUserList(room) {
    const players = getRoomPlayers(room);
    const w = new PacketWriter(512);
    w.writeInt(players.length);
    for (const p of players) {
      writeSnkClubUser(w, p);
    }
    const payload = w.toBuffer();
    for (const p of players) {
      if (p.viewReady) {
        sendPacket(p, OP.S2C_SNK_USER, payload);
      }
    }
  }

  function sendPutHandState(targetConn, chairId, ready) {
    const w = new PacketWriter(16);
    w.writeBoolean(true);
    w.writeInt(0);
    w.writeInt(0);
    w.writeInt(chairId);
    w.writeBoolean(!!ready);
    sendPacket(targetConn, OP.S2C_SNK_PUT_HAND, w.toBuffer());
  }

  function broadcastPutHandState(room, chairId, ready) {
    for (const p of getRoomPlayers(room)) {
      if (p.viewReady) {
        sendPutHandState(p, chairId, ready);
      }
    }
  }

  function broadcastChangeTurn(room, chairId, timeSec, rangGanChairId) {
    room.turnStartedAt = Date.now();
    room.turnDurationSec = timeSec;
    room.aim = { chairId, angle: null, power: 0, englishX: 0, englishY: 0, updatedAt: room.turnStartedAt };
    const w = new PacketWriter(16);
    w.writeInt(chairId);
    w.writeInt(timeSec);
    w.writeInt(rangGanChairId || 0);
    const payload = w.toBuffer();
    for (const p of getRoomPlayers(room)) {
      sendPacket(p, OP.S2C_SNK_CHANGE_TURN, payload);
    }
    emitSpectator(room, 'snapshot', buildRoomSnapshot(room));
  }

  function scheduleTurnTimer(room, durationSec) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    const ms = Math.max(2000, (durationSec + 1) * 1000);
    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      handleTurnTimeout(room);
    }, ms);
  }

  function startMatch(room) {
    if (room.started) return;
    const p1 = room.chairs[1];
    const p2 = room.chairs[2];
    if (!p1 || !p2) return;

    room.started = true;
    room.startedAt = Date.now();
    room.ended = false;
    room.inMotion = false;
    room.awaitingRangGan = false;
    room.rangGanPrevChair = 0;
    room.rangGanBallsRaw = null;
    room.shotSeq = 0;
    room.motionReports = new Map();
    room.scores = { 1: 0, 2: 0 };
    room.stats = {
      1: { shots: 0, inBall: 0, foulTimes: 0, curLianGan: 0, maxLianGan: 0, onGanClear: false },
      2: { shots: 0, inBall: 0, foulTimes: 0, curLianGan: 0, maxLianGan: 0, onGanClear: false },
    };
    room.curChairId = 1;
    room.balls = createInitialSnookerBalls();
    room.lastShot = null;
    room.shotLog = [];
    room.lastActivity = Date.now();

    log('match started in room', room.id, 'p1=', p1.userId, 'p2=', p2.userId);
    pushEvent('match', `房 #${room.id} 开赛：${p1.profile.nickname} vs ${p2.profile.nickname}`);

    const beginW = new PacketWriter(8);
    beginW.writeInt(room.curChairId);
    const beginBuf = beginW.toBuffer();
    sendPacket(p1, OP.S2C_SNK_BEGIN_GAME, beginBuf);
    sendPacket(p2, OP.S2C_SNK_BEGIN_GAME, beginBuf);

    broadcastChangeTurn(room, room.curChairId, room.turnTimeSec, 0);
    scheduleTurnTimer(room, room.turnTimeSec);
  }

  function finishMatch(room, winChairId, reason = '') {
    if (room.ended) return;
    room.ended = true;
    room.started = false;
    room.inMotion = false;
    room.awaitingRangGan = false;
    clearRoomTimers(room);

    const players = getRoomPlayers(room);
    const resolvedWinner = (winChairId === 1 || winChairId === 2)
      ? winChairId
      : ((room.scores[1] || 0) >= (room.scores[2] || 0) ? 1 : 2);

    const p1 = room.chairs[1];
    const p2 = room.chairs[2];
    const p1Name = (p1 && p1.profile && p1.profile.nickname) || '玩家1';
    const p2Name = (p2 && p2.profile && p2.profile.nickname) || '玩家2';
    const winnerName = resolvedWinner === 1 ? p1Name : p2Name;
    room.winnerChair = resolvedWinner;
    room.winnerName = winnerName;

    totalMatchesCompleted += 1;
    recentMatches.unshift({
      roomId: room.id,
      endedAt: Date.now(),
      durationSec: Math.floor((Date.now() - (room.startedAt || room.createdAt)) / 1000),
      p1Name,
      p2Name,
      score1: room.scores[1] || 0,
      score2: room.scores[2] || 0,
      winnerChair: resolvedWinner,
      winnerName,
      shots: room.shotSeq || 0,
    });
    if (recentMatches.length > 30) recentMatches.length = 30;

    log('match finished in room', room.id, 'winner=', resolvedWinner, 'scores=', room.scores, 'reason=', reason);
    pushEvent('match', `房 #${room.id} 完赛：${p1Name} ${room.scores[1] || 0}:${room.scores[2] || 0} ${p2Name}（胜者：${winnerName}）`);
    const finalSnap = saveEndedSnapshot(room);
    emitSpectator(room, 'ended', finalSnap);

    for (const recipient of players) {
      if (recipient.ws && recipient.ws.readyState === WebSocket.OPEN) {
        const body = encodeEndGame({
          sceneId: room.sceneId,
          winChairId: resolvedWinner,
          players,
          scores: room.scores,
          stats: room.stats,
          reason,
          isOpenNew: recipient.isOpenNew || 0,
        });
        sendPacket(recipient, OP.S2C_SNK_END_GAME, body);
      }
    }

    destroyRoom(room);
  }

  function handleTurnTimeout(room) {
    if (!room.started || room.ended || room.inMotion) return;
    room.lastActivity = Date.now();

    if (room.awaitingRangGan) {
      room.awaitingRangGan = false;
      room.rangGanBallsRaw = null;
      broadcastChangeTurn(room, room.curChairId, room.turnTimeSec, 0);
      scheduleTurnTimer(room, room.turnTimeSec);
      return;
    }

    const timedOutChair = room.curChairId;
    const nextChair = timedOutChair === 1 ? 2 : 1;
    room.scores[nextChair] = (room.scores[nextChair] || 0) + 4;
    if (room.stats[timedOutChair]) {
      room.stats[timedOutChair].foulTimes += 1;
      room.stats[timedOutChair].curLianGan = 0;
    }
    pushEvent('warn', `房 #${room.id} ${timedOutChair}号位出杆超时，判罚4分`);

    const foulW = new PacketWriter(8);
    foulW.writeInt(timedOutChair);
    foulW.writeInt(FOUL_TURN_TIMER_TIMED_OUT);
    const foulBuf = foulW.toBuffer();
    for (const p of getRoomPlayers(room)) {
      sendPacket(p, OP.S2C_SNK_FOUL, foulBuf);
    }

    room.curChairId = nextChair;
    broadcastChangeTurn(room, nextChair, room.turnTimeSec, 0);
    scheduleTurnTimer(room, room.turnTimeSec);
  }

  function resolveMotionComplete(room) {
    if (!room.started || room.ended || !room.inMotion) return;
    if (room.motionReconcileTimer) {
      clearTimeout(room.motionReconcileTimer);
      room.motionReconcileTimer = null;
    }
    if (room.motionMaxTimer) {
      clearTimeout(room.motionMaxTimer);
      room.motionMaxTimer = null;
    }

    const shooterChair = room.curChairId;
    const otherChair = shooterChair === 1 ? 2 : 1;
    const report = room.motionReports.get(shooterChair) || room.motionReports.get(otherChair);
    room.inMotion = false;
    room.motionReports.clear();
    room.lastActivity = Date.now();

    if (!report) {
      room.curChairId = otherChair;
      broadcastChangeTurn(room, room.curChairId, room.turnTimeSec, 0);
      scheduleTurnTimer(room, room.turnTimeSec);
      return;
    }

    room.scores[1] = report.score1;
    room.scores[2] = report.score2;
    if (report.balls && report.balls.length > 0) {
      applyBallUpdatesToRoom(room, report.balls);
    }
    const shooterConn = room.chairs[shooterChair];
    if (!Array.isArray(room.shotLog)) room.shotLog = [];
    room.shotLog.unshift({
      seq: room.shotSeq,
      chairId: shooterChair,
      nickname: (shooterConn && shooterConn.profile && shooterConn.profile.nickname) || ('玩家' + shooterChair),
      deltaScore: report.curGetScore || 0,
      foulId: report.foulId || 0,
      pocketedCount: report.pocketedOkCount || 0,
      score1: report.score1,
      score2: report.score2,
      ts: Date.now(),
    });
    if (room.shotLog.length > 25) room.shotLog.length = 25;

    const shooterStats = room.stats[shooterChair];
    if (shooterStats) {
      if (report.foulId > 0) {
        shooterStats.foulTimes += 1;
        shooterStats.curLianGan = 0;
      } else if (report.pocketedOkCount > 0) {
        shooterStats.inBall += report.pocketedOkCount;
        shooterStats.curLianGan += report.curGetScore;
        if (shooterStats.curLianGan > shooterStats.maxLianGan) {
          shooterStats.maxLianGan = shooterStats.curLianGan;
        }
      } else {
        shooterStats.curLianGan = 0;
      }
    }

    if (report.outcomeType === 2) {
      const winner = (report.nextChairId === 1 || report.nextChairId === 2)
        ? report.nextChairId
        : (room.scores[1] >= room.scores[2] ? 1 : 2);
      finishMatch(room, winner, '');
      return;
    }

    const nextChair = (report.nextChairId === 1 || report.nextChairId === 2)
      ? report.nextChairId
      : otherChair;

    if (report.balls && report.balls.length > 0) {
      const posBuf = encodeBallPositionSync(report.balls, report.score1, report.score2);
      for (const p of getRoomPlayers(room)) {
        sendPacket(p, OP.S2C_SNK_CHANGE_BALL_POS, posBuf);
      }
    }

    if (report.rangGanChairId > 0 && report.rangGanChairId === nextChair && room.rangGanBallsRaw) {
      room.awaitingRangGan = true;
      room.rangGanPrevChair = shooterChair;
      room.curChairId = nextChair;
      broadcastChangeTurn(room, nextChair, rangGanTimeoutSec, nextChair);
      scheduleTurnTimer(room, rangGanTimeoutSec);
      return;
    }

    room.awaitingRangGan = false;
    room.rangGanBallsRaw = null;
    room.curChairId = nextChair;
    broadcastChangeTurn(room, nextChair, room.turnTimeSec, 0);
    scheduleTurnTimer(room, room.turnTimeSec);
  }

  function seatAndEnterRoom(conn, room, chairId, action) {
    if (conn.room && conn.room !== room) {
      removePlayerFromRoom(conn, false);
    }

    conn.role = 'battle';
    conn.room = room;
    conn.chairId = chairId;
    conn.ready = false;
    conn.viewReady = false;
    room.chairs[chairId] = conn;
    room.lastActivity = Date.now();

    sendJsonResp(conn, {
      ok: true,
      action,
      roomId: room.id,
      chairId,
      isFuzhu: room.isFuzhu,
      turnTime: room.turnTimeSec,
    });

    const enterBody = encodeEnterRoom({
      roomId: room.id,
      sceneId: room.sceneId,
      roomName: '好友斯诺克',
      isFuzhu: room.isFuzhu,
    });
    sendPacket(conn, OP.S2C_ENTER_ROOM, enterBody);

    const ruleW = new PacketWriter(4);
    ruleW.writeByte(room.isFuzhu ? 0 : 1);
    sendPacket(conn, OP.S2C_SNK_RULES, ruleW.toBuffer());
  }

  function removePlayerFromRoom(conn, explicitLeave) {
    const room = conn.room;
    if (!room) return;
    const chairId = conn.chairId;
    const opp = getOpponent(room, chairId);

    if (explicitLeave) {
      sendPacket(conn, OP.S2C_SNK_CLUB_OUT_ROOM, Buffer.alloc(0));
    }

    if (room.started && !room.ended) {
      if (explicitLeave || !opp) {
        if (opp) {
          finishMatch(room, opp.chairId, '');
        } else {
          destroyRoom(room);
        }
        return;
      }

      const offW = new PacketWriter(4);
      offW.writeShort(chairId);
      sendPacket(opp, OP.S2C_SNK_OFFLINE, offW.toBuffer());
      pushEvent('warn', `房 #${room.id} ${conn.profile.nickname} 断线，等待判负计时`);

      if (!room.disconnectTimers[chairId]) {
        room.disconnectTimers[chairId] = setTimeout(() => {
          room.disconnectTimers[chairId] = null;
          if (!room.ended && room.chairs[chairId] === conn) {
            finishMatch(room, opp.chairId, '');
          }
        }, disconnectForfeitMs);
      }
      return;
    }

    if (room.chairs[chairId] === conn) {
      room.chairs[chairId] = null;
    }
    conn.room = null;
    conn.chairId = 0;
    conn.ready = false;
    conn.viewReady = false;

    if (!opp) {
      destroyRoom(room);
    } else {
      opp.ready = false;
      broadcastUserList(room);
      if (opp.viewReady) {
        sendPutHandState(opp, opp.chairId, false);
      }
    }
  }

  function handleCustomReq(conn, body) {
    let req;
    try {
      const r = new PacketReader(body);
      req = JSON.parse(r.readUTF());
    } catch (err) {
      sendJsonResp(conn, { ok: false, error: '请求格式错误' });
      return;
    }

    if (req.profile && typeof req.profile === 'object') {
      conn.profile = sanitizeProfile(req.profile);
      if (req.profile.id != null && Number.isFinite(Number(req.profile.id)) && Number(req.profile.id) > 0) {
        conn.userId = Math.trunc(Number(req.profile.id));
      }
    }
    if (req.isOpenNew != null && Number.isFinite(Number(req.isOpenNew))) {
      conn.isOpenNew = Math.trunc(Number(req.isOpenNew));
    }
    if (req.role === 'lobby') {
      conn.role = 'lobby';
    }
    if (req.rttMs != null && Number.isFinite(Number(req.rttMs)) && Number(req.rttMs) >= 0) {
      conn.rttMs = Math.min(9999, Math.round(Number(req.rttMs)));
    }

    const action = String(req.action || '');

    if (action === 'hello') {
      conn.loggedIn = true;
      conn.role = req.role === 'battle' ? 'battle' : 'lobby';
      const onlineUsers = getDeduplicatedOnlinePlayers().length;
      const openRooms = [];
      for (const room of rooms.values()) {
        if (!room.started && !room.ended) {
          const players = getRoomPlayers(room);
          if (players.length === 1) {
            openRooms.push({
              roomId: room.id,
              hostName: (players[0].profile && players[0].profile.nickname) || '玩家1',
              isFuzhu: room.isFuzhu,
              turnTime: room.turnTimeSec,
              players: players.length,
            });
          }
        }
      }
      if (!conn._helloLogged) {
        conn._helloLogged = true;
        pushEvent('info', `玩家上线：${conn.profile.nickname} (ID:${conn.userId})`);
      }
      sendJsonResp(conn, {
        ok: true,
        action: 'hello',
        onlineUsers,
        rooms: openRooms,
      });
      return;
    }

    if (action === 'list') {
      const openRooms = [];
      for (const room of rooms.values()) {
        if (!room.started && !room.ended) {
          const players = getRoomPlayers(room);
          if (players.length === 1) {
            openRooms.push({
              roomId: room.id,
              hostName: (players[0].profile && players[0].profile.nickname) || '玩家1',
              isFuzhu: room.isFuzhu,
              turnTime: room.turnTimeSec,
              players: players.length,
            });
          }
        }
      }
      sendJsonResp(conn, {
        ok: true,
        action: 'list',
        onlineUsers: getDeduplicatedOnlinePlayers().length,
        rooms: openRooms,
      });
      return;
    }

    if (action === 'create') {
      const roomId = generateRoomId();
      const turnTimeSec = Math.max(15, Math.min(120, Math.trunc(Number(req.turnTime) || defaultTurnTimeSec)));
      const room = {
        id: roomId,
        sceneId: 0,
        isFuzhu: req.isFuzhu !== false,
        turnTimeSec,
        chairs: { 1: null, 2: null },
        started: false,
        startedAt: 0,
        ended: false,
        curChairId: 1,
        inMotion: false,
        awaitingRangGan: false,
        rangGanPrevChair: 0,
        rangGanBallsRaw: null,
        shotSeq: 0,
        motionReports: new Map(),
        scores: { 1: 0, 2: 0 },
        stats: {},
        turnTimer: null,
        motionReconcileTimer: null,
        motionMaxTimer: null,
        disconnectTimers: { 1: null, 2: null },
        balls: createInitialSnookerBalls(),
        aim: null,
        lastShot: null,
        turnStartedAt: 0,
        turnDurationSec: turnTimeSec,
        shotLog: [],
        spectators: new Set(),
        chatMessages: [],
        chatSeq: 0,
        createdAt: Date.now(),
        lastActivity: Date.now(),
      };
      rooms.set(roomId, room);
      totalRoomsCreated += 1;
      log('room created', roomId, 'by user', conn.userId, 'fuzhu=', room.isFuzhu, 'turnTime=', turnTimeSec);
      pushEvent('room', `${conn.profile.nickname} 创建房间 #${roomId}（${room.isFuzhu ? '有辅助' : '无辅助'} · ${turnTimeSec}s）`);
      seatAndEnterRoom(conn, room, 1, 'create');
      return;
    }

    if (action === 'join') {
      const roomId = Math.trunc(Number(req.roomId));
      const room = rooms.get(roomId);
      if (!room || room.ended) {
        sendJsonResp(conn, { ok: false, action: 'join', error: '房间不存在或已解散' });
        sendSystemNotice(conn, '房间不存在或已解散');
        return;
      }
      if (room.started) {
        sendJsonResp(conn, { ok: false, action: 'join', error: '该房间对局已开始' });
        sendSystemNotice(conn, '该房间对局已开始');
        return;
      }
      const existing = getRoomPlayers(room);
      if (existing.some(p => p.userId === conn.userId)) {
        sendJsonResp(conn, { ok: false, action: 'join', error: '不能加入自己所在的房间，请使用另一个账号' });
        sendSystemNotice(conn, '不能加入自己所在的房间，请使用另一个账号');
        return;
      }
      const freeChair = !room.chairs[1] ? 1 : (!room.chairs[2] ? 2 : 0);
      if (!freeChair) {
        sendJsonResp(conn, { ok: false, action: 'join', error: '房间人数已满' });
        sendSystemNotice(conn, '房间人数已满');
        return;
      }
      log('user', conn.userId, 'joined room', roomId, 'chair=', freeChair);
      pushEvent('room', `${conn.profile.nickname} 加入房间 #${roomId}（${freeChair}号位）`);
      seatAndEnterRoom(conn, room, freeChair, 'join');
      return;
    }

    if (action === 'quick') {
      for (const room of rooms.values()) {
        if (!room.started && !room.ended) {
          const existing = getRoomPlayers(room);
          if (existing.length === 1 && existing[0].userId !== conn.userId) {
            const freeChair = !room.chairs[1] ? 1 : 2;
            log('user', conn.userId, 'quick-joined room', room.id, 'chair=', freeChair);
            pushEvent('room', `${conn.profile.nickname} 快速匹配进入房间 #${room.id}`);
            seatAndEnterRoom(conn, room, freeChair, 'quick');
            return;
          }
        }
      }
      req.action = 'create';
      const w = new PacketWriter(256);
      w.writeUTF(JSON.stringify(req));
      handleCustomReq(conn, w.toBuffer());
      return;
    }

    if (action === 'chat') {
      const room = conn.room;
      if (!room || room.ended) {
        sendJsonResp(conn, { ok: false, action: 'chat', error: '当前未在斯诺克房间内' });
        return;
      }
      const now = Date.now();
      if (conn.lastChatAt && now - conn.lastChatAt < 350) {
        sendJsonResp(conn, { ok: false, action: 'chat', error: '发言太快，请稍候' });
        return;
      }
      const rawText = String(req.text == null ? '' : req.text)
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, 80);
      if (!rawText) {
        sendJsonResp(conn, { ok: false, action: 'chat', error: '消息不能为空' });
        return;
      }
      conn.lastChatAt = now;
      room.lastActivity = now;
      room.chatSeq = (room.chatSeq || 0) + 1;
      const msg = {
        id: room.chatSeq,
        roomId: room.id,
        chairId: conn.chairId,
        userId: conn.userId,
        nickname: (conn.profile && conn.profile.nickname) || ('玩家' + conn.chairId),
        text: rawText,
        ts: now,
      };
      if (!Array.isArray(room.chatMessages)) room.chatMessages = [];
      room.chatMessages.push(msg);
      if (room.chatMessages.length > 30) room.chatMessages.shift();
      pushEvent('info', `房 #${room.id} 聊天 [${msg.nickname}]: ${rawText}`);
      for (const p of getRoomPlayers(room)) {
        sendJsonResp(p, { ok: true, action: 'chat', roomId: room.id, message: msg });
      }
      emitSpectator(room, 'chat', msg);
      return;
    }

    sendJsonResp(conn, { ok: false, error: '未知操作' });
  }

  function sanitizeProfile(raw) {
    const str = (v, max = 64, fb = '') => {
      if (v == null) return fb;
      return String(v).slice(0, max);
    };
    const int = (v, fb = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.trunc(n) : fb;
    };
    const skinRaw = (raw && typeof raw.skin === 'object' && raw.skin) || {};
    return {
      nickname: str(raw.nickname, 32, '斯诺克玩家'),
      head: str(raw.head, 128, 'head0'),
      headFrame: str(raw.headFrame, 64, ''),
      sex: int(raw.sex, 1),
      level: Math.max(1, int(raw.level, 1)),
      coins: Math.max(0, int(raw.coins, 0)),
      gems: Math.max(0, int(raw.gems, 0)),
      usingCubeId: int(raw.usingCubeId, 90001) || 90001,
      curCueLevel: int(raw.curCueLevel, 1),
      cueStar: int(raw.cueStar, 0),
      curCueColor: int(raw.curCueColor, 0),
      cueTipLine: int(raw.cueTipLine, 300) || 300,
      cueSpin: int(raw.cueSpin, 400) || 400,
      cueForce: int(raw.cueForce, 500) || 500,
      cueTime: int(raw.cueTime, 0),
      ball8ID: int(raw.ball8ID, 10001),
      ball8Cup: int(raw.ball8Cup, 0),
      ballTSCup: int(raw.ballTSCup, 0),
      ballSnkCup: int(raw.ballSnkCup, 0),
      vipLevel: int(raw.vipLevel, 0),
      country: str(raw.country, 32, ''),
      province: str(raw.province, 32, ''),
      city: str(raw.city, 32, ''),
      superTime: int(raw.superTime, 0),
      totalNum: int(raw.totalNum, 0),
      totalWin: int(raw.totalWin, 0),
      skin: {
        ballSKin: int(skinRaw.ballSKin, 0),
        lineSkin: int(skinRaw.lineSkin, 0),
        tableFrame: int(skinRaw.tableFrame, 0),
        tableCloth: int(skinRaw.tableCloth, 0),
        tableClothPattern: int(skinRaw.tableClothPattern, 0),
        tableWithinLight: int(skinRaw.tableWithinLight, 0),
        tableOutLight: int(skinRaw.tableOutLight, 0),
      },
    };
  }

  function handleMessage(conn, rawData) {
    const frame = decodeC2S(rawData);
    if (!frame) return;
    totalPackets += 1;
    packetsThisWindow += 1;
    const { code, body } = frame;

    try {
      switch (code) {
        case OP.C2S_CURRENT_VER:
          return;

        case OP.C2S_PING: {
          const r = new PacketReader(body);
          const clientTimer = r.remaining >= 4 ? r.readInt() : 0;
          if (r.remaining >= 4) {
            const reportedRtt = r.readInt();
            if (reportedRtt >= 0 && reportedRtt < 10000) conn.rttMs = reportedRtt;
          }
          const w = new PacketWriter(8);
          w.writeInt(clientTimer);
          sendPacket(conn, OP.S2C_PING, w.toBuffer());
          return;
        }

        case OP.C2S_LOGIN: {
          const r = new PacketReader(body);
          const uidStr = r.remaining >= 2 ? r.readUTF() : '';
          const parsed = Number(uidStr);
          if (Number.isFinite(parsed) && parsed > 0) {
            conn.userId = Math.trunc(parsed);
          } else if (!conn.userId) {
            conn.userId = ++nextGuestId;
          }
          conn.loggedIn = true;
          getDeduplicatedOnlinePlayers();
          const w = new PacketWriter(16);
          w.writeLong(Date.now());
          w.writeBoolean(true);
          sendPacket(conn, OP.S2C_LOGIN, w.toBuffer());
          return;
        }

        case OP.C2S_SNK_FRIEND_REQ:
          handleCustomReq(conn, body);
          return;

        case OP.C2S_SNK_ENTER_USER: {
          const room = conn.room;
          if (!room) return;
          conn.viewReady = true;
          room.lastActivity = Date.now();
          broadcastUserList(room);
          const opp = getOpponent(room, conn.chairId);
          if (opp && opp.ready) {
            sendPutHandState(conn, opp.chairId, true);
          }
          if (Array.isArray(room.chatMessages) && room.chatMessages.length > 0) {
            sendJsonResp(conn, { ok: true, action: 'chat_history', roomId: room.id, messages: room.chatMessages });
          }
          emitSpectator(room, 'snapshot', buildRoomSnapshot(room));
          return;
        }

        case OP.C2S_SNK_PUT_HAND: {
          const room = conn.room;
          if (!room || room.started) return;
          const r = new PacketReader(body);
          const ready = r.remaining >= 1 ? r.readBoolean() : true;
          conn.ready = ready;
          room.lastActivity = Date.now();
          broadcastPutHandState(room, conn.chairId, ready);
          const p1 = room.chairs[1];
          const p2 = room.chairs[2];
          if (p1 && p2 && p1.viewReady && p2.viewReady && p1.ready && p2.ready) {
            startMatch(room);
          } else {
            emitSpectator(room, 'snapshot', buildRoomSnapshot(room));
          }
          return;
        }

        case OP.C2S_SNK_USER_ACTION: {
          const room = conn.room;
          if (!room || !room.started || room.inMotion || conn.chairId !== room.curChairId) return;
          const opp = getOpponent(room, conn.chairId);
          if (opp) {
            sendPacket(opp, OP.S2C_SNK_USER_ACTION, body);
          }
          try {
            const parsedAim = parseAimEventQueue(body);
            if (parsedAim) {
              if (!room.aim || room.aim.chairId !== conn.chairId) {
                room.aim = { chairId: conn.chairId, angle: null, power: 0, englishX: 0, englishY: 0, updatedAt: Date.now() };
              }
              if (parsedAim.angle !== null) room.aim.angle = parsedAim.angle;
              if (parsedAim.power !== null) room.aim.power = parsedAim.power;
              if (parsedAim.englishX !== null) room.aim.englishX = parsedAim.englishX;
              if (parsedAim.englishY !== null) room.aim.englishY = parsedAim.englishY;
              room.aim.updatedAt = Date.now();
              if (parsedAim.draggedBall) {
                applyBallUpdatesToRoom(room, [{
                  state: BALL_STATE_ON_TABLE,
                  ballIndex: parsedAim.draggedBall.ballIndex,
                  ballNumber: parsedAim.draggedBall.ballNumber,
                  x: parsedAim.draggedBall.x,
                  y: parsedAim.draggedBall.y,
                  runnerIndex: 0,
                }]);
              }
              emitSpectator(room, 'aim', {
                aim: room.aim,
                draggedBall: parsedAim.draggedBall,
              });
            }
          } catch (_) {}
          return;
        }

        case OP.C2S_SNK_BAIBALL: {
          const room = conn.room;
          if (!room || !room.started || conn.chairId !== room.curChairId) return;
          const opp = getOpponent(room, conn.chairId);
          if (opp) {
            sendPacket(opp, OP.S2C_SNK_BAIBALL, body);
          }
          try {
            const r = new PacketReader(body);
            const balls = readBallUpdates(r);
            applyBallUpdatesToRoom(room, balls);
            emitSpectator(room, 'snapshot', buildRoomSnapshot(room));
          } catch (_) {}
          return;
        }

        case OP.C2S_SNK_BEAT: {
          const room = conn.room;
          if (!room || !room.started || room.inMotion || room.awaitingRangGan || conn.chairId !== room.curChairId) return;
          if (body.length < 1 + 40) return;
          if (room.turnTimer) {
            clearTimeout(room.turnTimer);
            room.turnTimer = null;
          }
          room.inMotion = true;
          room.shotSeq += 1;
          room.motionReports.clear();
          room.rangGanBallsRaw = null;
          room.lastActivity = Date.now();
          if (room.stats[conn.chairId]) {
            room.stats[conn.chairId].shots += 1;
          }
          try {
            const shot = parseShotPacket(body);
            if (shot.balls && shot.balls.length > 0) {
              applyBallUpdatesToRoom(room, shot.balls);
            }
            room.lastShot = {
              seq: room.shotSeq,
              chairId: conn.chairId,
              nickname: (conn.profile && conn.profile.nickname) || ('玩家' + conn.chairId),
              angle: shot.angle,
              power: shot.power,
              maxPower: shot.maxPower,
              englishX: shot.englishX,
              englishY: shot.englishY,
              ts: Date.now(),
            };
            room.aim = {
              chairId: conn.chairId,
              angle: shot.angle,
              power: shot.power,
              englishX: shot.englishX,
              englishY: shot.englishY,
              updatedAt: Date.now(),
            };
          } catch (_) {}
          const relayBody = body.subarray(1);
          const opp = getOpponent(room, conn.chairId);
          if (opp) {
            sendPacket(opp, OP.S2C_SNK_BEAT, relayBody);
          }
          emitSpectator(room, 'shot', buildRoomSnapshot(room));
          room.motionMaxTimer = setTimeout(() => {
            room.motionMaxTimer = null;
            resolveMotionComplete(room);
          }, motionMaxWaitMs);
          return;
        }

        case OP.C2S_SNK_1V1_RANGGAN_BALLS:
        case OP.C2S_SNK_RANGGANDATA: {
          const room = conn.room;
          if (!room || !room.started) return;
          if (body.length >= 4) {
            room.rangGanBallsRaw = Buffer.from(body);
          }
          return;
        }

        case OP.C2S_SNK_BALL_ACTION_END: {
          const room = conn.room;
          if (!room || !room.started || !room.inMotion) return;
          const report = parseSnkMotionComplete(body);
          room.motionReports.set(conn.chairId, report);
          room.lastActivity = Date.now();

          if (room.motionReports.size >= 2) {
            resolveMotionComplete(room);
          } else if (!room.motionReconcileTimer) {
            room.motionReconcileTimer = setTimeout(() => {
              room.motionReconcileTimer = null;
              resolveMotionComplete(room);
            }, motionReconcileWaitMs);
          }
          return;
        }

        case OP.C2S_SNK_RANGGAN: {
          const room = conn.room;
          if (!room || !room.started || !room.awaitingRangGan || conn.chairId !== room.curChairId) return;
          const r = new PacketReader(body);
          const accept = r.remaining >= 1 ? r.readBoolean() : false;
          room.awaitingRangGan = false;
          room.lastActivity = Date.now();

          if (accept && room.rangGanBallsRaw) {
            const ballsBuf = room.rangGanBallsRaw;
            room.rangGanBallsRaw = null;
            try {
              const br = new PacketReader(ballsBuf);
              applyBallUpdatesToRoom(room, readBallUpdates(br));
            } catch (_) {}
            for (const p of getRoomPlayers(room)) {
              sendPacket(p, OP.S2C_SNK_RANGGAN, ballsBuf);
            }
            room.curChairId = room.rangGanPrevChair || (conn.chairId === 1 ? 2 : 1);
            broadcastChangeTurn(room, room.curChairId, room.turnTimeSec, 0);
            scheduleTurnTimer(room, room.turnTimeSec);
          } else {
            room.rangGanBallsRaw = null;
            broadcastChangeTurn(room, room.curChairId, room.turnTimeSec, 0);
            scheduleTurnTimer(room, room.turnTimeSec);
          }
          return;
        }

        case OP.C2S_SNK_CUEBALL_IN:
        case OP.C2S_SNK_REBACK_OVER:
        case OP.C2S_SNK_SITDOWN:
          return;

        case OP.C2S_SNK_1V1_SURRENDER:
        case OP.C2S_SNK_SURRENDER: {
          const room = conn.room;
          if (!room || !room.started || room.ended) return;
          const winner = conn.chairId === 1 ? 2 : 1;
          pushEvent('match', `房 #${room.id} ${conn.profile.nickname} 认输`);
          finishMatch(room, winner, '');
          return;
        }

        case OP.C2S_SNK_OUTROOM: {
          removePlayerFromRoom(conn, true);
          return;
        }

        default:
          return;
      }
    } catch (err) {
      log('handleMessage error code=' + code, err.message);
      pushEvent('warn', `协议解析异常 opcode=${code}: ${err.message}`);
    }
  }

  const httpServer = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;
    const format = urlObj.searchParams.get('format');
    const accept = String(req.headers.accept || '');
    const wantsHtml = format !== 'json' && accept.includes('text/html');

    if (pathname === '/api/stats' || pathname === '/api/health') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
      });
      res.end(JSON.stringify(buildStatsPayload()));
      return;
    }

    const roomStreamMatch = pathname.match(/^\/api\/room\/(\d+)\/stream$/);
    if (roomStreamMatch) {
      const rid = Number(roomStreamMatch[1]);
      const room = rooms.get(rid);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'X-Accel-Buffering': 'no',
      });
      if (!room) {
        const snap = endedSnapshots.get(rid);
        if (snap) {
          res.write(`event: ended\ndata: ${JSON.stringify(snap)}\n\n`);
        } else {
          res.write(`event: missing\ndata: ${JSON.stringify({ roomId: rid, error: '房间不存在或已解散' })}\n\n`);
        }
        res.end();
        return;
      }
      room.spectators.add(res);
      res.write(`event: snapshot\ndata: ${JSON.stringify(buildRoomSnapshot(room))}\n\n`);
      const ka = setInterval(() => {
        try { res.write(': ping\n\n'); } catch (_) {}
      }, 15000);
      if (typeof ka.unref === 'function') ka.unref();
      req.on('close', () => {
        clearInterval(ka);
        room.spectators.delete(res);
      });
      return;
    }

    const roomSnapMatch = pathname.match(/^\/api\/room\/(\d+)$/);
    if (roomSnapMatch) {
      const rid = Number(roomSnapMatch[1]);
      const room = rooms.get(rid);
      const snap = room ? buildRoomSnapshot(room) : endedSnapshots.get(rid);
      if (!snap) {
        res.writeHead(404, {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify({ ok: false, error: '房间不存在或已解散' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ ok: true, room: snap }));
      return;
    }

    const soundMatch = pathname.match(/^\/sounds\/([a-z0-9_]+\.mp3)$/);
    if (soundMatch) {
      const buf = readSoundFile(soundMatch[1]);
      if (!buf) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buf.length,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      res.end(buf);
      return;
    }

    if (pathname === '/' || pathname === '/health' || pathname === '/monitor' || pathname === '/live') {
      if (wantsHtml || pathname === '/monitor' || pathname === '/live' || (pathname === '/' && format !== 'json')) {
        const html = loadDashboardFresh();
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'private, no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          'CDN-Cache-Control': 'no-store',
          'Surrogate-Control': 'no-store',
          'Pragma': 'no-cache',
          'Expires': '0',
        });
        res.end(html);
        return;
      }
      const stats = buildStatsPayload();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({
        ok: stats.ok,
        service: stats.service,
        uptimeSec: stats.uptimeSec,
        connections: stats.connections,
        onlineUsers: stats.onlineUsers,
        rooms: stats.rooms,
        waitingRooms: stats.waitingRooms,
        playingRooms: stats.playingRooms,
        totalMatchesCompleted: stats.totalMatchesCompleted,
      }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  const wss = new WebSocketServer({ server: httpServer, maxPayload: 1024 * 256 });

  wss.on('connection', (ws, req) => {
    const reqPath = (req && req.url) ? req.url.split('?')[0] : '/';
    if (reqPath === '/monitor-ws' || reqPath.endsWith('/monitor-ws')) {
      ws.__isWsMonitor = true;
      ws.subscribedRoom = null;
      const sendMonitorJson = (event, data) => {
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ event, data })); } catch (_) {}
        }
      };
      const unsubscribe = () => {
        if (ws.subscribedRoom && ws.subscribedRoom.spectators) {
          ws.subscribedRoom.spectators.delete(ws);
        }
        ws.subscribedRoom = null;
      };
      // Immediately push fresh stats & keep pushing every 2s over WS (never cached by CDN)
      sendMonitorJson('stats', buildStatsPayload());
      const statsTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          sendMonitorJson('stats', buildStatsPayload());
        }
      }, 2000);
      if (typeof statsTimer.unref === 'function') statsTimer.unref();

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString('utf8'));
          if (msg.action === 'stats') {
            sendMonitorJson('stats', buildStatsPayload());
          } else if (msg.action === 'watch') {
            unsubscribe();
            const rid = Number(msg.roomId);
            const room = rooms.get(rid);
            if (room) {
              ws.subscribedRoom = room;
              room.spectators.add(ws);
              sendMonitorJson('snapshot', buildRoomSnapshot(room));
            } else {
              const snap = endedSnapshots.get(rid);
              if (snap) sendMonitorJson('ended', snap);
              else sendMonitorJson('missing', { roomId: rid, error: '房间不存在或已解散' });
            }
          } else if (msg.action === 'unwatch') {
            unsubscribe();
          }
        } catch (_) {}
      });

      ws.on('close', () => {
        clearInterval(statsTimer);
        unsubscribe();
      });
      ws.on('error', () => {
        clearInterval(statsTimer);
        unsubscribe();
      });
      return;
    }

    const conn = {
      ws,
      role: 'battle',
      userId: 0,
      loggedIn: false,
      isOpenNew: 0,
      profile: sanitizeProfile({}),
      room: null,
      chairId: 0,
      ready: false,
      viewReady: false,
      connectedAt: Date.now(),
      rttMs: null,
      _helloLogged: false,
    };
    connections.add(conn);

    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      handleMessage(conn, data);
    });

    ws.on('close', () => {
      connections.delete(conn);
      removePlayerFromRoom(conn, false);
    });

    ws.on('error', () => {
      connections.delete(conn);
      removePlayerFromRoom(conn, false);
    });
  });

  // Rolling 2-second metric sampler for dashboard sparklines
  const sampler = setInterval(() => {
    packetsPerSec = Math.round((packetsThisWindow / 2) * 10) / 10;
    packetsThisWindow = 0;
    const onlineUsers = getDeduplicatedOnlinePlayers().length;
    samples.push({
      ts: Date.now(),
      onlineUsers,
      rooms: rooms.size,
      pps: packetsPerSec,
    });
    if (samples.length > 60) samples.shift();
  }, 2000);
  if (typeof sampler.unref === 'function') sampler.unref();

  // Periodically reap stale waiting rooms (> 30 min idle)
  const reaper = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      const players = getRoomPlayers(room);
      if (players.length === 0 || (!room.started && now - room.lastActivity > 30 * 60 * 1000)) {
        destroyRoom(room);
      }
    }
  }, 60 * 1000);
  if (typeof reaper.unref === 'function') reaper.unref();

  pushEvent('info', `斯诺克好友专服已启动，监听端口 ${port}`);

  return {
    httpServer,
    wss,
    rooms,
    connections,
    start() {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          const addr = httpServer.address();
          log(`listening on ws://${host}:${addr.port}`);
          resolve(addr);
        });
      });
    },
    stop() {
      clearInterval(sampler);
      clearInterval(reaper);
      for (const room of [...rooms.values()]) {
        clearRoomTimers(room);
        closeSpectators(room);
      }
      for (const conn of [...connections]) {
        try { conn.ws.terminate(); } catch (_) {}
      }
      return new Promise((resolve) => {
        wss.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}

if (require.main === module) {
  const srv = createSnookerFriendServer();
  srv.start().catch((err) => {
    console.error('[snk-friend] failed to start:', err);
    process.exit(1);
  });
}

module.exports = { createSnookerFriendServer };
