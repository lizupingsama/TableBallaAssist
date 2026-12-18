'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'snooker_friend.js'), 'utf8');

class MockElement {
  constructor(tag) {
    this.tagName = tag;
    this.id = '';
    this.type = '';
    this.textContent = '';
    this.value = '';
    this.checked = false;
    this.style = {};
    this.children = [];
    this.listeners = {};
    this.parentNode = null;
  }
  get firstChild() { return this.children[0] || null; }
  appendChild(el) { el.parentNode = this; this.children.push(el); return el; }
  removeChild(el) {
    const i = this.children.indexOf(el);
    if (i !== -1) { this.children.splice(i, 1); el.parentNode = null; }
    return el;
  }
  addEventListener(evt, cb) { (this.listeners[evt] ||= []).push(cb); }
  click() {
    for (const cb of (this.listeners.click || [])) cb({ stopPropagation() {} });
  }
  findByText(text) {
    if (this.textContent === text) return this;
    for (const c of this.children) {
      const hit = c.findByText(text);
      if (hit) return hit;
    }
    return null;
  }
}

function encodeS2CFrame(code, bodyBuf) {
  const body = bodyBuf || Buffer.alloc(0);
  const out = Buffer.alloc(6 + body.length);
  out.writeInt32LE(body.length, 0);
  out.writeInt16LE(code, 4);
  if (body.length) body.copy(out, 6);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

function encodeUtfBuf(str) {
  const b = Buffer.from(str, 'utf8');
  const out = Buffer.alloc(2 + b.length);
  out.writeUInt16LE(b.length, 0);
  b.copy(out, 2);
  return out;
}

function decodeC2SFrame(ab) {
  const b = Buffer.from(ab);
  const len = b.readUInt16LE(0);
  const code = b.readUInt16LE(2);
  const body = b.subarray(4, 4 + len);
  return { code, len, body };
}

function makeSandbox(opts = {}) {
  const body = new MockElement('body');
  const loginCalls = [];
  const disconnectCalls = [];
  const sentPackets = [];
  const fsmListeners = {};
  const endGameForwardCalls = [];
  const origTouchCalls = [];
  const officialSocketSent = [];
  const preSockets = [];

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.binaryType = 'blob';
      this.sent = [];
      preSockets.push(this);
    }
    send(ab) {
      this.sent.push(decodeC2SFrame(ab));
    }
    close() {
      this.readyState = 3;
      if (this.onclose) this.onclose();
    }
    triggerOpen() {
      this.readyState = 1;
      if (this.onopen) this.onopen();
    }
    triggerServerPacket(code, bodyBuf) {
      if (this.onmessage) this.onmessage({ data: encodeS2CFrame(code, bodyBuf) });
    }
  }

  class PackageOut {
    constructor() { this.chunks = []; }
    writeUTF(s) { this.chunks.push(s); }
  }

  function LoginModel() {}
  LoginModel.prototype.onsocketlogin = function () {
    sandbox.MainUser.instance.id = 88801;
  };
  LoginModel.prototype.enterGame = function () {};

  function IndexView() {}
  IndexView.prototype.show = function () {};

  function CreateRoomTipsView() {
    this.closeBtn = { name: 'close' };
    this.createRoomBtn0 = { name: '8ball' };
    this.createRoomBtn1 = { name: 'snooker', alpha: 0.5 };
    this.joinRoomBtn = { name: 'join8ball' };
    this.lockGroup = { visible: true };
    this.lockImg0 = { visible: true };
    this.closed = false;
  }
  CreateRoomTipsView.prototype.show = function () {};
  CreateRoomTipsView.prototype.onTouch = function (target) { origTouchCalls.push(target.name); };
  CreateRoomTipsView.prototype.close = function () { this.closed = true; };
  CreateRoomTipsView.prototype.dispose = function () {};

  function SnkOneVOneView() {
    this._chairUsers = [];
    this._isGameStart = false;
  }
  SnkOneVOneView.prototype.onPlayerList = function () {};
  SnkOneVOneView.prototype.onGameStart = function () { this._isGameStart = true; };
  SnkOneVOneView.prototype.dispose = function () {};

  function PrivateResultView() {
    this.l_roomName = { text: '' };
    this.l_roomId = { text: '' };
  }
  PrivateResultView.prototype.setSnookerInfo = function () {};

  const FightSocketEvent = {
    MSG_S2C_SNOOKER_CLUB_1V1_ROOM_END_GAME: 'MSG_S2C_SNOOKER_CLUB_1V1_ROOM_END_GAME',
  };
  const FightInPackageType = {};
  const SocketEvents = {
    SOCKET_ERROR: 'SOCKET_ERROR',
    SOCKET_CLOSE: 'SOCKET_CLOSE',
  };

  const fsmInstance = {
    connected: false,
    addEventListener(type, cb, thisObj) { (fsmListeners[type] ||= []).push({ cb, thisObj }); },
    dispatch(type, data) {
      for (const h of (fsmListeners[type] || [])) h.cb.call(h.thisObj, { type, data });
    },
    send(code, pkg) { sentPackets.push({ code, pkg }); },
  };

  // Faithfully reproduces real GameModel.login() wiping loginSuccessCBArr via disconnect() when _ip/_port changes!
  function GameModel() {}
  GameModel.prototype.onSceneBattleUrl = function () {};
  GameModel.prototype.onLogin = function () {
    this._isLoginSuccess = true;
    const list = this._cbs.splice(0);
    for (const item of list) item.cb.apply(item.thisObj, item.params);
  };
  const gmInstance = Object.create(GameModel.prototype);
  gmInstance._ip = '';
  gmInstance._port = 0;
  gmInstance._isLoginSuccess = false;
  gmInstance._cbs = [];
  gmInstance.clearLoginSuccessCB = function () { this._cbs.length = 0; };
  gmInstance.addLoginSuccessCB = function (cb, params, thisObj) {
    if (fsmInstance.connected && this._isLoginSuccess) cb.apply(thisObj, params);
    else this._cbs.push({ cb, params, thisObj });
  };
  gmInstance.login = function (ip, port, sceneId) {
    loginCalls.push({ ip, port, sceneId });
    if (this._ip !== ip && this._port !== port) {
      this.disconnect(); // exact real engine behavior!
    }
    this._ip = ip;
    this._port = port;
    fsmInstance.connected = true;
    if (!opts.asyncBattleLogin) {
      this.onLogin();
    }
  };
  gmInstance.disconnect = function () {
    disconnectCalls.push({ ip: this._ip, port: this._port });
    this.clearLoginSuccessCB();
    fsmInstance.connected = false;
    this._isLoginSuccess = false;
  };
  gmInstance.clearReconnect = function () {};
  gmInstance.onSnkGameEnd = function (e) { endGameForwardCalls.push(e); };
  GameModel.instance = gmInstance;

  const sandbox = {
    window: null,
    document: { body, createElement: (t) => new MockElement(t) },
    setTimeout: () => 1,
    clearTimeout: () => {},
    WebSocket: MockWebSocket,
    BaseDef: { isOpenNew: 9, gameType: '' },
    GameType: { SNK_CLUB: 'snookerClubRoom' },
    MainUser: {
      instance: {
        id: opts.initialUserId || 0,
        nickname: '测试玩家',
        head: 'head0',
        headFrame: '',
        sex: 1,
        level: 12,
        coins: 5000,
        gems: 10,
        usingCubeId: 90613,
        _curCueLevel: 1,
        cueStar: 0,
        _curCueColor: 14,
        cueTipLine: 1321,
        cueSpin: 1332,
        cueForce: 1263,
        _cueTime: 0,
      },
    },
    PackageOut,
    LoginModel,
    IndexView,
    CreateRoomTipsView,
    SnkOneVOneView,
    PrivateResultView,
    FightSocketEvent,
    FightInPackageType,
    SocketEvents,
    FightSocketManager: { instance: fsmInstance },
    SocketManager: { instance: { send: (...a) => officialSocketSent.push(a) } },
    GameModel,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  sandbox.__poolGuideSnookerFriend.attach();

  return {
    sandbox,
    body,
    loginCalls,
    disconnectCalls,
    sentPackets,
    endGameForwardCalls,
    origTouchCalls,
    officialSocketSent,
    fsmInstance,
    gmInstance,
    preSockets,
  };
}

