'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { WebSocket } = require('ws');
const { createSnookerFriendServer } = require('../server/snooker-friend/server.cjs');
const {
  OP,
  FOUL_TURN_TIMER_TIMED_OUT,
  BALL_STATE_ON_TABLE,
  PacketWriter,
  PacketReader,
} = require('../server/snooker-friend/protocol.cjs');

function encodeC2S(code, bodyBuf) {
  const body = bodyBuf ? (Buffer.isBuffer(bodyBuf) ? bodyBuf : bodyBuf.toBuffer()) : Buffer.alloc(0);
  const frame = Buffer.allocUnsafe(4 + body.length);
  frame.writeUInt16LE(body.length, 0);
  frame.writeUInt16LE(code, 2);
  if (body.length > 0) body.copy(frame, 4);
  return frame;
}

function decodeS2C(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const len = b.readInt32LE(0);
  const code = b.readInt16LE(4);
  const body = b.subarray(6);
  return { len, code, body, reader: new PacketReader(body) };
}

class TestClient {
  constructor(url) {
    this.url = url;
    this.queue = [];
    this.waiters = [];
    this.ws = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.on('open', () => resolve());
      ws.on('error', reject);
      ws.on('message', (data) => {
        const pkt = decodeS2C(data);
        for (let i = 0; i < this.waiters.length; i++) {
          const w = this.waiters[i];
          if (w.code == null || w.code === pkt.code) {
            this.waiters.splice(i, 1);
            clearTimeout(w.timer);
            w.resolve(pkt);
            return;
          }
        }
        this.queue.push(pkt);
      });
    });
  }

  send(code, writerOrBuf) {
    this.ws.send(encodeC2S(code, writerOrBuf));
  }

  next(code = null, timeoutMs = 4000) {
    for (let i = 0; i < this.queue.length; i++) {
      if (code == null || this.queue[i].code === code) {
        return Promise.resolve(this.queue.splice(i, 1)[0]);
      }
    }
    return new Promise((resolve, reject) => {
      const entry = {
        code,
        resolve,
        timer: setTimeout(() => {
          const idx = this.waiters.indexOf(entry);
          if (idx !== -1) this.waiters.splice(idx, 1);
          reject(new Error(`Timeout waiting for S2C opcode ${code}`));
        }, timeoutMs),
      };
      this.waiters.push(entry);
    });
  }

  async login(userId) {
    const w = new PacketWriter(16);
    w.writeUTF(String(userId));
    this.send(OP.C2S_LOGIN, w);
    const resp = await this.next(OP.S2C_LOGIN);
    const serverTime = resp.reader.readLong();
    const ok = resp.reader.readBoolean();
    assert.equal(ok, true);
    assert.ok(serverTime > 1700000000000);
  }

  sendReq(obj) {
    const w = new PacketWriter(128);
    w.writeUTF(JSON.stringify(obj));
    this.send(OP.C2S_SNK_FRIEND_REQ, w);
  }

  close() {
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
    }
  }
}

function buildMotionComplete({ balls, outcomeType, nextChairId, foulId = 0, rangGanChairId = 0, curGetScore = 0, pocketedCount = 0, pocketedOkCount = 0, score1 = 0, score2 = 0, tableState = 2 }) {
  const w = new PacketWriter(128);
  w.writeInt(balls.length);
  for (const b of balls) {
    w.writeInt(b.state);
    w.writeInt(b.ballIndex);
    w.writeInt(b.ballNumber);
    if (b.state === BALL_STATE_ON_TABLE) {
      w.writeDouble(b.x);
      w.writeDouble(b.y);
    }
  }
  w.writeInt(outcomeType);
  w.writeInt(-1);
  w.writeInt(nextChairId);
  w.writeInt(nextChairId);
  w.writeInt(foulId);
  w.writeInt(1);
  w.writeInt(1);
  w.writeInt(rangGanChairId);
  w.writeInt(curGetScore);
  w.writeInt(pocketedCount);
  w.writeInt(pocketedOkCount);
  for (let i = 0; i < pocketedCount; i++) w.writeInt(1);
  w.writeInt(score1);
  w.writeInt(score2);
  w.writeInt(tableState);
  return w;
}

