'use strict';

/**
 * Binary protocol helpers for TableBallaAssist Snooker Friend Match server.
 * Wire format verified against live-main.js (BaseDef.ENDIAN = LITTLE_ENDIAN):
 *   - C2S frame: [uint16 LE bodyLen][uint16 LE code][body]
 *   - S2C frame: [int32 LE bodyLen][int16 LE code][body]
 *   - UTF string: [uint16 LE byteLen][utf8 bytes]
 *   - Long (net.Int64): [int64 LE (8 bytes)]
 */

const OP = {
  // Common C2S
  C2S_CURRENT_VER: 1,
  C2S_PING: 24,
  C2S_LOGIN: 12546, // 12544 + 2

  // Common S2C
  S2C_SYSTEM_ALERT: 15,
  S2C_SYSTEM_ERROR: 16,
  S2C_SYSTEM_NOTICE: 17,
  S2C_SYSTEM_MESSAGE: 21,
  S2C_PING: 40,
  S2C_LOGIN: 12545, // 12544 + 1
  S2C_LOGIN_CLOSE: 12546, // 12544 + 2
  S2C_ENTER_ROOM: 12807, // 12800 + 7

  // Custom Snooker Friend Match handshake/control (only used on custom server)
  C2S_SNK_FRIEND_REQ: 13200,
  S2C_SNK_FRIEND_RESP: 13201,

  // Snooker Club 1v1 C2S (base 13056)
  C2S_SNK_ENTER_USER: 13057,      // +1
  C2S_SNK_BAIBALL: 13058,         // +2
  C2S_SNK_PUT_HAND: 13059,        // +3
  C2S_SNK_OUTROOM: 13060,         // +4
  C2S_SNK_USER_ACTION: 13066,     // +10
  C2S_SNK_BEAT: 13067,            // +11
  C2S_SNK_BALL_ACTION_END: 13068, // +12
  C2S_SNK_RANGGAN: 13069,         // +13
  C2S_SNK_CUEBALL_IN: 13070,      // +14
  C2S_SNK_REBACK_OVER: 13072,     // +16
  C2S_SNK_RANGGANDATA: 13073,     // +17
  C2S_SNK_SITDOWN: 13076,         // +20
  C2S_SNK_SURRENDER: 13083,       // +27

  // Legacy Snooker 1v1 C2S opcodes that FightMessageHelper still emits even in SNK_CLUB mode
  C2S_SNK_1V1_RANGGAN_BALLS: 4625, // 4608 + 17
  C2S_SNK_1V1_SURRENDER: 4635,     // 4608 + 27

  // Snooker Club 1v1 S2C (base 13056)
  S2C_SNK_USER: 13057,               // +1
  S2C_SNK_BAIBALL: 13058,            // +2
  S2C_SNK_OUTROOM: 13059,            // +3
  S2C_SNK_ADD_USER: 13060,           // +4
  S2C_SNK_BEGIN_GAME: 13062,         // +6
  S2C_SNK_FOUL: 13063,               // +7
  S2C_SNK_RANGGAN: 13069,            // +13
  S2C_SNK_END_GAME: 13070,           // +14
  S2C_SNK_PUT_HAND: 13072,           // +16
  S2C_SNK_USER_ACTION: 13075,        // +19
  S2C_SNK_BEAT: 13076,               // +20
  S2C_SNK_BALL_ACTION_END: 13077,    // +21
  S2C_SNK_CHANGE_TURN: 13080,        // +24
  S2C_SNK_CHANGE_STATUS: 13081,      // +25
  S2C_SNK_CHANGE_BALL_POS: 13082,    // +26
  S2C_SNK_INIT_BALL_POS: 13083,      // +27
  S2C_SNK_TIMEOUT_FOUL: 13084,       // +28
  S2C_SNK_CHANGE_DISBAND: 13085,     // +29
  S2C_SNK_OFFLINE: 13086,            // +30
  S2C_SNK_ONLINE_DATA: 13087,        // +31
  S2C_SNK_ONLINE_REBACK: 13088,      // +32
  S2C_SNK_RULES: 13089,              // +33
  S2C_SNK_CLUB_OUT_ROOM: 13090,      // +34
};