test('auto-connects lightweight preConn on game login without touching FightSocketManager or official 8-ball', () => {
  const env = makeSandbox({ initialUserId: 0 });
  // Before login: zero sockets, zero DOM nodes
  assert.equal(env.preSockets.length, 0);
  assert.equal(env.loginCalls.length, 0);
  assert.equal(env.body.children.length, 0);

  // Game finishes login -> preConn immediately connects to ws://47.108.49.28:18890!
  const lm = new env.sandbox.LoginModel();
  lm.onsocketlogin();
  assert.equal(env.preSockets.length, 1);
  assert.equal(env.preSockets[0].url, 'ws://47.108.49.28:18890');
  assert.equal(env.loginCalls.length, 0, 'FightSocketManager is NOT touched at login');

  // PreConn completes login + hello + ping
  const ws = env.preSockets[0];
  ws.triggerOpen();
  assert.equal(ws.sent[0].code, 12546); // C2S_LOGIN
  const loginRespBuf = Buffer.alloc(9);
  loginRespBuf.writeBigInt64LE(BigInt(Date.now()), 0);
  loginRespBuf.writeUInt8(1, 8);
  ws.triggerServerPacket(12545, loginRespBuf);
  assert.ok(ws.sent.some((p) => p.code === 24), 'sent initial ping');
  assert.ok(ws.sent.some((p) => p.code === 13200), 'sent hello presence');

  // Server replies to hello with online count and open rooms
  ws.triggerServerPacket(13201, encodeUtfBuf(JSON.stringify({
    ok: true,
    action: 'hello',
    onlineUsers: 3,
    rooms: [{ roomId: 4321, hostName: '好友A', isFuzhu: true }],
  })));
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().preLoggedIn, true);
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().onlineUsers, 3);

  // Opening CreateRoomTipsView unlocks Snooker button; 8-ball buttons remain 100% isolated
  const tips = new env.sandbox.CreateRoomTipsView();
  tips.show();
  assert.equal(tips.createRoomBtn1.alpha, 1);
  assert.equal(tips.lockGroup.visible, false);
  tips.onTouch(tips.createRoomBtn0);
  tips.onTouch(tips.joinRoomBtn);
  assert.deepEqual(env.origTouchCalls, ['8ball', 'join8ball']);
  assert.equal(env.loginCalls.length, 0);
});