function readGameUser(r) {
  const headFrame = r.readUTF();
  const coins = r.readLong();
  const gems = r.readLong();
  const nickname = r.readUTF();
  const head = r.readUTF();
  const isputhand = r.readBoolean();
  const id = r.readLong();
  const tableidx = r.readInt();
  const sex = r.readInt();
  const ip = r.readUTF();
  const usingCubeId = r.readInt();
  const isBot = r.readBoolean();
  const curCueLevel = r.readInt();
  const cueStar = r.readInt();
  const curCueColor = r.readInt();
  const cueTipLine = r.readInt();
  const cueSpin = r.readInt();
  const cueForce = r.readInt();
  const cueTime = r.readInt();
  const level = r.readInt();
  const ball8ID = r.readInt();
  const ball8Cup = r.readInt();
  const ballTSCup = r.readInt();
  const ballSnkCup = r.readInt();
  const _country = r.readUTF();
  const botLevel = r.readInt();
  const vipLevel = r.readInt();
  const titleBranch = r.readInt();
  const country = r.readUTF();
  const province = r.readUTF();
  const city = r.readUTF();
  const superTime = r.readLong();
  const totalNum = r.readLong();
  const totalWin = r.readLong();
  // skin (7 ints)
  for (let i = 0; i < 7; i++) r.readInt();
  // SNK_CLUB ready boolean
  const ready = r.readBoolean();
  return { headFrame, coins, gems, nickname, head, isputhand, id, tableidx, sex, ip, usingCubeId, isBot, curCueLevel, cueStar, curCueColor, cueTipLine, cueSpin, cueForce, cueTime, level, ball8ID, ball8Cup, ballTSCup, ballSnkCup, _country, botLevel, vipLevel, titleBranch, country, province, city, superTime, totalNum, totalWin, ready };
}