const GAME_TYPE_SNK_CLUB = 'snookerClubRoom';
const FOUL_TURN_TIMER_TIMED_OUT = 10;
const BALL_STATE_ON_TABLE = 1;
const BALL_STATE_IN_RUNNER = 2;
const BALL_STATE_OFF_TABLE = 3;

const AIM_EVENT_CUE_ROTATED = 1;
const AIM_EVENT_POWER_CHANGED = 2;
const AIM_EVENT_ENGLISH_CHANGED = 3;
const AIM_EVENT_BALL_DRAGGED = 4;

function truncateCoord(v) {
  return Math.round(v * 1000) / 1000;
}

/**
 * Exact initial 22-ball Snooker rack matching BallPropertiesSnk.prototype.rackup.
 * Table logical bounds: length=257 (-128.5..+128.5), width=127 (-63.5..+63.5), ballRadius=3.5276.
 */
function createInitialSnookerBalls() {
  const physScale = Number((178.515625 * 2.07).toFixed(2)); // 369.53
  const ballRadius = 2.8575 * 1.5 * 0.823; // 3.5276
  const gap = 0.08;
  const balls = [];

  // 0: Cue ball (white)
  balls.push({
    state: BALL_STATE_ON_TABLE,
    ballIndex: 0,
    ballNumber: 0,
    x: truncateCoord(-27040 / physScale),
    y: truncateCoord((0.5 * 8650) / physScale),
    runnerIndex: 0,
  });

  // 1..15: 15 Red balls in 5-row triangle starting at redInitX
  const redInitX = Number((26875 / physScale).toFixed(1));
  let idx = 1;
  let rx = redInitX;
  for (let row = 1; row <= 5; row++) {
    let ry = -(row - 1) * (ballRadius + gap);
    for (let col = 0; col < row; col++) {
      balls.push({
        state: BALL_STATE_ON_TABLE,
        ballIndex: idx,
        ballNumber: 1,
        x: truncateCoord(rx),
        y: truncateCoord(ry),
        runnerIndex: 0,
      });
      idx += 1;
      ry += 2 * (ballRadius + gap);
    }
    rx += Math.sqrt(3) * ballRadius + gap;
  }

  // 16..21: Yellow(2), Green(3), Brown(4), Blue(5), Pink(6), Black(7)
  const colorSpots = [
    { index: 16, num: 2, x: -27040, y: 8650 },
    { index: 17, num: 3, x: -27040, y: -8650 },
    { index: 18, num: 4, x: -27040, y: 0 },
    { index: 19, num: 5, x: 0, y: 0 },
    { index: 20, num: 6, x: 24015, y: 0 },
    { index: 21, num: 7, x: 42535, y: 0 },
  ];
  for (const c of colorSpots) {
    balls.push({
      state: BALL_STATE_ON_TABLE,
      ballIndex: c.index,
      ballNumber: c.num,
      x: truncateCoord(c.x / physScale),
      y: truncateCoord(c.y / physScale),
      runnerIndex: 0,
    });
  }
  return balls;
}

/**
 * Parse AimEventQueue (C2S_SNK_USER_ACTION = 13066) for live spectator aiming & ball drag.
 */
function parseAimEventQueue(body) {
  const r = new PacketReader(body);
  if (r.remaining < 4) return null;
  const count = r.readInt();
  if (count < 0 || count > 256) return null;
  const result = { angle: null, power: null, englishX: null, englishY: null, draggedBall: null };
  for (let i = 0; i < count; i++) {
    if (r.remaining < 8) break;
    const type = r.readInt();
    r.readInt(); // timestamp
    if (type === AIM_EVENT_CUE_ROTATED) {
      result.angle = r.readDouble();
    } else if (type === AIM_EVENT_POWER_CHANGED) {
      result.power = r.readDouble();
      r.readInt(); // tableIndex
    } else if (type === AIM_EVENT_ENGLISH_CHANGED) {
      result.englishX = r.readDouble();
      result.englishY = r.readDouble();
    } else if (type === AIM_EVENT_BALL_DRAGGED) {
      const ballNumber = r.readInt();
      const x = r.readDouble();
      const y = r.readDouble();
      const ballIndex = r.readInt();
      result.draggedBall = { ballIndex, ballNumber, x, y };
    } else {
      break;
    }
  }
  return result;
}

