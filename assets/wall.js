/* JNV MSD alumni Wall (reddit style). Needs signin.js (window.JNVAuth) and the Wall actions of the API.
   Views, chosen by the address: (nothing) the feed, #p=<post> one post with its replies, #u=<person> a person's page, #mod moderation.
   Comments mode: on a blog post the theme has <div id="jnv-comments" data-key=<post id> data-title data-url>; the same replies, votes and moderation
   are drawn there as the comments of that post (no Wall feed, no post card).
   Everyone can read. Signed-in, approved members post, reply, vote and report. Admins and moderators moderate (the server checks every action). */
(function () {
  "use strict";
  var root = document.getElementById("jnv-wall"), CM = null; // CM: set when this is the comments area of a blog post
  if (!root) {
    root = document.getElementById("jnv-comments");
    if (root) CM = { key: root.getAttribute("data-key") || "", title: root.getAttribute("data-title") || "", url: root.getAttribute("data-url") || location.href, wall: root.getAttribute("data-wall") || "/p/wall.html" };
  }
  if (!root) return;

  /* ---------- small helpers ---------- */
  function addOne(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (c instanceof Array) { for (var i = 0; i < c.length; i++) addOne(el, c[i]); return; }
    el.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
  }
  function add(el) { for (var i = 1; i < arguments.length; i++) addOne(el, arguments[i]); } // add(parent, child, child, [children]...)
  // h("div", { class: "x", text: "safe text", onclick: fn }, child, child): all text goes in as text, never as HTML
  function h(tag, a) {
    var el = document.createElement(tag);
    a = a || {};
    for (var k in a) {
      if (!a.hasOwnProperty(k)) continue;
      var v = a[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "text") el.textContent = v;
      else if (k === "class") el.className = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (var i = 2; i < arguments.length; i++) addOne(el, arguments[i]);
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function svg(path, w) { // fixed icon drawings only (no user text)
    var s = document.createElement("span");
    s.className = "w-ic";
    s.innerHTML = '<svg viewBox="0 0 24 24" width="' + (w || 20) + '" height="' + (w || 20) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>";
    return s;
  }
  var ICON = {
    up: '<path d="M12 3.5 3.8 12.2h4.9V20h6.6v-7.8h4.9z"/>', down: '<path d="M12 20.5l-8.2-8.7h4.9V4h6.6v7.8h4.9z"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-6A8 8 0 1 1 21 12z"/>', share: '<path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>', back: '<path d="M15 5l-7 7 7 7"/>',
    minus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>', plus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/>', image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>'
  };
  function store(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) {} return null; }
  function ago(ts) {
    var s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 86400 * 30) return Math.floor(s / 86400) + "d ago";
    try { return new Date(ts * 1000).toLocaleDateString(); } catch (e) { return ""; }
  }
  function toast(msg, bad, link) {
    var t = document.getElementById("w-toast");
    if (!t) { t = h("div", { id: "w-toast", class: "w-toast", role: "status" }); document.body.appendChild(t); }
    clear(t); t.className = "w-toast w-show" + (bad ? " w-bad" : "");
    add(t, msg); if (link) add(t, [" ", link]);
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.className = "w-toast"; }, 4200);
  }

  /* ---------- state ---------- */
  var Auth = null;
  var st = { user: null, me: null, feed: null, scroll: 0, idx: undefined, sort: "best", edit: null, collapsed: {}, deep: {}, view: "" };
  function freshFeed() { return { posts: [], next: null, loading: false, done: false, started: false }; }
  st.feed = freshFeed();
  function userHref(key) { return (CM ? CM.wall : "") + "#u=" + encodeURIComponent(key); } // a person's page lives on the Wall page
  function loginUrl() { return (Auth && Auth.config && Auth.config.login) || "/p/login.html"; }
  function api(path, opts) { return Auth.api(path, opts); }
  function needSignIn() { toast("Sign in to do that.", false, h("a", { href: loginUrl(), text: "Sign in" })); }
  function allowed() { // true when this person may post, reply, vote or report
    if (!st.user) { needSignIn(); return false; }
    if (st.me && !st.me.canPost) { toast(st.me.reason || "You cannot use the Wall yet.", true); return false; }
    return true;
  }

  /* ---------- avatars: the member's own small picture, otherwise one of 20 drawings chosen from their id ---------- */
  var PALETTE = ["#ff4500", "#0079d3", "#46a508", "#7e53c1", "#d98e00"];
  function presetSvg(i) {
    var bg = PALETTE[i % 5], v = Math.floor(i / 5), dark = "rgba(0,0,0,.45)";
    var g = '<circle cx="18" cy="14.5" r="6.5" fill="#fff"/><path d="M5 37c0-8 6-13 13-13s13 5 13 13z" fill="#fff"/>';
    if (v === 1) g += '<path d="M11 13.5c0-5.5 3-8.5 7-8.5s7 3 7 8.5z" fill="' + dark + '"/>';
    if (v === 2) g += '<rect x="10.5" y="12" width="6.5" height="4.5" rx="2" fill="' + dark + '"/><rect x="19" y="12" width="6.5" height="4.5" rx="2" fill="' + dark + '"/>';
    if (v === 3) g += '<path d="M14 17c1.2 2.6 6.8 2.6 8 0" stroke="' + dark + '" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
    return '<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true"><rect width="36" height="36" fill="' + bg + '"/>' + g + "</svg>";
  }
  function presetOf(key) { var n = 0, s = String(key || ""); for (var i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) >>> 0; return n % 20; }
  function avatar(author, size) {
    var box = h("span", { class: "w-av", style: "width:" + size + "px;height:" + size + "px" });
    function drawing() { clear(box); box.innerHTML = presetSvg(author ? presetOf(author.key) : 0); } // a fixed drawing, no user text
    if (author && author.avatar) {
      var img = h("img", { src: author.avatar, alt: "", width: size, height: size, loading: "lazy" });
      img.addEventListener("error", drawing);
      box.appendChild(img);
    } else if (author) drawing();
    return box;
  }
  // the first visit: shrink the member's own photo to 64 px and keep it for the Wall (about 3 KB)
  function makeAvatar() {
    var me = st.me;
    if (!me || !me.canPost || me.hasAvatar || me.avatarLocked || !me.photo || store("w-av-" + me.key)) return;
    store("w-av-" + me.key, "1"); // try once per visit
    fetch(me.photo).then(function (r) { return r.ok ? r.blob() : Promise.reject(); }).then(function (blob) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement("canvas"); c.width = 64; c.height = 64;
          var s = Math.min(img.width, img.height), ctx = c.getContext("2d");
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 64, 64);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) {
            if (!b || b.type !== "image/webp" || b.size > 8000) return;
            api("/api/wall/avatar", { method: "PUT", blob: b }).then(function () { me.hasAvatar = true; }, function () {});
          }, "image/webp", 0.8);
        } catch (e) {}
      };
      img.src = url;
    }).catch(function () {});
  }

  /* ---------- small widgets ---------- */
  function openMenu(btn, items) {
    var old = document.getElementById("w-menu"); if (old) old.parentNode.removeChild(old);
    items = items.filter(function (x) { return x; });
    if (!items.length) return;
    var r = btn.getBoundingClientRect();
    var menu = h("div", { id: "w-menu", class: "w-menu", role: "menu" });
    items.forEach(function (it) {
      menu.appendChild(h("button", { class: "w-mi" + (it.bad ? " w-bad" : ""), type: "button", role: "menuitem", text: it.label, onclick: function () { close(); it.fn(); } }));
    });
    document.body.appendChild(menu);
    menu.style.top = Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8) + "px";
    menu.style.left = Math.max(8, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)) + "px";
    function close() { if (menu.parentNode) menu.parentNode.removeChild(menu); document.removeEventListener("click", away, true); document.removeEventListener("keydown", key); window.removeEventListener("scroll", close, true); }
    function away(e) { if (!menu.contains(e.target)) { close(); if (btn.contains(e.target)) e.stopPropagation(); } }
    function key(e) { if (e.key === "Escape") close(); }
    setTimeout(function () { document.addEventListener("click", away, true); document.addEventListener("keydown", key); window.addEventListener("scroll", close, true); }, 0);
  }
  function votePill(item, kind) {
    var up = h("button", { class: "w-vb", type: "button", "aria-label": "Upvote" }, svg(ICON.up, 18));
    var dn = h("button", { class: "w-vb", type: "button", "aria-label": "Downvote" }, svg(ICON.down, 18));
    var sc = h("span", { class: "w-sc" });
    var pill = h("span", { class: "w-vote" }, up, sc, dn);
    function paint() {
      sc.textContent = String(item.score);
      pill.className = "w-vote" + (item.myVote === 1 ? " w-up" : item.myVote === -1 ? " w-dn" : "");
      up.setAttribute("aria-pressed", item.myVote === 1 ? "true" : "false"); dn.setAttribute("aria-pressed", item.myVote === -1 ? "true" : "false");
    }
    function cast(v) {
      if (!allowed()) return;
      var old = item.myVote, oldScore = item.score, nv = old === v ? 0 : v;
      item.score += nv - old; item.myVote = nv; paint(); // shown at once, then confirmed by the server
      api("/api/wall/vote", { method: "POST", json: { kind: kind, id: item.id, v: nv } }).then(function (r) { item.score = r.score; paint(); },
        function (e) { item.score = oldScore; item.myVote = old; paint(); toast(e.message, true); });
    }
    up.addEventListener("click", function (e) { e.stopPropagation(); cast(1); });
    dn.addEventListener("click", function (e) { e.stopPropagation(); cast(-1); });
    paint();
    return pill;
  }
  function authorLine(a, created, edited, extra, size) {
    size = size || 32;
    var when = h("span", { class: "w-muted w-time", text: "\u2022 " + ago(created) + (edited ? " (edited)" : "") });
    if (!a) return h("div", { class: "w-meta" }, avatar(null, size), h("div", { class: "w-id" }, h("div", { class: "w-l1" }, extra || null, when)));
    var l2 = (a.batch || a.badge) ? h("div", { class: "w-l2" },
      a.batch ? h("span", { class: "w-bt", text: "Batch " + a.batch }) : null,
      a.batch && a.badge ? h("span", { class: "w-dot", text: "\u2022" }) : null,
      a.badge ? h("span", { class: "w-chip" + (a.badge === "Admin" ? " w-admin" : " w-modc"), text: a.badge }) : null) : null;
    return h("div", { class: "w-meta" },
      h("a", { class: "w-au", href: userHref(a.key), onclick: function (e) { e.stopPropagation(); } }, avatar(a, size)),
      h("div", { class: "w-id" },
        h("div", { class: "w-l1" },
          h("a", { class: "w-nm", href: userHref(a.key), onclick: function (e) { e.stopPropagation(); } }, h("b", { text: a.name })),
          extra || null, when),
        l2));
  }
  function modCall(kind, id, action, done) {
    api("/api/wall/mod/" + kind + "/" + id, { method: "POST", json: { action: action } }).then(function () { toast("Done."); done(); }, function (e) { toast(e.message, true); });
  }
  function report(kind, id) {
    if (!allowed()) return;
    var why = window.prompt("Why are you reporting this? (optional)");
    if (why === null) return;
    api("/api/wall/report", { method: "POST", json: { kind: kind, id: id, reason: why } }).then(function () { toast("Reported. Thank you."); }, function (e) { toast(e.message, true); });
  }
  // the "..." menu of a post or reply
  function itemMenu(item, kind, hooks) {
    var items = [];
    if (item.mine && item.canEdit) items.push({ label: "Edit", fn: hooks.edit });
    if (item.mine) items.push({ label: "Delete", bad: true, fn: function () { if (window.confirm("Delete this " + kind + "?")) hooks.del(); } });
    if (!item.mine && st.user) items.push({ label: "Report", fn: function () { report(kind, item.id); } });
    if (st.me && st.me.mod) {
      items.push(item.status === "review" ? { label: "Unhide", fn: function () { modCall(kind, item.id, "unhide", hooks.refresh); } } : { label: "Hide (under review)", fn: function () { modCall(kind, item.id, "hide", hooks.refresh); } });
      items.push({ label: "Remove from Wall", bad: true, fn: function () { if (window.confirm("Remove this " + kind + " from the Wall? The author is told it was removed by Moderation.")) modCall(kind, item.id, "remove", hooks.refresh); } });
    }
    var b = h("button", { class: "w-ib", type: "button", "aria-label": "More", "aria-haspopup": "menu" }, svg(ICON.more, 20));
    b.addEventListener("click", function (e) { e.stopPropagation(); openMenu(b, items); });
    return items.length ? b : null;
  }
  function shareLink(id) {
    var link = location.href.split("#")[0] + "#p=" + id;
    function fallback() { window.prompt("Copy this link", link); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(function () { toast("Link copied."); }, fallback); else fallback();
  }
  function counter(box, max) {
    var c = h("span", { class: "w-count" });
    function upd() { c.textContent = box.value.length + "/" + max; }
    box.addEventListener("input", upd); upd();
    return c;
  }

  /* ---------- images (admins and moderators): shrunk in the browser first ---------- */
  function shrink(file, done, fail) {
    var fr = new FileReader();
    fr.onerror = function () { fail("Could not read that picture"); };
    fr.onload = function () {
      var img = new Image();
      img.onerror = function () { fail("That file is not a picture"); };
      img.onload = function () {
        var side = 1200, q = 0.8, tries = 0;
        (function go() {
          var sc = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement("canvas");
          c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          function out(b) {
            if (!b) return fail("Could not shrink that picture");
            if (b.size > 230000 && tries++ < 6) { q = Math.max(0.4, q - 0.12); side = Math.round(side * 0.85); return go(); }
            if (b.size > 290000) return fail("That picture is too large");
            var r2 = new FileReader(); r2.onload = function () { done(r2.result); }; r2.readAsDataURL(b);
          }
          c.toBlob(function (b) { if (b && b.type !== "image/webp") c.toBlob(out, "image/jpeg", q); else out(b); }, "image/webp", q);
        })();
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  /* ---------- composer (new post) ---------- */
  function composer(onPosted) {
    if (!st.user) return h("div", { class: "w-bar" }, h("span", { text: "Sign in to post, reply and vote." }), h("a", { class: "w-btn w-pri", href: loginUrl(), text: "Sign in" }));
    if (st.me && !st.me.canPost) return h("div", { class: "w-bar w-muted", text: st.me.reason });
    var wrap = h("div", { class: "w-compose" });
    var bar = h("button", { class: "w-cbar", type: "button", text: "Create a post" });
    function open() {
      clear(wrap);
      var title = h("input", { class: "w-in", type: "text", maxlength: "120", placeholder: "Title", "aria-label": "Title" });
      var body = h("textarea", { class: "w-in w-ta", maxlength: "1000", rows: "5", placeholder: "Text (optional)", "aria-label": "Text" });
      var err = h("p", { class: "w-err", hidden: true });
      var image = null, pic = h("div", { class: "w-pic", hidden: true }), file = null;
      if (st.me && st.me.canImage) {
        file = h("input", { type: "file", accept: "image/*", class: "w-file", "aria-label": "Add a picture" });
        file.addEventListener("change", function () {
          if (!file.files[0]) return;
          shrink(file.files[0], function (data) { image = data; clear(pic); pic.hidden = false; add(pic, [h("img", { src: data, alt: "Picture to post" }), h("button", { class: "w-link", type: "button", text: "Remove picture", onclick: function () { image = null; pic.hidden = true; file.value = ""; } })]); },
            function (m) { err.textContent = m; err.hidden = false; });
        });
      }
      var send = h("button", { class: "w-btn w-pri", type: "button", text: "Post" });
      send.addEventListener("click", function () {
        if (title.value.replace(/\s/g, "").length < 3) { err.textContent = "Write a title (at least 3 characters)."; err.hidden = false; return; }
        send.disabled = true; err.hidden = true;
        api("/api/wall/posts", { method: "POST", json: { title: title.value, body: body.value, image: image } }).then(function () { onPosted(); toast("Posted."); },
          function (e) { send.disabled = false; err.textContent = e.message; err.hidden = false; });
      });
      add(wrap, h("div", { class: "w-form" }, title, body, h("div", { class: "w-row" }, counter(body, 1000)), file ? h("div", { class: "w-row" }, h("label", { class: "w-filebtn" }, svg(ICON.image, 18), " Add a picture", file)) : null, pic, err,
        h("div", { class: "w-row w-end" }, h("button", { class: "w-btn", type: "button", text: "Cancel", onclick: function () { clear(wrap); wrap.appendChild(bar); } }), send)));
      title.focus();
    }
    bar.addEventListener("click", open);
    wrap.appendChild(bar);
    return wrap;
  }

  /* ---------- a post card (feed and person pages) ---------- */
  function postCard(p) {
    if (p.hidden) return h("article", { class: "w-card w-hid" }, h("p", { class: "w-muted", text: "Post under Review" }));
    var open = function () { location.hash = "#p=" + p.id; };
    var card = h("article", { class: "w-card w-click", tabindex: "0" });
    card.addEventListener("click", function (e) { if (!/^(A|BUTTON|INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.target.closest("a,button")) open(); });
    card.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target === card) open(); });
    var more = itemMenu(p, "post", {
      edit: function () { st.edit = p.id; open(); },
      del: function () { api("/api/wall/posts/" + p.id, { method: "DELETE" }).then(function () { toast("Deleted."); st.feed = freshFeed(); route(); }, function (e) { toast(e.message, true); }); },
      refresh: function () { st.feed = freshFeed(); route(); }
    });
    add(card, [
      h("div", { class: "w-top" }, authorLine(p.author, p.created_at, p.edited, p.status === "review" ? h("span", { class: "w-chip w-rev", text: "Under review" }) : null)),
      h("h2", { class: "w-title", text: p.title }),
      p.body ? h("p", { class: "w-body w-clamp", text: p.body }) : null,
      p.image && p.status !== "review" ? h("img", { class: "w-img", src: p.image, alt: "", loading: "lazy" }) : null,
      h("div", { class: "w-acts" }, votePill(p, "post"),
        h("a", { class: "w-pill", href: "#p=" + p.id, "aria-label": p.replies + " replies" }, svg(ICON.chat, 18), h("span", { text: String(p.replies) })),
        h("button", { class: "w-pill", type: "button", "aria-label": "Share", onclick: function (e) { e.stopPropagation(); shareLink(p.id); } }, svg(ICON.share, 18)), more)
    ]);
    return card;
  }

  /* ---------- paging: 10 at a time, the next ones load when the end comes into view ---------- */
  function pager(list, foot, state, base, onFirst) {
    var obs = null;
    function more() {
      if (state.loading || state.done) return;
      state.loading = true; foot.textContent = "Loading...";
      api(base + (state.next ? "?before=" + state.next : "")).then(function (r) {
        state.loading = false; state.started = true;
        if (!state.posts.length && onFirst) onFirst(r);
        (r.posts || []).forEach(function (p) { state.posts.push(p); list.appendChild(postCard(p)); });
        state.next = r.next || null; state.done = !r.next; paintFoot();
      }, function (e) { state.loading = false; clear(foot); add(foot, [h("p", { class: "w-err", text: e.message }), h("button", { class: "w-btn", type: "button", text: "Try again", onclick: more })]); });
    }
    function paintFoot() {
      clear(foot);
      if (!state.done) { add(foot, h("button", { class: "w-btn", type: "button", text: "Load more", onclick: more })); return; }
      foot.appendChild(h("p", { class: "w-muted w-center", text: state.posts.length ? "You are all caught up." : "No posts yet." }));
    }
    state.posts.forEach(function (p) { list.appendChild(postCard(p)); }); // coming back: draw what was loaded already
    if (state.started) paintFoot();
    if ("IntersectionObserver" in window) {
      obs = new IntersectionObserver(function (en) { if (en[0].isIntersecting) more(); }, { rootMargin: "500px" });
      obs.observe(foot); view.cleanup = function () { obs.disconnect(); };
    }
    if (!state.started || (!state.done && !state.loading && state.posts.length === 0)) more();
  }

  /* ---------- screens ---------- */
  var view = { cleanup: null };
  function mount(node, keepScroll) {
    if (view.cleanup) { view.cleanup(); view.cleanup = null; }
    clear(root); root.appendChild(node);
    if (!keepScroll) window.scrollTo(0, 0);
  }
  function topBar(title, back, right) {
    return h("div", { class: "w-head" },
      back ? h("button", { class: "w-ib", type: "button", "aria-label": "Back", onclick: function () { if (st.idx > 0) history.back(); else location.hash = ""; } }, svg(ICON.back, 22)) : null,
      h("h1", { text: title }), h("span", { class: "w-grow" }), right || null);
  }
  function showFeed() {
    var list = h("div", { class: "w-list" }), foot = h("div", { class: "w-foot" });
    var right = st.me && st.me.mod ? h("a", { class: "w-btn", href: "#mod", text: "Moderation" }) : null;
    var wrap = h("div", { class: "w-wrap" }, topBar("Wall", false, right), composer(function () { st.feed = freshFeed(); route(); }), list, foot);
    mount(wrap, true);
    pager(list, foot, st.feed, "/api/wall/posts");
    if (st.scroll) { var y = st.scroll; st.scroll = 0; setTimeout(function () { window.scrollTo(0, y); }, 0); } else window.scrollTo(0, 0);
  }

  function editBox(initial, withTitle, onSave, onCancel, limit) {
    var title = withTitle ? h("input", { class: "w-in", type: "text", maxlength: "120", value: initial.title, "aria-label": "Title" }) : null;
    var box = h("textarea", { class: "w-in w-ta", rows: withTitle ? "5" : "3", maxlength: String(limit), "aria-label": "Text" });
    box.value = initial.body || "";
    var err = h("p", { class: "w-err", hidden: true }), save = h("button", { class: "w-btn w-pri", type: "button", text: "Save" });
    save.addEventListener("click", function () { save.disabled = true; onSave(title ? title.value : "", box.value, function (m) { save.disabled = false; err.textContent = m; err.hidden = false; }); });
    return h("div", { class: "w-form" }, title, box, h("div", { class: "w-row" }, counter(box, limit)), err, h("div", { class: "w-row w-end" }, h("button", { class: "w-btn", type: "button", text: "Cancel", onclick: onCancel }), save));
  }

  function showPost(id) {
    var cm = id === null ? CM : null; // comments of a blog post: no top bar and no post card
    var wrap = h("div", { class: cm ? "w-cwrap" : "w-wrap" }, cm ? null : topBar("Post", true)), body = h("div", null, h("p", { class: "w-muted w-center", text: "Loading..." }));
    wrap.appendChild(body); mount(wrap, !!cm);
    var data = null;
    function load(keep) {
      api(cm ? "/api/wall/thread?key=" + encodeURIComponent(cm.key) + "&sort=" + st.sort : "/api/wall/posts/" + id + "?sort=" + st.sort).then(function (r) { data = r; draw(keep); }, function (e) { clear(body); add(body, h("p", { class: "w-err w-center", text: e.message === "This post is not on the Wall" ? "This post is not on the Wall." : e.message })); });
    }
    function reloadKeep() { var y = window.scrollY; load(y); }
    function draw(keepY) {
      var p = data.post; clear(body);
      if (cm) { // comments: a heading, the box, the sort menu and the replies
        add(body, [h("h3", { class: "w-chead", text: (p.replies || 0) + ((p.replies || 0) === 1 ? " comment" : " comments") }), replyBar(p), sortBar(), repliesList()]);
        if (keepY) window.scrollTo(0, keepY);
        return;
      }
      var editing = st.edit === p.id && p.canEdit;
      var more = itemMenu(p, "post", {
        edit: function () { st.edit = p.id; draw(); },
        del: function () { api("/api/wall/posts/" + p.id, { method: "DELETE" }).then(function () { toast("Deleted."); st.feed = freshFeed(); location.hash = ""; }, function (e) { toast(e.message, true); }); },
        refresh: function () { st.feed = freshFeed(); reloadKeep(); }
      });
      if (p.hidden) { add(body, h("article", { class: "w-card w-hid" }, h("p", { class: "w-muted", text: "Post under Review" }))); return; }
      var card = h("article", { class: "w-card w-full" });
      add(card, h("div", { class: "w-top" }, authorLine(p.author, p.created_at, p.edited, p.status === "review" ? h("span", { class: "w-chip w-rev", text: "Under review (" + (p.reports || 0) + " reports)" }) : null)));
      if (editing) {
        add(card, editBox({ title: p.title, body: p.body }, true, function (t, b, fail) {
          api("/api/wall/posts/" + p.id, { method: "PUT", json: { title: t, body: b } }).then(function () { st.edit = null; st.feed = freshFeed(); reloadKeep(); }, function (e) { fail(e.message); });
        }, function () { st.edit = null; draw(); }, 1000));
      } else {
        add(card, [h("h2", { class: "w-title", text: p.title }), p.body ? h("p", { class: "w-body", text: p.body }) : null,
          p.image ? h("img", { class: "w-img", src: p.image, alt: "" }) : null]);
        if (p.status === "review" && p.image) { // moderators: the picture is only sent to them while the post is under review
          var shown = card.querySelector(".w-img"); if (shown) { shown.parentNode.removeChild(shown); }
          add(card, h("button", { class: "w-btn", type: "button", text: "Show picture", onclick: function (e) { var b = e.target; api("/api/wall/image/" + p.id, { asBlob: true }).then(function (bl) { b.parentNode.replaceChild(h("img", { class: "w-img", src: URL.createObjectURL(bl), alt: "" }), b); }, function (er) { toast(er.message, true); }); } }));
        }
      }
      add(card, h("div", { class: "w-acts" }, votePill(p, "post"), h("span", { class: "w-pill" }, svg(ICON.chat, 18), h("span", { text: String(p.replies) })),
        h("button", { class: "w-pill", type: "button", "aria-label": "Share", onclick: function () { shareLink(p.id); } }, svg(ICON.share, 18)), more));
      add(body, card);
      add(body, [replyBar(p), sortBar(), repliesList()]);
      if (keepY) window.scrollTo(0, keepY);
    }
    function sortBar() {
      var sel = h("select", { class: "w-sel", "aria-label": "Sort replies" }, h("option", { value: "best", text: "Best" }), h("option", { value: "new", text: "New" }));
      sel.value = st.sort; sel.addEventListener("change", function () { st.sort = sel.value; load(); });
      return h("div", { class: "w-sort" }, h("span", { class: "w-muted", text: "Sort by:" }), sel);
    }
    function replyBox(parentId, onDone, onCancel) {
      var box = h("textarea", { class: "w-in w-ta", rows: "3", maxlength: "500", placeholder: "Write a reply", "aria-label": "Reply" });
      var err = h("p", { class: "w-err", hidden: true }), send = h("button", { class: "w-btn w-pri", type: "button", text: "Reply" });
      send.addEventListener("click", function () {
        if (!box.value.trim()) { err.textContent = "Write something first."; err.hidden = false; return; }
        send.disabled = true; err.hidden = true;
        (cm ? api("/api/wall/thread/reply", { method: "POST", json: { key: cm.key, title: cm.title, url: cm.url, body: box.value, parent_id: parentId } })
          : api("/api/wall/posts/" + id + "/replies", { method: "POST", json: { body: box.value, parent_id: parentId } })).then(function () { onDone(); }, function (e) { send.disabled = false; err.textContent = e.message; err.hidden = false; });
      });
      var f = h("div", { class: "w-form" }, box, h("div", { class: "w-row" }, counter(box, 500)), err, h("div", { class: "w-row w-end" }, onCancel ? h("button", { class: "w-btn", type: "button", text: "Cancel", onclick: onCancel }) : null, send));
      setTimeout(function () { box.focus(); }, 0);
      return f;
    }
    function replyBar(p) {
      if (p.status === "review") return h("div", { class: "w-bar w-muted", text: "Replies are closed while this post is under review." });
      if (!st.user) return h("div", { class: "w-bar" }, h("span", { text: "Sign in to reply." }), h("a", { class: "w-btn w-pri", href: loginUrl(), text: "Sign in" }));
      if (st.me && !st.me.canPost) return h("div", { class: "w-bar w-muted", text: st.me.reason });
      var wrap = h("div", { class: "w-compose" }), bar = h("button", { class: "w-cbar", type: "button", text: "Join the conversation" });
      bar.addEventListener("click", function () { clear(wrap); wrap.appendChild(replyBox(null, function () { toast("Replied."); reloadKeep(); }, function () { clear(wrap); wrap.appendChild(bar); })); });
      wrap.appendChild(bar); return wrap;
    }
    var AV = 28, IND = 28, CAP = 4, PAD = 6; // reply avatar, indent per level, deepest drawn level, row top padding
    function repliesList() {
      var box = h("div", { class: "w-reps" }), list = data.replies, skipDepth = -1, rows = [];
      if (!list.length) return h("p", { class: "w-muted w-center", text: "No replies yet." });
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (skipDepth >= 0) { if (r.depth > skipDepth) continue; skipDepth = -1; }
        rows.push(r);
        if (st.collapsed[r.id]) skipDepth = r.depth;
        else if (r.depth >= 4 && r.kids > 0 && !st.deep[r.id]) { rows.push({ more: r }); skipDepth = r.depth; }
      }
      var n = rows.length, ds = rows.map(function (x) { return x.more ? x.more.depth + 1 : x.depth; }), later = [], last = [];
      for (var a = 0; a < n; a++) { later[a] = false; for (var j = a + 1; j < n; j++) { if (ds[j] < ds[a]) break; if (ds[j] === ds[a]) { later[a] = true; break; } } }
      rows.forEach(function (x, k) {
        var d = ds[k], vd = Math.min(d, CAP), cols = [];
        last[d] = later[k];
        for (var c = 0; c < vd - 1; c++) cols.push(!!last[c + 1]); // does the line of that ancestor column carry on past this row?
        var g = { vd: vd, cols: cols, later: later[k], kid: k + 1 < n && ds[k + 1] > d };
        box.appendChild(x.more ? deepLink(x.more, g) : replyRow(x, g));
      });
      return box;
    }
    function guides(row, g, tap) { // reddit style flow lines: ancestor lines, an elbow into this reply, and a line down to its own replies
      function put(cls, col, css) { row.appendChild(h("span", { class: "w-g " + cls, style: "left:" + (col * IND + IND / 2 - 1) + "px;" + (css || "") })); }
      g.cols.forEach(function (on, c) { if (on) put("w-gv", c); });
      if (g.vd > 0) { put("w-ge", g.vd - 1, "width:" + (IND / 2 + 1) + "px;height:" + (PAD + AV / 2) + "px;"); if (g.later) put("w-gv", g.vd - 1); }
      if (g.kid && tap) row.appendChild(h("button", { class: "w-g w-lh", type: "button", "aria-label": "Collapse thread", style: "left:" + (g.vd * IND) + "px;top:" + (PAD + AV + 2) + "px;", onclick: tap }));
      else if (g.kid) put("w-gs", g.vd, "top:" + (PAD + AV + 2) + "px;");
    }
    function deepLink(r, g) {
      var row = h("div", { class: "w-rep", style: "padding-left:" + (g.vd * IND) + "px" });
      guides(row, g);
      row.appendChild(h("button", { class: "w-link w-more", type: "button", text: "Continue this thread (" + r.kids + " more)", onclick: function () { st.deep[r.id] = true; draw(window.scrollY); } }));
      return row;
    }
    function replyRow(r, g) {
      var row = h("div", { class: "w-rep", style: "padding-left:" + (g.vd * IND) + "px" });
      var inner = h("div", { class: "w-repin" });
      var collapsed = !!st.collapsed[r.id];
      var flip = function () { st.collapsed[r.id] = !collapsed; draw(window.scrollY); };
      var tog = h("button", { class: "w-ib w-tg", type: "button", "aria-label": collapsed ? "Expand" : "Collapse", onclick: flip }, svg(collapsed ? ICON.plus : ICON.minus, 18));
      if (collapsed) { tog.className = "w-ib w-tg w-tgc"; tog.style.cssText = "left:" + (g.vd * IND) + "px;top:" + (PAD + AV + 1) + "px;"; }
      guides(row, g, collapsed ? null : flip);
      if (r.state === "deleted" || r.state === "review") {
        add(inner, h("div", { class: "w-top w-gone" }, h("span", { class: "w-muted", text: r.state === "deleted" ? "[deleted]" : "Comment under review" })));
        row.appendChild(inner); return row;
      }
      var m = itemMenu(r, "reply", {
        edit: function () { st.edit = r.id; draw(window.scrollY); },
        del: function () { api("/api/wall/replies/" + r.id, { method: "DELETE" }).then(function () { toast("Deleted."); reloadKeep(); }, function (e) { toast(e.message, true); }); },
        refresh: reloadKeep
      });
      add(inner, h("div", { class: "w-top" }, authorLine(r.author, r.created_at, r.edited, r.op ? h("span", { class: "w-chip w-opc", text: "OP" }) : null, AV)));
      if (collapsed) { inner.style.minHeight = (AV + 1 + 28) + "px"; row.appendChild(tog); row.appendChild(inner); return row; }
      if (st.edit === r.id && r.canEdit) {
        add(inner, editBox({ body: r.body }, false, function (t, b, fail) { api("/api/wall/replies/" + r.id, { method: "PUT", json: { body: b } }).then(function () { st.edit = null; reloadKeep(); }, function (e) { fail(e.message); }); }, function () { st.edit = null; draw(window.scrollY); }, 500));
      } else add(inner, h("p", { class: "w-body", text: r.body }));
      var slot = h("div", { class: "w-slot" });
      add(inner, h("div", { class: "w-acts" }, tog, votePill(r, "reply"), data.post.status === "ok" ? h("button", { class: "w-pill w-rp", type: "button", onclick: function () {
        if (!allowed()) return;
        if (slot.firstChild) { clear(slot); return; }
        slot.appendChild(replyBox(r.id, function () { toast("Replied."); reloadKeep(); }, function () { clear(slot); }));
      } }, svg(ICON.chat, 18), h("span", { text: "Reply" })) : null, m), slot);
      row.appendChild(inner); return row;
    }
    load();
  }

  function showUser(key) {
    var wrap = h("div", { class: "w-wrap" }, topBar("Profile", true)), list = h("div", { class: "w-list" }), foot = h("div", { class: "w-foot" }), box = h("div");
    wrap.appendChild(box); wrap.appendChild(list); wrap.appendChild(foot); mount(wrap);
    var state = freshFeed();
    pager(list, foot, state, "/api/wall/user/" + encodeURIComponent(key), function (r) {
      var u = r.user, link = u.hasProfile && u.batch ? "/" + u.batch + "#" + (Auth.nameKey ? Auth.nameKey(u.name) : u.name.replace(/ /g, "_")) : null;
      var head = h("div", { class: "w-card w-uhead" }, avatar({ key: u.key, avatar: u.avatar }, 64),
        h("div", { class: "w-ubox" }, h("h2", { class: "w-title", text: u.name }),
          h("p", { class: "w-muted", text: [u.batch ? "Batch " + u.batch : "", u.house ? u.house + " House" : ""].filter(Boolean).join(" \u2022 ") }),
          u.badge ? h("span", { class: "w-chip " + (u.badge === "Admin" ? "w-admin" : "w-modc"), text: u.badge }) : null,
          link ? h("p", null, h("a", { class: "w-link", href: link, text: "View alumni profile" })) : null));
      if (st.me && st.me.mod) {
        add(head, h("div", { class: "w-row" }, h("button", { class: "w-btn", type: "button", text: "Reset picture", onclick: function () { api("/api/wall/mod/avatar/" + encodeURIComponent(u.key), { method: "DELETE" }).then(function () { toast("Picture reset."); }, function (e) { toast(e.message, true); }); } }),
          h("button", { class: "w-btn", type: "button", text: "Allow picture again", onclick: function () { api("/api/wall/mod/avatar/" + encodeURIComponent(u.key), { method: "POST" }).then(function () { toast("Allowed."); }, function (e) { toast(e.message, true); }); } })));
      }
      add(box, head);
      (r.notices || []).forEach(function (n) { // only the author is sent these
        var note = h("div", { class: "w-note" }, h("p", { text: "Your Post has been removed by Moderation for violating community rules." }), h("p", { class: "w-muted", text: "\u201c" + n.title + "\u201d" }));
        add(note, h("button", { class: "w-btn", type: "button", text: "Dismiss", onclick: function () { api("/api/wall/notice/" + n.id, { method: "POST" }).then(function () { note.parentNode.removeChild(note); }, function (e) { toast(e.message, true); }); } }));
        add(box, note);
      });
    });
  }

  function showMod() {
    if (!st.me || !st.me.mod) { mount(h("div", { class: "w-wrap" }, topBar("Moderation", true), h("p", { class: "w-err w-center", text: "Moderators only." }))); return; }
    var removed = false, list = h("div", { class: "w-list" });
    var tabs = h("div", { class: "w-tabs" });
    mount(h("div", { class: "w-wrap" }, topBar("Moderation", true), tabs, list));
    function load() {
      clear(tabs);
      add(tabs, [h("button", { class: "w-btn" + (!removed ? " w-pri" : ""), type: "button", text: "Reported", onclick: function () { removed = false; load(); } }), h("button", { class: "w-btn" + (removed ? " w-pri" : ""), type: "button", text: "Removed", onclick: function () { removed = true; load(); } })]);
      clear(list); add(list, h("p", { class: "w-muted w-center", text: "Loading..." }));
      api("/api/wall/mod/queue" + (removed ? "?show=removed" : "")).then(function (r) {
        clear(list);
        var items = r.posts.concat(r.replies);
        if (!items.length) return add(list, h("p", { class: "w-muted w-center", text: removed ? "Nothing removed." : "Nothing reported." }));
        items.forEach(function (x) {
          var acts = h("div", { class: "w-row" });
          if (removed) add(acts, h("button", { class: "w-btn w-pri", type: "button", text: "Restore", onclick: function () { modCall(x.kind, x.id, "restore", load); } }));
          else add(acts, [x.status === "review" ? h("button", { class: "w-btn w-pri", type: "button", text: "Unhide", onclick: function () { modCall(x.kind, x.id, "unhide", load); } }) : h("button", { class: "w-btn", type: "button", text: "Hide", onclick: function () { modCall(x.kind, x.id, "hide", load); } }),
            h("button", { class: "w-btn", type: "button", text: "Remove", onclick: function () { if (window.confirm("Remove from the Wall?")) modCall(x.kind, x.id, "remove", load); } })]);
          var pid = x.kind === "post" ? x.id : x.post_id;
          add(list, h("article", { class: "w-card" },
            h("div", { class: "w-top" }, authorLine(x.author, x.created_at, false, h("span", { class: "w-chip w-rev", text: x.kind === "post" ? "Post" : "Reply" }))),
            x.title ? h("h2", { class: "w-title", text: x.title }) : null, x.post_title ? h("p", { class: "w-muted", text: "On: " + x.post_title }) : null, x.body ? h("p", { class: "w-body", text: x.body }) : null,
            x.image ? h("p", { class: "w-muted", text: "Has a picture (open the post to see it)." }) : null,
            h("p", { class: "w-muted", text: x.reports + " report" + (x.reports === 1 ? "" : "s") + (x.status === "review" ? " \u2022 hidden from everyone" : "") }),
            x.reasons.length ? h("ul", { class: "w-reasons" }, x.reasons.map(function (t) { return h("li", { text: t }); })) : null,
            acts, removed ? null : h("p", null, h("a", { class: "w-link", href: x.post_url ? x.post_url + "#jnv-comments" : "#p=" + pid, text: x.post_url ? "Open the blog post" : "Open the post" }))));
        });
      }, function (e) { clear(list); add(list, h("p", { class: "w-err w-center", text: e.message })); });
    }
    load();
  }

  /* ---------- routing ---------- */
  // each screen opened by a link gets a number in the history, so the Back arrow of the page can use the real Back button when there is one
  function stamp() {
    var hs = null; try { hs = history.state; } catch (e) {}
    if (hs && typeof hs.w === "number") st.idx = hs.w;
    else { st.idx = st.idx === undefined ? 0 : st.idx + 1; try { history.replaceState({ w: st.idx }, ""); } catch (e) {} }
  }
  function route() {
    stamp();
    var hash = location.hash || "", m;
    if (/^#p=([0-9a-f]{16})$/.test(hash)) { st.view = "post"; return showPost(hash.slice(3)); }
    if ((m = hash.match(/^#u=([A-Za-z0-9_-]{1,40})$/))) { st.view = "user"; return showUser(m[1]); }
    if (hash === "#mod") { st.view = "mod"; return showMod(); }
    st.view = "feed"; showFeed();
  }
  if (!CM) window.addEventListener("hashchange", function () {
    if (st.view === "feed") st.scroll = window.scrollY || 0; // remember the feed's place
    if (!/^#p=/.test(location.hash)) st.edit = null;
    route();
  });

  function loadMe() {
    st.me = null;
    if (!st.user) return Promise.resolve();
    return api("/api/wall/me").then(function (m) { st.me = m; makeAvatar(); }, function () { st.me = null; });
  }
  function start() {
    root.className = CM ? "jnv-wall jnv-comments" : "jnv-wall";
    mount(h("p", { class: "w-muted w-center", text: "Loading..." }), !!CM);
    var go = CM ? function () { showPost(null); } : route;
    Auth.ready(function (u) {
      st.user = u;
      loadMe().then(go);
      Auth.onChange(function (nu) { st.user = nu; st.feed = freshFeed(); loadMe().then(go); }); // signed in or out here or in another tab
    });
  }
  var tries = 0;
  (function wait() {
    if (window.JNVAuth) { Auth = window.JNVAuth; return start(); }
    if (tries++ > 50) { root.textContent = CM ? "Comments could not start (sign-in script missing)." : "The Wall could not start (sign-in script missing)."; return; }
    setTimeout(wait, 100);
  })();
})();