test('full 2-player Snooker friend match lifecycle, relays, rangGan, and end-game encoding', async (t) => {
  const srv = createSnookerFriendServer({
    host: '127.0.0.1',
    port: 0,
    turnTimeSec: 30,
    motionReconcileWaitMs: 300,
    disconnectForfeitMs: 400,
    logger: { log() {} },
  });
  const addr = await srv.start();
  t.after(() => srv.stop());

  // Health endpoint: JSON for non-browser, HTML dashboard for browser, and /api/stats telemetry
  const health = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${addr.port}/health`, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve(JSON.parse(body)));
    }).on('error', reject);
  });
  assert.equal(health.ok, true);
  assert.equal(health.service, 'snooker-friend-server');

  const dashHtml = await new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port: addr.port, path: '/health', headers: { Accept: 'text/html' } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ ct: res.headers['content-type'], body }));
    }).on('error', reject);
  });
  assert.ok(dashHtml.ct.includes('text/html'));
  assert.ok(dashHtml.body.includes('斯诺克好友专服'));

  const statsInit = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${addr.port}/api/stats`, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve(JSON.parse(body)));
    }).on('error', reject);
  });
  assert.equal(statsInit.ok, true);
  assert.ok(Array.isArray(statsInit.activeRooms));
  assert.ok(Array.isArray(statsInit.recentEvents));

  const url = `ws://127.0.0.1:${addr.port}`;
  const c1 = new TestClient(url);
  const c2 = new TestClient(url);
  t.after(() => { c1.close(); c2.close(); });

  await c1.connect();
  await c2.connect();
  await c1.login(10001);
  await c2.login(10002);

  // Ping check
  const pingW = new PacketWriter(8);
  pingW.writeInt(54321);
  c1.send(OP.C2S_PING, pingW);
  const pong = await c1.next(OP.S2C_PING);
  assert.equal(pong.reader.readInt(), 54321);

  // Player 1 creates room (isOpenNew=9)
  c1.sendReq({
    action: 'create',
    isFuzhu: true,
    turnTime: 30,
    isOpenNew: 9,
    profile: { id: 10001, nickname: '丁俊晖测试', usingCubeId: 90613, level: 25 },
  });
  const createResp = JSON.parse((await c1.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(createResp.ok, true);
  const roomId = createResp.roomId;
  assert.ok(roomId >= 1000 && roomId <= 9999);

  // Check ENTER_ROOM and RULES on c1
  const er1 = await c1.next(OP.S2C_ENTER_ROOM);
  assert.equal(er1.reader.readBoolean(), true);
  assert.equal(er1.reader.readInt(), roomId);
  er1.reader.readInt(); // sceneId
  er1.reader.readInt(); // betType
  er1.reader.readInt(); // bet
  assert.equal(er1.reader.readUTF(), '好友斯诺克');
  assert.equal(er1.reader.readUTF(), 'snookerClubRoom');
  const rule1 = await c1.next(OP.S2C_SNK_RULES);
  assert.equal(rule1.reader.readByte(), 0); // isFuzhu=true -> rule 0

  // Player 1 notifies view ready and clicks Ready BEFORE Player 2 joins
  c1.send(OP.C2S_SNK_ENTER_USER);
  const uList1 = await c1.next(OP.S2C_SNK_USER);
  assert.equal(uList1.reader.readInt(), 1);
  const u1Parsed = readGameUser(uList1.reader);
  assert.equal(u1Parsed.nickname, '丁俊晖测试');
  assert.equal(u1Parsed.usingCubeId, 90613);
  assert.equal(uList1.reader.remaining, 0);

  const readyW = new PacketWriter(4);
  readyW.writeBoolean(true);
  c1.send(OP.C2S_SNK_PUT_HAND, readyW);
  const ph1 = await c1.next(OP.S2C_SNK_PUT_HAND);
  assert.equal(ph1.reader.readBoolean(), true);

  // Player 2 lists rooms and sees roomId
  c2.sendReq({ action: 'list' });
  const listResp = JSON.parse((await c2.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(listResp.ok, true);
  assert.equal(listResp.rooms.length, 1);
  assert.equal(listResp.rooms[0].roomId, roomId);

  // Player 2 joins room (isOpenNew=0 to test dual-format EndGame encoding!)
  c2.sendReq({
    action: 'join',
    roomId,
    isOpenNew: 0,
    profile: { id: 10002, nickname: '奥沙利文测试', usingCubeId: 90001, level: 30 },
  });
  const joinResp = JSON.parse((await c2.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(joinResp.ok, true);
  assert.equal(joinResp.chairId, 2);
  await c2.next(OP.S2C_ENTER_ROOM);
  await c2.next(OP.S2C_SNK_RULES);

  // Player 2 sends ENTER_USER -> both get 2-player list, c2 also gets c1's pre-ready PUT_HAND
  c2.send(OP.C2S_SNK_ENTER_USER);
  const bothList1 = await c1.next(OP.S2C_SNK_USER);
  const bothList2 = await c2.next(OP.S2C_SNK_USER);
  assert.equal(bothList1.reader.readInt(), 2);
  const a1 = readGameUser(bothList1.reader);
  const a2 = readGameUser(bothList1.reader);
  assert.equal(a1.ready, true);
  assert.equal(a2.ready, false);
  assert.equal(bothList1.reader.remaining, 0);
  assert.equal(bothList2.reader.readInt(), 2);

  const preReady = await c2.next(OP.S2C_SNK_PUT_HAND);
  assert.equal(preReady.reader.readBoolean(), true);
  preReady.reader.readInt(); preReady.reader.readInt();
  assert.equal(preReady.reader.readInt(), 1);
  assert.equal(preReady.reader.readBoolean(), true);

  // Player 2 clicks Ready -> match starts!
  const readyW2 = new PacketWriter(4);
  readyW2.writeBoolean(true);
  c2.send(OP.C2S_SNK_PUT_HAND, readyW2);

  const bg1 = await c1.next(OP.S2C_SNK_BEGIN_GAME);
  const bg2 = await c2.next(OP.S2C_SNK_BEGIN_GAME);
  assert.equal(bg1.reader.readInt(), 1);
  assert.equal(bg2.reader.readInt(), 1);

  const ct1 = await c1.next(OP.S2C_SNK_CHANGE_TURN);
  const ct2 = await c2.next(OP.S2C_SNK_CHANGE_TURN);
  assert.equal(ct1.reader.readInt(), 1);
  assert.equal(ct1.reader.readInt(), 30);
  assert.equal(ct1.reader.readInt(), 0);
  assert.equal(ct2.reader.readInt(), 1);

  // Aim relay from chair 1 -> chair 2
  const aimRaw = Buffer.from([1, 0, 0, 0, 1, 0, 0, 0]);
  c1.send(OP.C2S_SNK_USER_ACTION, aimRaw);
  const aimRecv = await c2.next(OP.S2C_SNK_USER_ACTION);
  assert.deepEqual(aimRecv.body, aimRaw);

  // Shot relay from chair 1 -> chair 2 (strip leading isBot byte!)
  const shotW = new PacketWriter(64);
  shotW.writeBoolean(false); // isBot
  shotW.writeDouble(0.25);   // angle
  shotW.writeDouble(420.5);  // power
  shotW.writeDouble(900);    // maxPower
  shotW.writeDouble(0.1);    // englishX
  shotW.writeDouble(-0.2);   // englishY
  shotW.writeInt(0);         // 0 ballUpdates
  c1.send(OP.C2S_SNK_BEAT, shotW);
  const shotRecv = await c2.next(OP.S2C_SNK_BEAT);
  assert.equal(shotRecv.reader.readDouble(), 0.25);
  assert.equal(shotRecv.reader.readDouble(), 420.5);
  assert.equal(shotRecv.reader.readDouble(), 900);

  // Both report motion complete: chair 1 potted red (+1), keeps turn
  const balls = [{ state: BALL_STATE_ON_TABLE, ballIndex: 0, ballNumber: 0, x: 10.5, y: -4.25 }];
  const mc1 = buildMotionComplete({ balls, outcomeType: 1, nextChairId: 1, curGetScore: 1, pocketedCount: 1, pocketedOkCount: 1, score1: 1, score2: 0 });
  c1.send(OP.C2S_SNK_BALL_ACTION_END, mc1);
  c2.send(OP.C2S_SNK_BALL_ACTION_END, mc1);

  const pos1 = await c1.next(OP.S2C_SNK_CHANGE_BALL_POS);
  assert.equal(pos1.reader.readShort(), 1); // count
  assert.equal(pos1.reader.readShort(), 1); // state
  assert.equal(pos1.reader.readShort(), 0); // idx
  assert.equal(pos1.reader.readShort(), 0); // num
  assert.equal(pos1.reader.readDouble(), 10.5);
  assert.equal(pos1.reader.readDouble(), -4.25);
  assert.equal(pos1.reader.readShort(), 0); // runnerIdx
  assert.equal(pos1.reader.readInt(), 1); // score1
  assert.equal(pos1.reader.readInt(), 0); // score2
  await c2.next(OP.S2C_SNK_CHANGE_BALL_POS);

  const nextT1 = await c1.next(OP.S2C_SNK_CHANGE_TURN);
  assert.equal(nextT1.reader.readInt(), 1);
  await c2.next(OP.S2C_SNK_CHANGE_TURN);

  // Chair 1 takes final shot -> outcomeType=2 (Game Over, chair 1 wins 147:0)
  c1.send(OP.C2S_SNK_BEAT, shotW);
  await c2.next(OP.S2C_SNK_BEAT);
  const mcWin = buildMotionComplete({ balls, outcomeType: 2, nextChairId: 1, curGetScore: 7, pocketedCount: 1, pocketedOkCount: 1, score1: 147, score2: 0 });
  c1.send(OP.C2S_SNK_BALL_ACTION_END, mcWin);
  c2.send(OP.C2S_SNK_BALL_ACTION_END, mcWin);

  // Verify EndGame packet for c1 (isOpenNew=9 -> has sceneId + extra user fields)
  const end1 = await c1.next(OP.S2C_SNK_END_GAME);
  const r1 = end1.reader;
  assert.equal(r1.readInt(), 0); // sceneId (isOpenNew >= 8)
  assert.equal(r1.readInt(), 1); // winChairId
  assert.equal(r1.readInt(), 2); // 2 users
  for (let i = 0; i < 2; i++) {
    r1.readInt(); // badgeExp
    const cid = r1.readInt();
    r1.readUTF(); // nickname
    r1.readLong(); r1.readUTF(); r1.readUTF(); r1.readInt(); // isOpenNew >= 8 fields
    r1.readInt(); r1.readInt(); r1.readInt();
    r1.readBoolean(); r1.readInt(); r1.readInt(); r1.readDouble(); r1.readInt(); r1.readBoolean();
    const snkScore = r1.readInt();
    if (cid === 1) assert.equal(snkScore, 147);
    if (cid === 2) assert.equal(snkScore, 0);
  }
  r1.readInt(); r1.readInt(); r1.readInt(); r1.readInt(); r1.readInt(); r1.readUTF();
  assert.equal(r1.remaining, 0);

  // Verify EndGame packet for c2 (isOpenNew=0 -> legacy layout without sceneId / extra user fields)
  const end2 = await c2.next(OP.S2C_SNK_END_GAME);
  const r2 = end2.reader;
  assert.equal(r2.readInt(), 1); // winChairId directly
  assert.equal(r2.readInt(), 2); // 2 users
  for (let i = 0; i < 2; i++) {
    r2.readInt(); r2.readInt(); r2.readUTF();
    r2.readInt(); r2.readInt(); r2.readInt();
    r2.readBoolean(); r2.readInt(); r2.readInt(); r2.readDouble(); r2.readInt(); r2.readBoolean();
    const snkScore = r2.readInt();
    assert.ok(snkScore === 147 || snkScore === 0);
  }
  r2.readInt(); r2.readInt(); r2.readInt(); r2.readInt(); r2.readInt(); r2.readUTF();
  assert.equal(r2.remaining, 0);

  assert.equal(srv.rooms.size, 0);
});

test('turn timeout foul, surrender, quick-match, and duplicate-user guard', async (t) => {
  const srv = createSnookerFriendServer({
    host: '127.0.0.1',
    port: 0,
    turnTimeSec: 1,
    disconnectForfeitMs: 300,
    logger: { log() {} },
  });
  const addr = await srv.start();
  t.after(() => srv.stop());

  const url = `ws://127.0.0.1:${addr.port}`;
  const c1 = new TestClient(url);
  const c1Dup = new TestClient(url);
  const c2 = new TestClient(url);
  t.after(() => { c1.close(); c1Dup.close(); c2.close(); });

  await c1.connect(); await c1.login(20001);
  await c1Dup.connect(); await c1Dup.login(20001);
  await c2.connect(); await c2.login(20002);

  // Quick match creates room for c1
  c1.sendReq({ action: 'quick', turnTime: 15, profile: { id: 20001, nickname: 'A' } });
  const r1 = JSON.parse((await c1.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(r1.ok, true);
  const roomId = r1.roomId;
  await c1.next(OP.S2C_ENTER_ROOM);
  await c1.next(OP.S2C_SNK_RULES);
  c1.send(OP.C2S_SNK_ENTER_USER);
  await c1.next(OP.S2C_SNK_USER);

  // Same userId cannot join own room
  c1Dup.sendReq({ action: 'join', roomId, profile: { id: 20001, nickname: 'A' } });
  const dupResp = JSON.parse((await c1Dup.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(dupResp.ok, false);

  // Quick match puts c2 into c1's room
  c2.sendReq({ action: 'quick', profile: { id: 20002, nickname: 'B' } });
  const r2 = JSON.parse((await c2.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(r2.ok, true);
  assert.equal(r2.roomId, roomId);
  await c2.next(OP.S2C_ENTER_ROOM);
  await c2.next(OP.S2C_SNK_RULES);
  c2.send(OP.C2S_SNK_ENTER_USER);
  await c1.next(OP.S2C_SNK_USER);
  await c2.next(OP.S2C_SNK_USER);

  // Both ready
  const rw = new PacketWriter(4); rw.writeBoolean(true);
  c1.send(OP.C2S_SNK_PUT_HAND, rw);
  c2.send(OP.C2S_SNK_PUT_HAND, rw);
  await c1.next(OP.S2C_SNK_BEGIN_GAME);
  await c2.next(OP.S2C_SNK_BEGIN_GAME);
  await c1.next(OP.S2C_SNK_CHANGE_TURN);
  await c2.next(OP.S2C_SNK_CHANGE_TURN);

  // Room text chat broadcast from chair 1 -> both chair 1 & chair 2 receive it
  c1.sendReq({ action: 'chat', text: '  好球！准备清台 \n' });
  const chat1 = JSON.parse((await c1.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  const chat2 = JSON.parse((await c2.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(chat1.ok, true);
  assert.equal(chat1.action, 'chat');
  assert.equal(chat1.message.text, '好球！准备清台');
  assert.equal(chat1.message.chairId, 1);
  assert.equal(chat2.message.text, '好球！准备清台');

  // Empty chat rejected cleanly
  c2.sendReq({ action: 'chat', text: '   ' });
  const emptyResp = JSON.parse((await c2.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  assert.equal(emptyResp.ok, false);

  // Surrender from chair 1 via legacy opcode 4635 -> chair 2 wins
  const surW = new PacketWriter(4); surW.writeInt(1);
  c1.send(OP.C2S_SNK_1V1_SURRENDER, surW);
  const end2 = await c2.next(OP.S2C_SNK_END_GAME);
  assert.equal(end2.reader.readInt(), 2); // winChairId = 2
});

test('spectator snapshot /api/room/:id and real-time SSE /api/room/:id/stream track balls, aim, shot, and chat', async (t) => {
  const srv = createSnookerFriendServer({
    host: '127.0.0.1',
    port: 0,
    turnTimeSec: 30,
    logger: { log() {} },
  });
  const addr = await srv.start();
  t.after(() => srv.stop());

  const url = `ws://127.0.0.1:${addr.port}`;
  const c1 = new TestClient(url);
  const c2 = new TestClient(url);
  t.after(() => { c1.close(); c2.close(); });
  await c1.connect(); await c1.login(30001);
  await c2.connect(); await c2.login(30002);

  c1.sendReq({ action: 'create', profile: { id: 30001, nickname: '观战测试A' } });
  const cr = JSON.parse((await c1.next(OP.S2C_SNK_FRIEND_RESP)).reader.readUTF());
  const roomId = cr.roomId;
  await c1.next(OP.S2C_ENTER_ROOM); await c1.next(OP.S2C_SNK_RULES);
  c1.send(OP.C2S_SNK_ENTER_USER); await c1.next(OP.S2C_SNK_USER);

  c2.sendReq({ action: 'join', roomId, profile: { id: 30002, nickname: '观战测试B' } });
  await c2.next(OP.S2C_SNK_FRIEND_RESP);
  await c2.next(OP.S2C_ENTER_ROOM); await c2.next(OP.S2C_SNK_RULES);
  c2.send(OP.C2S_SNK_ENTER_USER);
  await c1.next(OP.S2C_SNK_USER); await c2.next(OP.S2C_SNK_USER);

  const rw = new PacketWriter(4); rw.writeBoolean(true);
  c1.send(OP.C2S_SNK_PUT_HAND, rw);
  c2.send(OP.C2S_SNK_PUT_HAND, rw);
  await c1.next(OP.S2C_SNK_BEGIN_GAME); await c2.next(OP.S2C_SNK_BEGIN_GAME);
  await c1.next(OP.S2C_SNK_CHANGE_TURN); await c2.next(OP.S2C_SNK_CHANGE_TURN);

  // Connect SSE spectator stream
  const sseEvents = [];
  const sseReq = http.get(`http://127.0.0.1:${addr.port}/api/room/${roomId}/stream`);
  const sseRes = await new Promise((resolve, reject) => {
    sseReq.on('response', resolve);
    sseReq.on('error', reject);
  });
  t.after(() => sseReq.destroy());
  let buf = '';
  const waiters = [];
  sseRes.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const evMatch = block.match(/^event:\s*(\S+)/m);
      const dataMatch = block.match(/^data:\s*(.+)$/m);
      if (evMatch && dataMatch) {
        const parsed = { event: evMatch[1], data: JSON.parse(dataMatch[1]) };
        sseEvents.push(parsed);
        for (let i = 0; i < waiters.length; i++) {
          if (waiters[i].event === parsed.event) {
            const w = waiters.splice(i, 1)[0];
            clearTimeout(w.t);
            w.resolve(parsed.data);
            break;
          }
        }
      }
    }
  });
  function waitSse(eventName) {
    const found = sseEvents.find((e) => e.event === eventName);
    if (found) return Promise.resolve(found.data);
    return new Promise((resolve, reject) => {
      waiters.push({ event: eventName, resolve, t: setTimeout(() => reject(new Error('SSE timeout ' + eventName)), 4000) });
    });
  }

  // Initial snapshot arrives with 22 snooker balls
  const snap = await waitSse('snapshot');
  assert.equal(snap.roomId, roomId);
  assert.equal(snap.balls.length, 22);

  // Chair 1 rotates cue -> SSE receives 'aim' event
  const aimW = new PacketWriter(32);
  aimW.writeInt(2); // 2 events
  aimW.writeInt(1); aimW.writeInt(100); aimW.writeDouble(0.75); // CUE_ROTATED
  aimW.writeInt(2); aimW.writeInt(110); aimW.writeDouble(650); aimW.writeInt(1); // POWER_CHANGED
  c1.send(OP.C2S_SNK_USER_ACTION, aimW);
  const aimEv = await waitSse('aim');
  assert.equal(aimEv.aim.angle, 0.75);
  assert.equal(aimEv.aim.power, 650);

  // Chair 1 sends chat -> SSE receives 'chat' event immediately
  c1.sendReq({ action: 'chat', text: '观众们看好这一杆！' });
  const chatEv = await waitSse('chat');
  assert.equal(chatEv.text, '观众们看好这一杆！');
  assert.equal(chatEv.nickname, '观战测试A');

  // Verify JSON snapshot endpoint reflects aim + chat
  const snapHttp = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${addr.port}/api/room/${roomId}`, (res) => {
      let s = ''; res.on('data', (c) => { s += c; });
      res.on('end', () => resolve(JSON.parse(s)));
    }).on('error', reject);
  });
  assert.equal(snapHttp.ok, true);
  assert.equal(snapHttp.room.chatMessages.length, 1);
  assert.equal(snapHttp.room.aim.angle, 0.75);
});