/**
 * Parse C2S_SNK_BEAT (13067) body: bool isBot + CueSettings (5 doubles) + BallUpdate[].
 */
function parseShotPacket(body) {
  const r = new PacketReader(body);
  const isBot = r.readBoolean();
  const angle = r.readDouble();
  const power = r.readDouble();
  const maxPower = r.readDouble();
  const englishX = r.readDouble();
  const englishY = r.readDouble();
  let balls = [];
  if (r.remaining >= 4) {
    balls = readBallUpdates(r);
  }
  return { isBot, angle, power, maxPower, englishX, englishY, balls };
}

class PacketWriter {
  constructor(initialSize = 256) {
    this.buf = Buffer.allocUnsafe(initialSize);
    this.offset = 0;
  }

  ensure(extra) {
    if (this.offset + extra <= this.buf.length) return;
    let next = this.buf.length * 2;
    while (next < this.offset + extra) next *= 2;
    const grown = Buffer.allocUnsafe(next);
    this.buf.copy(grown, 0, 0, this.offset);
    this.buf = grown;
  }

  writeByte(v) {
    this.ensure(1);
    this.buf.writeInt8(Math.trunc(v || 0), this.offset);
    this.offset += 1;
    return this;
  }

  writeBoolean(v) {
    this.ensure(1);
    this.buf.writeUInt8(v ? 1 : 0, this.offset);
    this.offset += 1;
    return this;
  }

  writeShort(v) {
    this.ensure(2);
    this.buf.writeInt16LE(Math.trunc(v || 0), this.offset);
    this.offset += 2;
    return this;
  }

  writeUShort(v) {
    this.ensure(2);
    this.buf.writeUInt16LE((Math.trunc(v || 0) & 0xffff), this.offset);
    this.offset += 2;
    return this;
  }

  writeInt(v) {
    this.ensure(4);
    this.buf.writeInt32LE(Math.trunc(v || 0) | 0, this.offset);
    this.offset += 4;
    return this;
  }

  writeLong(v) {
    this.ensure(8);
    let bi;
    if (typeof v === 'bigint') {
      bi = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      bi = BigInt(Math.trunc(v));
    } else if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) {
      bi = BigInt(v.trim());
    } else {
      bi = 0n;
    }
    this.buf.writeBigInt64LE(bi, this.offset);
    this.offset += 8;
    return this;
  }

  writeDouble(v) {
    this.ensure(8);
    this.buf.writeDoubleLE(Number.isFinite(v) ? v : 0, this.offset);
    this.offset += 8;
    return this;
  }

  writeUTF(str) {
    const s = str == null ? '' : String(str);
    const bytes = Buffer.from(s, 'utf8');
    if (bytes.length > 65535) {
      throw new RangeError('UTF string exceeds uint16 length');
    }
    this.ensure(2 + bytes.length);
    this.buf.writeUInt16LE(bytes.length, this.offset);
    this.offset += 2;
    bytes.copy(this.buf, this.offset);
    this.offset += bytes.length;
    return this;
  }

  writeRaw(rawBuf) {
    if (!rawBuf || rawBuf.length === 0) return this;
    this.ensure(rawBuf.length);
    rawBuf.copy(this.buf, this.offset);
    this.offset += rawBuf.length;
    return this;
  }

  toBuffer() {
    return this.buf.subarray(0, this.offset);
  }
}

class PacketReader {
  constructor(buf, offset = 0) {
    this.buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    this.offset = offset;
  }

  get remaining() {
    return Math.max(0, this.buf.length - this.offset);
  }

