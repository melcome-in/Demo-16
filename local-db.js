/* ══════════════════════════════════════════════════════════════════════
   local-db.js — a drop-in stand-in for the Firebase Realtime Database
   compat SDK, so the clone runs with no external backend.

   It implements the parts of the API the invitation uses:
     firebase.apps / initializeApp() / database()
     ref(path) → once / on / off / set / push / remove / transaction
                 orderByChild().equalTo().limitToFirst() / limitToLast()
   Data lives in localStorage (one JSON tree) and syncs across tabs.
   The couple's gallery photos and music are seeded from local files.

   To go live with a shared backend later, swap this script for the two
   Firebase SDK <script> tags and fill in your own config in index.html.
   ══════════════════════════════════════════════════════════════════════ */
(function(){
  var STORE_KEY = 'sd_clone_db_v1';
  var SEED = {
    'swathej-dhrusya': {
      media: {
        bgm_track: { url: 'media/bgm.mp3', title: 'Paripalaya / Ragunatha', source: 'seed', ts: 1796054920185 },
        gallery_1: { url: 'media/gallery-1.jpg', ts: 1796054514000 },
        gallery_2: { url: 'media/gallery-2.jpg', ts: 1796054518000 },
        gallery_3: { url: 'media/gallery-3.jpg', ts: 1796056450000 }
      }
    }
  };

  var tree = null;
  function load(){
    try{ tree = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); }catch(e){ tree = null; }
    if(!tree || typeof tree !== 'object') tree = JSON.parse(JSON.stringify(SEED));
    mergeSeed();
  }
  /* original blessings + gallery/music are always present; visitors' own additions are kept */
  function mergeSeed(){
    var base = tree['swathej-dhrusya'] = tree['swathej-dhrusya'] || {};
    base.media = base.media || {};
    Object.keys(SEED['swathej-dhrusya'].media).forEach(function(k){ if(!base.media[k]) base.media[k] = SEED['swathej-dhrusya'].media[k]; });
    var wp = tree['swathej-dhrusya-v1'] = tree['swathej-dhrusya-v1'] || {};
    wp.wishes = wp.wishes || {};
    var sw = window.DW_SEED_WISHES || {};
    Object.keys(sw).forEach(function(k){ if(!wp.wishes[k]) wp.wishes[k] = JSON.parse(JSON.stringify(sw[k])); });
  }
  function save(){
    try{ localStorage.setItem(STORE_KEY, JSON.stringify(tree)); return null; }
    catch(e){ return e; }
  }
  load();

  function parts(p){ return String(p || '').split('/').filter(Boolean); }
  function clone(v){ return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }
  function getAt(p){
    var node = tree, ps = parts(p);
    for(var i = 0; i < ps.length; i++){
      if(node === null || typeof node !== 'object' || !(ps[i] in node)) return null;
      node = node[ps[i]];
    }
    return node === undefined ? null : node;
  }
  function prune(obj, ps){             // drop empty parents, like the real database does
    for(var i = ps.length - 1; i >= 0; i--){
      var parent = getAt(ps.slice(0, i).join('/'));
      var child = parent && parent[ps[i]];
      if(child && typeof child === 'object' && Object.keys(child).length === 0) delete parent[ps[i]];
      else break;
    }
  }
  function setAt(p, v){
    var ps = parts(p);
    if(!ps.length){ tree = (v && typeof v === 'object') ? clone(v) : {}; return; }
    var node = tree;
    for(var i = 0; i < ps.length - 1; i++){
      if(node[ps[i]] === null || typeof node[ps[i]] !== 'object') node[ps[i]] = {};
      node = node[ps[i]];
    }
    var last = ps[ps.length - 1];
    if(v === null || v === undefined) delete node[last];
    else node[last] = clone(v);
    prune(tree, ps);
  }

  /* ordered children, the way the database returns them (by key) */
  function sortedKeys(obj){ return Object.keys(obj).sort(); }

  function Snapshot(key, value){ this.key = key; this._v = value === undefined ? null : value; }
  Snapshot.prototype.val = function(){ return clone(this._v); };
  Snapshot.prototype.exists = function(){ return this._v !== null; };
  Snapshot.prototype.numChildren = function(){ return (this._v && typeof this._v === 'object') ? Object.keys(this._v).length : 0; };
  Snapshot.prototype.child = function(k){ var v = this._v && typeof this._v === 'object' ? this._v[k] : null; return new Snapshot(k, v === undefined ? null : v); };
  Snapshot.prototype.forEach = function(cb){
    var v = this._v; if(!v || typeof v !== 'object') return false;
    var keys = this._order || sortedKeys(v);
    for(var i = 0; i < keys.length; i++){ if(cb(new Snapshot(keys[i], v[keys[i]])) === true) return true; }
    return false;
  };

  /* ── listeners ──────────────────────────────────────────────────── */
  var listeners = [];   // {q, cb}
  function related(a, b){ a = parts(a).join('/'); b = parts(b).join('/'); return !a || !b || a === b || a.indexOf(b + '/') === 0 || b.indexOf(a + '/') === 0; }
  function notify(path){
    listeners.slice().forEach(function(l){ if(related(l.q.path, path)) fire(l.q, l.cb); });
  }
  function fire(q, cb){ setTimeout(function(){ try{ cb(q._snapshot()); }catch(e){ console.error(e); } }, 0); }
  window.addEventListener('storage', function(e){
    if(e.key !== STORE_KEY) return;
    load(); listeners.slice().forEach(function(l){ fire(l.q, l.cb); });
  });

  /* ── push ids: chronological, like Firebase's ───────────────────── */
  var PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz', lastPush = 0, lastRand = [];
  function pushId(){
    var now = Date.now(), dup = now === lastPush, id = '', i; lastPush = now;
    for(i = 7; i >= 0; i--){ id = PUSH_CHARS.charAt(now % 64) + id; now = Math.floor(now / 64); }
    if(!dup){ for(i = 0; i < 12; i++) lastRand[i] = Math.floor(Math.random() * 64); }
    else { for(i = 11; i >= 0 && lastRand[i] === 63; i--) lastRand[i] = 0; if(i >= 0) lastRand[i]++; }
    for(i = 0; i < 12; i++) id += PUSH_CHARS.charAt(lastRand[i]);
    return id;
  }

  /* ── Query / Reference ──────────────────────────────────────────── */
  function Query(path, opts){ this.path = parts(path).join('/'); this._o = opts || {}; var ps = parts(path); this.key = ps.length ? ps[ps.length - 1] : null; }
  Query.prototype._with = function(extra){ var o = {}, k; for(k in this._o) o[k] = this._o[k]; for(k in extra) o[k] = extra[k]; return new Query(this.path, o); };
  Query.prototype.orderByChild = function(c){ return this._with({ child: c }); };
  Query.prototype.orderByKey = function(){ return this._with({ child: null }); };
  Query.prototype.equalTo = function(v){ return this._with({ eq: v, hasEq: true }); };
  Query.prototype.limitToFirst = function(n){ return this._with({ first: n }); };
  Query.prototype.limitToLast = function(n){ return this._with({ last: n }); };
  Query.prototype._snapshot = function(){
    var v = getAt(this.path), o = this._o;
    if(!v || typeof v !== 'object' || !(o.child || o.hasEq || o.first || o.last)) return new Snapshot(this.key, v);
    var keys = sortedKeys(v);
    if(o.child){
      keys.sort(function(a, b){
        var x = v[a] && v[a][o.child], y = v[b] && v[b][o.child];
        if(x === y) return a < b ? -1 : 1; if(x === undefined || x === null) return -1; if(y === undefined || y === null) return 1;
        return x < y ? -1 : 1;
      });
    }
    if(o.hasEq) keys = keys.filter(function(k){ var x = o.child ? (v[k] && v[k][o.child]) : k; return x === o.eq; });
    if(o.first) keys = keys.slice(0, o.first);
    if(o.last) keys = keys.slice(-o.last);
    var out = {}; keys.forEach(function(k){ out[k] = v[k]; });
    var s = new Snapshot(this.key, keys.length ? out : null); s._order = keys; return s;
  };
  Query.prototype.once = function(ev, cb){
    var q = this;
    return new Promise(function(res){ setTimeout(function(){ var s = q._snapshot(); if(cb) try{ cb(s); }catch(e){ console.error(e); } res(s); }, 0); });
  };
  Query.prototype.on = function(ev, cb){ listeners.push({ q: this, cb: cb }); fire(this, cb); return cb; };
  Query.prototype.off = function(ev, cb){ var p = this.path; listeners = listeners.filter(function(l){ return !(l.q.path === p && (!cb || l.cb === cb)); }); };

  function Reference(path){ Query.call(this, path, {}); }
  Reference.prototype = Object.create(Query.prototype);
  Reference.prototype.child = function(p){ return new Reference(this.path + '/' + p); };
  Reference.prototype.set = function(value, cb){
    var path = this.path, prev = clone(getAt(path));
    setAt(path, value);
    var err = save();
    if(err){ setAt(path, prev); }
    else notify(path);
    return new Promise(function(res, rej){
      setTimeout(function(){ if(cb) cb(err || null); err ? rej(err) : res(); }, 0);
    });
  };
  Reference.prototype.update = function(vals, cb){
    var path = this.path; Object.keys(vals || {}).forEach(function(k){ setAt(path + '/' + k, vals[k]); });
    var err = save(); if(!err) notify(path);
    return new Promise(function(res, rej){ setTimeout(function(){ if(cb) cb(err || null); err ? rej(err) : res(); }, 0); });
  };
  Reference.prototype.remove = function(cb){ return this.set(null, cb); };
  Reference.prototype.push = function(value, cb){
    var r = new Reference(this.path + '/' + pushId());
    if(value === undefined) return r;
    var p = r.set(value, cb); r.then = p.then.bind(p); r.catch = p.catch.bind(p);
    return r;
  };
  Reference.prototype.transaction = function(fn, cb){
    var cur = clone(getAt(this.path)), next = fn(cur), ref = this;
    if(next === undefined){ if(cb) setTimeout(function(){ cb(null, false, ref._snapshot()); }, 0); return Promise.resolve({ committed:false }); }
    return this.set(next).then(function(){ var s = ref._snapshot(); if(cb) cb(null, true, s); return { committed:true, snapshot:s }; });
  };

  var database = { ref: function(p){ return new Reference(p); } };
  window.firebase = {
    apps: [],
    initializeApp: function(cfg){ var app = { options: cfg || {} }; this.apps.push(app); return app; },
    database: function(){ return database; }
  };

  /* REST-style shallow read, for the wish counter */
  window.localDbShallow = function(path){
    var v = getAt(path), o = null;
    if(v && typeof v === 'object'){ o = {}; Object.keys(v).forEach(function(k){ o[k] = true; }); }
    return Promise.resolve(o);
  };

  /* uploads stay in the browser: images are scaled down to a data URL */
  window.localDbStoreFile = function(file, type){
    return new Promise(function(res, rej){
      if(type !== 'image' || !/^image\//.test(file.type) || /gif|svg/.test(file.type)){
        var fr = new FileReader(); fr.onload = function(){ res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(file); return;
      }
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function(){
        var max = 1400, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function(e){ URL.revokeObjectURL(u); rej(e); };
      img.src = u;
    });
  };
})();