test('async GameModel.login() wiping loginSuccessCBArr never drops create-room request (regression test)', () => {
  const env = makeSandbox({ initialUserId: 88801, asyncBattleLogin: true });
  const ws = env.preSockets[0];
  ws.triggerOpen();
  const loginRespBuf = Buffer.alloc(9);
  loginRespBuf.writeBigInt64LE(BigInt(Date.now()), 0);
  loginRespBuf.writeUInt8(1, 8);
  ws.triggerServerPacket(12545, loginRespBuf);

  const tips = new env.sandbox.CreateRoomTipsView();
  tips.show();
  tips.onTouch(tips.createRoomBtn1);

  // Modal uses preConn for list -> FightSocketManager STILL not touched until Create/Join!
  assert.equal(env.loginCalls.length, 0);
  assert.ok(ws.sent.some((p) => p.code === 13200 && p.body.toString('utf8').includes('"action":"list"')));

  // Click "创建斯诺克房间" -> calls gm.login() FIRST (which runs disconnect+clearLoginSuccessCB) THEN addLoginSuccessCB!
  const modal = env.body.children[0];
  const createBtn = modal.findByText('创建斯诺克房间');
  createBtn.click();

  assert.equal(env.loginCalls.length, 1);
  assert.deepEqual(env.loginCalls[0], { ip: '47.108.49.28', port: 18890, sceneId: 0 });
  assert.equal(env.gmInstance._cbs.length, 1, 'callback MUST survive gm.login() internal disconnect');
  assert.equal(env.sentPackets.length, 0, 'not sent until S2C_LOGIN completes');

  // Async S2C_LOGIN arrives -> callback fires ONCE and sends create request!
  env.gmInstance.onLogin();
  assert.equal(env.sentPackets.length, 1);
  assert.equal(env.sentPackets[0].code, 13200);
  assert.equal(JSON.parse(env.sentPackets[0].pkg.chunks[0]).action, 'create');

  // Server responds room created -> closes modal & tipsView, shows badge + chat button
  env.fsmInstance.dispatch('MSG_S2C_SNK_FRIEND_RESP', {
    readUTF: () => JSON.stringify({ ok: true, action: 'create', roomId: 4567, chairId: 1 }),
  });
  assert.equal(tips.closed, true);
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().inRoom, true);
  assert.equal(env.body.children[0].id, 'pool-guide-snooker-room-badge');
  assert.equal(env.body.children[1].id, 'pool-guide-snooker-chat-btn');

  // Match starts -> hides waiting badge, keeps chat button available during match
  const snkView = new env.sandbox.SnkOneVOneView();
  snkView.onGameStart();
  assert.equal(env.body.children.length, 1);
  assert.equal(env.body.children[0].id, 'pool-guide-snooker-chat-btn');

  // Opponent sends chat while drawer is collapsed -> unread increments and toast appears
  env.fsmInstance.dispatch('MSG_S2C_SNK_FRIEND_RESP', {
    readUTF: () => JSON.stringify({
      ok: true,
      action: 'chat',
      roomId: 4567,
      message: { id: 1, chairId: 2, userId: 99999, nickname: '好友B', text: '开局好运', ts: Date.now() },
    }),
  });
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().chatUnread, 1);
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().chatCount, 1);
  assert.ok(env.body.children.some((el) => el.id === 'pool-guide-snooker-chat-toast'));

  // Open chat drawer -> clears unread, lets user type and send chat
  env.sandbox.__poolGuideSnookerFriend.setChatOpen(true);
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().chatUnread, 0);
  env.sandbox.__poolGuideSnookerFriend.sendChatText('来一杆147！');
  const chatSent = env.sentPackets[env.sentPackets.length - 1];
  assert.equal(chatSent.code, 13200);
  assert.deepEqual(JSON.parse(chatSent.pkg.chunks[0]), { action: 'chat', text: '来一杆147！' });

  env.fsmInstance.dispatch('MSG_S2C_SNOOKER_CLUB_1V1_ROOM_END_GAME', { dummy: true });
  assert.equal(env.endGameForwardCalls.length, 1);

  snkView.dispose();
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().active, false);
  assert.equal(env.body.children.length, 0, 'all chat UI cleaned up on room exit');
  assert.equal(env.gmInstance._ip, '');
  assert.equal(env.gmInstance._port, 0);
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().preConnected, true);
  assert.equal(env.officialSocketSent.length, 0);
});

test('official onSceneBattleUrl immediately clears custom Snooker modal and disconnects battle socket', () => {
  const env = makeSandbox({ initialUserId: 88801 });
  const tips = new env.sandbox.CreateRoomTipsView();
  tips.show();
  tips.onTouch(tips.createRoomBtn1);
  const modal = env.body.children[0];
  modal.findByText('创建斯诺克房间').click();
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().active, true);

  env.gmInstance.onSceneBattleUrl();
  assert.equal(env.sandbox.__poolGuideSnookerFriend.getState().active, false);
  assert.equal(env.body.children.length, 0);
  assert.equal(env.gmInstance._ip, '');
  assert.equal(env.gmInstance._port, 0);
});