  readByte() {
    if (this.remaining < 1) throw new RangeError('EOF reading byte');
    const v = this.buf.readInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readBoolean() {
    if (this.remaining < 1) throw new RangeError('EOF reading boolean');
    const v = this.buf.readUInt8(this.offset) !== 0;
    this.offset += 1;
    return v;
  }

  readShort() {
    if (this.remaining < 2) throw new RangeError('EOF reading short');
    const v = this.buf.readInt16LE(this.offset);
    this.offset += 2;
    return v;
  }

  readUShort() {
    if (this.remaining < 2) throw new RangeError('EOF reading ushort');
    const v = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    return v;
  }

  readInt() {
    if (this.remaining < 4) throw new RangeError('EOF reading int');
    const v = this.buf.readInt32LE(this.offset);
    this.offset += 4;
    return v;
  }

  readLong() {
    if (this.remaining < 8) throw new RangeError('EOF reading long');
    const v = Number(this.buf.readBigInt64LE(this.offset));
    this.offset += 8;
    return v;
  }

  readDouble() {
    if (this.remaining < 8) throw new RangeError('EOF reading double');
    const v = this.buf.readDoubleLE(this.offset);
    this.offset += 8;
    return v;
  }

  readUTF() {
    const len = this.readUShort();
    if (this.remaining < len) throw new RangeError('EOF reading UTF');
    const s = this.buf.toString('utf8', this.offset, this.offset + len);
    this.offset += len;
    return s;
  }

  readRemaining() {
    const slice = this.buf.subarray(this.offset);
    this.offset = this.buf.length;
    return slice;
  }
}

/**
 * Decode a C2S frame: [uint16 LE bodyLen][uint16 LE code][body]
 */
function decodeC2S(raw) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buf.length < 4) return null;
  const bodyLen = buf.readUInt16LE(0);
  const code = buf.readUInt16LE(2);
  const body = buf.subarray(4, Math.min(buf.length, 4 + bodyLen));
  return { code, bodyLen, body };
}

/**
 * Encode an S2C frame: [int32 LE bodyLen][int16 LE code][body]
 */
function encodeS2C(code, bodyBuf) {
  const body = bodyBuf ? (Buffer.isBuffer(bodyBuf) ? bodyBuf : bodyBuf.toBuffer()) : Buffer.alloc(0);
  const frame = Buffer.allocUnsafe(6 + body.length);
  frame.writeInt32LE(body.length, 0);
  frame.writeInt16LE(code, 4);
  if (body.length > 0) body.copy(frame, 6);
  return frame;
}

/**
 * Parse BallUpdate[] from PacketReader (matches BallUpdate.constructFromMessage).
 */
function readBallUpdates(reader) {
  const count = reader.readInt();
  if (count < 0 || count > 64) {
    throw new RangeError(`Invalid BallUpdate count: ${count}`);
  }
  const balls = [];
  for (let i = 0; i < count; i++) {
    const state = reader.readInt();
    const ballIndex = reader.readInt();
    const ballNumber = reader.readInt();
    if (state === BALL_STATE_ON_TABLE) {
      const x = reader.readDouble();
      const y = reader.readDouble();
      balls.push({ state, ballIndex, ballNumber, x, y, runnerIndex: 0 });
    } else if (state === BALL_STATE_IN_RUNNER) {
      const runnerIndex = reader.readInt();
      balls.push({ state, ballIndex, ballNumber, x: 0, y: 0, runnerIndex });
    } else {
      balls.push({ state, ballIndex, ballNumber, x: 0, y: 0, runnerIndex: 0 });
    }
  }
  return balls;
}

/**
 * Write BallUpdate[] in standard BallUpdate format (used by RANGGAN, BAIBALL, ONLINE_DATA).
 */
function writeBallUpdates(writer, balls) {
  writer.writeInt(balls.length);
  for (const b of balls) {
    writer.writeInt(b.state);
    writer.writeInt(b.ballIndex);
    writer.writeInt(b.ballNumber);
    if (b.state === BALL_STATE_ON_TABLE) {
      writer.writeDouble(b.x);
      writer.writeDouble(b.y);
    } else if (b.state === BALL_STATE_IN_RUNNER) {
      writer.writeInt(b.runnerIndex || 0);
    }
  }
}

/**
 * Write MSG_S2C_SNOOKER_CLUB_1V1_ROOM_CHANGE_BALL_POSITION (13082) body.
 * Matches SnkOneVOneView.onUpdateBallPos:
 *   short count, per ball: (short state, short ballIndex, short ballNumber, double x, double y, short runnerIndex),
 *   int score1, int score2
 */
