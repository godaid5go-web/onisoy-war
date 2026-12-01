/* =========================================================================
 *  オンライン対戦の通信
 *  「自分の状態(mine)」と「相手の状態(theirs)」を見せあうだけのシンプルな仕組み。
 *   - Claude のアーティファクトとして開いたとき … room 機能（presence）
 *   - 自分でホスティングしたとき              … PeerJS（WebRTC, P2P）
 *   - テスト用                               … BroadcastChannel（同じブラウザの2タブ）
 *  code = 'free' のときは番号なしのフリーマッチ（先に待っていた人と自動でペアになる）
 * ========================================================================= */
(function (G) {
  const NV = G.NV;
  const APP = 'onisoi1';
  const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  const FREE_ID = 'onisoi-taisen-free-v1';

  function inArtifact() { try { return !!(G.claude && typeof G.claude.use === 'function'); } catch (e) { return false; } }
  function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k in o) deepFreeze(o[k]); } return o; }

  function loadScript(src) {
    return new Promise((res, rej) => {
      if (G.Peer) return res();
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => res(); s.onerror = () => rej(new Error('script'));
      document.head.appendChild(s);
    });
  }

  class Base {
    // role: 'h' ホスト / 'g' ゲスト / 'w' フリーマッチで相手待ち（あとで h か g になる）
    constructor(role, code) {
      this.role = role; this.code = String(code);
      this.tag = Math.random().toString(36).slice(2, 10);
      this.mine = { app: APP, role, code: this.code, tag: this.tag };
      this.negotiate = role === 'w';
      this.pair = null; this.peerKey = null;
      this.theirs = null; this.lastSeen = 0;
      this.cbs = []; this.scbs = [];
      this.closed = false;
      this._t = null;
    }
    onTheirs(cb) { this.cbs.push(cb); }
    onStatus(cb) { this.scbs.push(cb); }
    gotTheirs(st) { this.theirs = st; this.lastSeen = performance.now(); for (const f of this.cbs) { try { f(st); } catch (e) { console.error(e); } } }
    status(s, info) { for (const f of this.scbs) { try { f(s, info); } catch (e) { console.error(e); } } }
    setMine(patch) {
      for (const k in patch) { if (patch[k] === null) delete this.mine[k]; else this.mine[k] = patch[k]; }
      this.send(patch);
    }
    send() { if (this._t) return; this._t = setTimeout(() => { this._t = null; this.flush(); }, 40); }
    flush() {}
    close() { this.closed = true; }

    // 誰かの状態が届いた（key = 送り主の識別子）
    consider(st, key) {
      if (!st || st.app !== APP || st.code !== this.code || this.closed) return;
      if (this.negotiate) {
        if (this.role === 'w') {
          if (st.role === 'w' && !st.pair) {
            // 2人とも待っている → タグの小さい方がホスト
            this.pair = st.tag; this.peerKey = key;
            this.role = this.tag < st.tag ? 'h' : 'g';
            this.setMine({ role: this.role, pair: st.tag });
            this.status('paired', this.role);
            return;
          }
          if ((st.role === 'h' || st.role === 'g') && st.pair === this.tag) {
            this.pair = st.tag; this.peerKey = key;
            this.role = st.role === 'h' ? 'g' : 'h';
            this.setMine({ role: this.role, pair: st.tag });
            this.status('paired', this.role);
          } else return;
        } else {
          if (st.tag !== this.pair) return;
          if (st.role === 'w' || st.role === this.role) return;
        }
      } else {
        if (st.role === this.role || st.role === 'w') return;
        if (this.peerKey && key !== this.peerKey) return;
        this.peerKey = key;
      }
      this.gotTheirs(st);
    }
    gone(key) {
      if (this.peerKey && key === this.peerKey) { this.peerKey = null; this.status('left'); }
    }
  }

  // ---------------------------------------------------------- Claude room
  class RoomNet extends Base {
    get kind() { return 'Claude ルーム'; }
    async open() {
      const room = await G.claude.use('room');
      if (!room) throw new Error('room-unavailable');
      this.lobby = room;
      try { this.r = await room.join('onisoi-' + this.code); }
      catch (e) { this.r = room; }
      this.raw = new Map();
      this.unsub = this.r.onPeers(ch => this.peers(ch.peers), err => this.status('error', err && err.code));
      this.unsub2 = this.r.onConnection(ok => this.status(ok ? 'connected' : 'reconnecting'));
      await this.r.presence(Object.assign({}, this.mine));
    }
    peers(list) {
      const keys = new Set();
      for (const p of list) {
        if (p.sameTab || p.kind === 'agent' || !p.presence) continue;
        keys.add(p.peer);
        if (this.raw.get(p.peer) === p.presence) continue;
        this.raw.set(p.peer, p.presence);
        this.consider(p.presence, p.peer);
      }
      if (this.peerKey && !keys.has(this.peerKey)) this.gone(this.peerKey);
    }
    send(patch) {
      if (!this.r || this.closed) return;
      const p = {};
      for (const k in patch) p[k] = patch[k];
      this.r.presence(p).catch(e => console.warn('presence', e && e.code, e && e.message));
    }
    close() {
      super.close();
      try { this.unsub && this.unsub(); this.unsub2 && this.unsub2(); } catch (e) { /* なし */ }
      try {
        if (this.r && this.r !== this.lobby) this.r.leave();
        else if (this.r) { const clear = {}; for (const k in this.mine) clear[k] = null; this.r.presence(clear); }
      } catch (e) { /* なし */ }
    }
  }

  // ---------------------------------------------------------- PeerJS
  class PeerNet extends Base {
    get kind() { return 'P2P（PeerJS）'; }
    constructor(role, code) { super(role, code); this.negotiate = false; }
    async open() {
      await loadScript(PEERJS_URL);
      if (!G.Peer) throw new Error('peerjs');
      if (this.code === 'free') {
        // 決まった名前を先に取れた人がホスト、取れなかったらゲスト
        try { this.role = 'h'; this.mine.role = 'h'; await this.start(FREE_ID); return; }
        catch (e) {
          if (e.message !== 'code-taken') throw e;
          try { this.peer && this.peer.destroy(); } catch (er) { /* なし */ }
          this.role = 'g'; this.mine.role = 'g';
          await this.start(FREE_ID);
          return;
        }
      }
      await this.start('onisoi-taisen-' + this.code);
    }
    start(id) {
      return new Promise((res, rej) => {
        let opened = false;
        const peer = this.peer = this.role === 'h' ? new G.Peer(id, { debug: 0 }) : new G.Peer({ debug: 0 });
        peer.on('open', () => {
          opened = true;
          if (this.role === 'g') {
            this.attach(peer.connect(id, { reliable: true }));
            this.findTimer = setTimeout(() => { if (!this.theirs) this.status('notfound'); }, 12000);
          }
          res();
        });
        peer.on('connection', conn => {
          if (this.role !== 'h') return conn.close();
          if (this.conn && this.conn.open) { conn.on('open', () => conn.close()); return; }
          this.attach(conn);
        });
        peer.on('error', err => {
          const t = err && err.type;
          if (!opened) return rej(new Error(t === 'unavailable-id' ? 'code-taken' : t || 'peer'));
          if (t === 'peer-unavailable') this.status('notfound');
          else if (t !== 'network' || !this.conn) this.status('error', t);
        });
        peer.on('disconnected', () => { try { if (!this.closed) peer.reconnect(); } catch (e) { /* なし */ } });
      });
    }
    attach(conn) {
      this.conn = conn;
      conn.on('open', () => { this.status('connected'); this.flush(); });
      conn.on('data', d => this.consider(d, 'conn'));
      conn.on('close', () => { if (!this.closed && this.conn === conn) { this.conn = null; this.gone('conn'); } });
      conn.on('error', () => { if (!this.closed && this.conn === conn) { this.conn = null; this.gone('conn'); } });
      clearInterval(this.hb);
      this.hb = setInterval(() => this.flush(), 1500);
    }
    flush() { if (this.conn && this.conn.open) { try { this.conn.send(this.mine); } catch (e) { /* なし */ } } }
    close() {
      super.close();
      clearInterval(this.hb); clearTimeout(this.findTimer);
      try { this.conn && this.conn.close(); } catch (e) { /* なし */ }
      try { this.peer && this.peer.destroy(); } catch (e) { /* なし */ }
    }
  }

  // ---------------------------------------------------------- 同じブラウザ（テスト用）
  class LocalNet extends Base {
    get kind() { return 'このブラウザ内（テスト）'; }
    async open() {
      this.ch = new BroadcastChannel('onisoi-' + this.code);
      this.ch.onmessage = e => {
        const m = e.data;
        if (!m || m.tab === this.tag) return;
        if (m.bye) { this.gone(m.tab); return; }
        this.consider(deepFreeze(m.st), m.tab); // room と同じく凍結して渡す
      };
      this.flush();
      this.hb = setInterval(() => this.flush(), 700);
      if (this.role === 'g') this.findTimer = setTimeout(() => { if (!this.theirs) this.status('notfound'); }, 8000);
    }
    flush() { if (!this.closed) this.ch.postMessage({ tab: this.tag, st: this.mine }); }
    close() { try { this.ch.postMessage({ tab: this.tag, bye: 1 }); } catch (e) { /* なし */ } super.close(); clearInterval(this.hb); clearTimeout(this.findTimer); try { this.ch.close(); } catch (e) { /* なし */ } }
  }

  NV.Net = {
    APP,
    inArtifact,
    kindName() {
      const f = G.NV_FORCE_NET;
      if (f === 'local') return 'このブラウザ内（テスト）';
      if (f === 'peer') return 'P2P（PeerJS）';
      return inArtifact() ? 'Claude ルーム' : 'P2P（PeerJS）';
    },
    async open(role, code) {
      const f = G.NV_FORCE_NET;
      const Cls = f === 'local' ? LocalNet : f === 'peer' ? PeerNet : f === 'room' ? RoomNet : inArtifact() ? RoomNet : PeerNet;
      const n = new Cls(role, code);
      await n.open();
      return n;
    },
  };
})(window);