function encodeBallPositionSync(balls, score1, score2) {
  const w = new PacketWriter(64 + balls.length * 24);
  w.writeShort(balls.length);
  for (const b of balls) {
    w.writeShort(b.state);
    w.writeShort(b.ballIndex);
    w.writeShort(b.ballNumber);
    w.writeDouble(b.x || 0);
    w.writeDouble(b.y || 0);
    w.writeShort(b.runnerIndex || 0);
  }
  w.writeInt(score1 || 0);
  w.writeInt(score2 || 0);
  return w.toBuffer();
}

/**
 * Parse FightMessageHelper.sendSnkMotionComplete (13068) body.
 */
function parseSnkMotionComplete(body) {
  const r = new PacketReader(body);
  const balls = readBallUpdates(r);
  const outcomeType = r.readInt();      // 1 = next turn, 2 = game over
  const reserved = r.readInt();         // -1
  const nextChairId = r.readInt();      // e.player.chairId
  const nextChairId2 = r.readInt();     // e.player.chairId
  const foulId = r.readInt();           // 0 if no foul
  const groupChair1 = r.readInt();
  const groupChair2 = r.readInt();
  const rangGanChairId = r.readInt();
  const curGetScore = r.readInt();
  const pocketedCount = r.readInt();
  const pocketedOkCount = r.readInt();
  const enterBalls = [];
  const safeCount = Math.max(0, Math.min(32, pocketedCount));
  for (let i = 0; i < safeCount; i++) {
    enterBalls.push(r.readInt());
  }
  const score1 = r.readInt();
  const score2 = r.readInt();
  const ruleTableState = r.readInt();
  return {
    balls,
    outcomeType,
    reserved,
    nextChairId,
    nextChairId2,
    foulId,
    groupChair1,
    groupChair2,
    rangGanChairId,
    curGetScore,
    pocketedCount,
    pocketedOkCount,
    enterBalls,
    score1,
    score2,
    ruleTableState,
  };
}

/**
 * Write GameUser.readData + GameUser.readSkin + SNK_CLUB isReady boolean.
 * All 42 fields verified against live-main.js GameUser.prototype.readData/readSkin & SnkOneVOneView.onPlayerList.
 */
function writeSnkClubUser(writer, player) {
  const p = player.profile || {};
  const skin = p.skin || {};
  // readData (34 fields)
  writer.writeUTF(p.headFrame || '');
  writer.writeLong(p.coins || 0);
  writer.writeLong(p.gems || 0);
  writer.writeUTF(p.nickname || ('玩家' + player.chairId));
  writer.writeUTF(p.head || (p.sex === 1 ? 'head0' : 'head1'));
  writer.writeBoolean(!!player.ready);
  writer.writeLong(player.userId);
  writer.writeInt(player.chairId);
  writer.writeInt(p.sex != null ? p.sex : 1);
  writer.writeUTF(''); // ip
  writer.writeInt(p.usingCubeId || 90001);
  writer.writeBoolean(false); // isBot
  writer.writeInt(p.curCueLevel || 1);
  writer.writeInt(p.cueStar || 0);
  writer.writeInt(p.curCueColor || 0);
  writer.writeInt(p.cueTipLine || 300);
  writer.writeInt(p.cueSpin || 400);
  writer.writeInt(p.cueForce || 500);
  writer.writeInt(p.cueTime || 0);
  writer.writeInt(p.level || 1);
  writer.writeInt(p.ball8ID || 10001);
  writer.writeInt(p.ball8Cup || 0);
  writer.writeInt(p.ballTSCup || 0);
  writer.writeInt(p.ballSnkCup || 0);
  writer.writeUTF(p.country || '');
  writer.writeInt(0); // botLevel
  writer.writeInt(p.vipLevel || 0);
  writer.writeInt(0); // TitleBranch
  writer.writeUTF(p.country || '');
  writer.writeUTF(p.province || '');
  writer.writeUTF(p.city || '');
  writer.writeLong(p.superTime || 0);
  writer.writeLong(p.totalNum || 0);
  writer.writeLong(p.totalWin || 0);

  // readSkin (7 fields)
  writer.writeInt(skin.ballSKin || 0);
  writer.writeInt(skin.lineSkin || 0);
  writer.writeInt(skin.tableFrame || 0);
  writer.writeInt(skin.tableCloth || 0);
  writer.writeInt(skin.tableClothPattern || 0);
  writer.writeInt(skin.tableWithinLight || 0);
  writer.writeInt(skin.tableOutLight || 0);

  // SNK_CLUB extra boolean: isReady
  writer.writeBoolean(!!player.ready);
}

/**
 * Encode ENTER_ROOM (12807) for GameType.SNK_CLUB.
 * Matches GameModel.prototype.onEnterRoom.
 */
function encodeEnterRoom({ roomId, sceneId = 0, roomName = '好友斯诺克', isFuzhu = true }) {
  const w = new PacketWriter(128);
  w.writeBoolean(true);          // ok
  w.writeInt(roomId);            // roomId
  w.writeInt(sceneId);           // sceneID
  w.writeInt(1);                 // room_bettype
  w.writeInt(0);                 // room_bet
  w.writeUTF(roomName);          // room_name
  w.writeUTF(GAME_TYPE_SNK_CLUB);// gameType -> opens SnkModule.SnkOneVOne
  w.writeInt(0);                 // isDingDai
  w.writeBoolean(false);         // isLook
  w.writeBoolean(!!isFuzhu);     // isFuzhu
  w.writeInt(0);                 // totalMatchCount
  w.writeInt(0);                 // continuationLostCount
  w.writeInt(0);                 // pkScore
  w.writeInt(0);                 // SHUI_SHOU tax * 100
  return w.toBuffer();
}

/**
 * Encode MSG_S2C_SNOOKER_CLUB_1V1_ROOM_END_GAME (13070) tailored to the recipient's isOpenNew flag.
 * Matches SnkOneVOneView.prototype.onGameEnd.
 */
function encodeEndGame({ sceneId = 0, winChairId, players, scores, stats, reason = '', isOpenNew = 0 }) {
  const w = new PacketWriter(256);
  if (isOpenNew >= 8) {
    w.writeInt(sceneId);
  }
  w.writeInt(winChairId);
  w.writeInt(players.length);
  for (const player of players) {
    const p = player.profile || {};
    const st = stats[player.chairId] || {};
    const shots = st.shots || 0;
    const inBall = st.inBall || 0;
    const hitRate = shots > 0 ? inBall / shots : 0;
    const snookerScore = scores[player.chairId] || 0;
    w.writeInt(0); // badgeExp
    w.writeInt(player.chairId);
    w.writeUTF(p.nickname || ('玩家' + player.chairId));
    if (isOpenNew >= 8) {
      w.writeLong(player.userId);
      w.writeUTF(p.head || 'head0');
      w.writeUTF(p.headFrame || '');
      w.writeInt(p.vipLevel || 0);
    }
    w.writeInt(0);                   // winCup
    w.writeInt(st.maxLianGan || 0);  // curLianGan
    w.writeInt(inBall);              // winBallNum
    w.writeBoolean(false);           // isOpen
    w.writeInt(shots);               // ganCount
    w.writeInt(inBall);              // inBall
    w.writeDouble(hitRate);          // hitRate
    w.writeInt(st.foulTimes || 0);   // foulTimes
    w.writeBoolean(!!st.onGanClear); // onGanClear
    w.writeInt(snookerScore);        // snookerScore (SNK_CLUB)
  }
  w.writeInt(0);       // winGold
  w.writeInt(0);       // goodsCount
  w.writeInt(0);       // ballnum
  w.writeInt(0);       // addcup
  w.writeInt(0);       // exp
  w.writeUTF(reason);  // reason
  return w.toBuffer();
}

module.exports = {
  OP,
  GAME_TYPE_SNK_CLUB,
  FOUL_TURN_TIMER_TIMED_OUT,
  BALL_STATE_ON_TABLE,
  BALL_STATE_IN_RUNNER,
  BALL_STATE_OFF_TABLE,
  createInitialSnookerBalls,
  parseAimEventQueue,
  parseShotPacket,
  PacketWriter,
  PacketReader,
  decodeC2S,
  encodeS2C,
  readBallUpdates,
  writeBallUpdates,
  encodeBallPositionSync,
  parseSnkMotionComplete,
  writeSnkClubUser,
  encodeEnterRoom,
  encodeEndGame,
};
