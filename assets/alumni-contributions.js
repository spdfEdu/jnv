/* JNV MSD alumni donations: the page of the alumni meet team (admins, owners and core members).
   Top: a summary table. Then "+ CONTRIBUTION" and "+ EXPENSE". Then the views: Fund (all) | Donations | Expenses | Audit.
   Needs signin.js (window.JNVAuth): the sign-in and the API address come from there, so nothing is set up on this page.
   The server checks the role on every call: admins and core members add and change entries, only admins delete. */
(function () {
  "use strict";
  var root = document.getElementById("jnv-donations");
  if (!root) return;

  /* ======================================================================================================
     ROUGH ESTIMATES (rupees per person). These are only estimates: change the price here when the real cost is known.
     The "T-shirts required" row = people who want a T-shirt x the T-shirt price.
     The "Breakfast required" row = (donors who will eat breakfast + the people coming with them) x the breakfast price. */
  var PRICE = { tshirt: 350, breakfast: 60 };
  /* ====================================================================================================== */

  /* ======================================================================================================
     T-SHIRT "PAID" RULE (used by the T-shirt tab). A person shows "Yes" when their contribution is at least the minimum for their batch:
       batch 2024 or newer  -> recentMin (Rs 350)      batch 2023 or older -> olderMin (Rs 500)
     Below that the box stays blank. An admin or core member can also mark someone as paid by hand (Edit). Change the numbers here. */
  var TSHIRT_PAID = { recentFrom: 2024, recentMin: 350, olderMin: 500 };
  /* T-shirt entries added AFTER this moment go in a separate "add-on" table (the main table keeps the earlier ones). India time, 4:00 PM on 8 Nov 2026. */
  var TSHIRT_ADDON_FROM = "2026-11-08T16:00:00+05:30";
  var FIRST_BATCH = 2010; // batch 1 passed Class XII in 2010 (so 2018 is the 9th batch): used for labels like "9th-2018"
  /* ====================================================================================================== */

  var SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];
  var PAGE = 50; // rows shown at a time in a list
  var Auth = null;
  var st = { isAdmin: false, tab: "fund", donations: [], totals: {}, fund: { totalFund: 0, totalExpenses: 0, remainingFund: 0, contributors: 0, transactions: [] }, audit: [], form: null, flash: "", q: "", showN: PAGE, meet: null, meetErr: "" };
  var box = {}; // the four parts of the page

  /* ---------- small helpers ---------- */
  function addOne(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (c instanceof Array) { for (var i = 0; i < c.length; i++) addOne(el, c[i]); return; }
    el.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
  }
  function add(el) { for (var i = 1; i < arguments.length; i++) addOne(el, arguments[i]); } // add(parent, child, [children], ...)
  // h("div", { class: "x", text: "safe text", onclick: fn }, child, child): text is always added as text, never as HTML
  function h(tag, a) {
    var el = document.createElement(tag);
    a = a || {};
    for (var k in a) {
      if (!a.hasOwnProperty(k)) continue;
      var v = a[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "text") el.textContent = v;
      else if (k === "class") el.className = v;
      else if (k === "value") el.value = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (var i = 2; i < arguments.length; i++) addOne(el, arguments[i]);
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  var inr = null;
  function money(n) {
    try { inr = inr || new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }); return inr.format(Number(n || 0)); } catch (e) { return "\u20b9" + Number(n || 0).toFixed(2); }
  }
  function today() { var d = new Date(), p = function (x) { return (x < 10 ? "0" : "") + x; }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
  function when(ts) { try { return new Date(ts * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (e) { return String(ts); } }
  function realMail(e) { return e && !/@jnvmsd\.invalid$/i.test(e) ? e : ""; } // a placeholder (no Gmail) is never shown
  function loginUrl() { return (Auth && Auth.config && Auth.config.login) || "/p/login.html"; }
  function api(path, opts) { return Auth.api(path, opts); }
  function say(el, msg, kind) { el.textContent = msg || ""; el.className = "dn-status" + (kind === "ok" ? " dn-okk" : kind === "bad" ? " dn-bad" : ""); }
  function goTo(el) { try { el.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { el.scrollIntoView(); } }
  // a file the team can keep for the audit (opens in Excel); a cell that starts with = + - @ is made safe
  function csv(rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        if (typeof c === "number") return String(c);
        c = String(c === null || c === undefined ? "" : c);
        if (/^[=+\-@]/.test(c)) c = "'" + c;
        return /[",\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(",");
    }).join("\r\n");
  }
  function download(name, rows) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv(rows)], { type: "text/csv;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 600);
  }
  // a Yes / No choice as two big buttons; returns { el, get, set }
  function yesNo(name, label, val, onchange) {
    var inputs = {}, el = h("fieldset", { class: "dn-fs" }, h("legend", { text: label })), wrap = h("div", { class: "dn-opts" });
    ["Yes", "No"].forEach(function (v) {
      var i = h("input", { type: "radio", name: name, value: v });
      i.addEventListener("change", function () { if (onchange) onchange(v); });
      inputs[v] = i; wrap.appendChild(h("label", { class: "dn-o" }, i, h("span", { text: v })));
    });
    el.appendChild(wrap);
    function set(v) { v = v === "Yes" ? "Yes" : "No"; inputs[v].checked = true; if (onchange) onchange(v); }
    set(val || "No");
    return { el: el, set: set, get: function () { return inputs.Yes.checked ? "Yes" : "No"; } };
  }
  var uid = 0;

  /* ---------- the page ---------- */
  function note(title, text, withLogin, retry) {
    clear(root);
    root.appendChild(h("div", { class: "dn-panel dn-center" }, h("h2", { text: title }), h("p", { class: "dn-hint", text: text }),
      h("div", { class: "dn-actions", style: "justify-content:center" },
        withLogin ? h("a", { class: "dn-btn dn-pri", href: loginUrl(), style: "text-decoration:none", text: "Sign in" }) : null,
        retry ? h("button", { class: "dn-btn", type: "button", text: "Try again", onclick: retry }) : null)));
  }
  function start(user) {
    if (!user) return note("Sign-in required", "Please sign in with your admin or core member account. This page is for the alumni meet team.", true);
    clear(root); root.appendChild(h("p", { class: "dn-empty", text: "Loading..." }));
    api("/api/me").then(function (me) {
      if (!me.isAdmin && !me.isCore) return note("Admins and core members only", "This page is for the alumni meet team.", false);
      st.isAdmin = !!me.isAdmin;
      return refresh().then(build, function (e) { note("Could not load", e.message, false, function () { start(user); }); });
    }, function (e) { note("Could not load", e.message, false, function () { start(user); }); });
  }
  function refresh() {
    return Promise.all([api("/api/admin/fund"), api("/api/admin/fund/audit"), api("/api/admin/donations")]).then(function (r) {
      st.fund = r[0]; st.audit = r[1].entries || []; st.donations = r[2].donations || []; st.totals = r[2].totals || {};
    });
  }
  function reload() {
    return refresh().then(function () { return st.meet ? loadMeet(true).catch(function () {}) : null; })
      .then(function () { drawHero(); drawView(); }, function (e) { st.flash = e.message; drawEntry(); });
  }
  function build() { // the four parts are made once; each is drawn again only when its data changes
    clear(root);
    box = { hero: h("section", { class: "dn-hero" }), entry: h("section", { class: "dn-entry" }), tabs: h("div"), view: h("section", { class: "dn-panel" }) };
    root.appendChild(box.hero); root.appendChild(box.entry); root.appendChild(box.tabs); root.appendChild(box.view);
    drawHero(); drawEntry(); drawTabs(); drawView();
  }

  /* ---------- 1. the summary table ---------- */
  function drawHero() {
    var f = st.fund, t = st.totals;
    var nT = Number(t.tshirts_requested || 0), nB = Number(t.breakfast_people || 0), costT = nT * PRICE.tshirt, costB = nB * PRICE.breakfast;
    function row(label, value, sub, cls) { return h("tr", { class: cls || "" }, h("th", { scope: "row" }, label, sub ? h("small", { text: sub }) : null), h("td", { text: value })); }
    clear(box.hero);
    add(box.hero, h("div", { class: "dn-eyebrow", text: "JNVMSD \u00b7 Alumni Meet 2026" }), h("h1", { class: "dn-h1", text: "Alumni Contributions" }),
      h("table", { class: "dn-sum" }, h("tbody", null,
        row("Total Contribution", money(f.totalFund)),
        row("Contributors", String(f.contributors || 0)),
        row("Total expenses", money(f.totalExpenses)),
        row("Remaining", money(f.remainingFund), "", "dn-big"),
        row("T-shirts required", money(costT), nT + " \u00d7 " + money(PRICE.tshirt), "dn-est"),
        row("Breakfast required", money(costB), nB + " people \u00d7 " + money(PRICE.breakfast) + " (donors + those coming with them)", "dn-est"),
        row("After these estimates", money(Number(f.remainingFund || 0) - costT - costB), "Remaining minus the two estimated costs", "dn-big"))),
      h("p", { class: "dn-note", text: "T-shirt and breakfast prices are rough estimates and will change." }));
  }

  /* ---------- 2. the entry part: + CONTRIBUTION and + EXPENSE ---------- */
  function openForm(kind, edit) { st.form = { kind: kind, edit: edit || null }; drawEntry(); goTo(box.entry); }
  function closeForm() { st.form = null; st.flash = ""; drawEntry(); }
  function drawEntry() {
    clear(box.entry);
    var k = st.form && st.form.kind;
    add(box.entry, h("div", { class: "dn-sec", text: "Add an entry" }), h("div", { class: "dn-adds" },
      h("button", { class: "dn-add" + (k === "contribution" ? " dn-on" : ""), type: "button", text: "+ CONTRIBUTION", onclick: function () { if (k === "contribution" && !st.form.edit) closeForm(); else openForm("contribution"); } }),
      h("button", { class: "dn-add" + (k === "expense" ? " dn-on" : ""), type: "button", text: "+ EXPENSE", onclick: function () { if (k === "expense" && !st.form.edit) closeForm(); else openForm("expense"); } })));
    if (st.flash && !st.form) { add(box.entry, h("div", { class: "dn-flash", role: "status", text: st.flash })); st.flash = ""; }
    if (k === "contribution") add(box.entry, contributionForm(st.form.edit));
    if (k === "expense") add(box.entry, expenseForm(st.form.edit));
    if (k === "tshirt") add(box.entry, tshirtForm(st.form.edit));
  }
  function findDonation(id) { for (var i = 0; i < st.donations.length; i++) if (st.donations[i].id === id) return st.donations[i]; return null; }

  // --- contribution: find the person (Alumni Meet 2026 first, then the main website), check or fix the details, save ---
  function contributionForm(edit) {
    var id = ++uid, member = edit ? edit.member_id || "" : "";
    var f = {
      name: h("input", { class: "dn-in", maxlength: "80", autocomplete: "off", "aria-label": "Name" }),
      batch: h("input", { class: "dn-in", type: "number", min: "2000", max: "2100", inputmode: "numeric", placeholder: "2018", "aria-label": "Batch" }),
      email: h("input", { class: "dn-in", type: "email", autocomplete: "off", inputmode: "email", "aria-label": "Gmail" }),
      phone: h("input", { class: "dn-in", type: "tel", autocomplete: "off", inputmode: "tel", "aria-label": "Phone" }),
      amount: h("input", { class: "dn-in", type: "number", min: "0", step: "0.01", inputmode: "decimal", "aria-label": "Contribution amount" }),
      comp: h("input", { class: "dn-in", type: "number", min: "0", max: "20", inputmode: "numeric", "aria-label": "People coming with them" }),
      size: h("select", { class: "dn-in", "aria-label": "T-shirt size" }, h("option", { value: "", text: "Select size" }))
    };
    SIZES.forEach(function (s) { f.size.appendChild(h("option", { value: s, text: s })); });
    var comingMore = h("div"), sizeField = h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "T-shirt size" }), f.size);
    var att = yesNo("att" + id, "Coming to the alumni meet?", "Yes", function (v) { comingMore.hidden = v !== "Yes"; });
    var bf = yesNo("bf" + id, "Will they eat breakfast?", "No");
    var tsh = yesNo("ts" + id, "T-shirt wanted?", "No", function (v) { sizeField.hidden = v !== "Yes"; });
    var deliv = yesNo("dv" + id, "T-shirt delivered?", "No");
    var stepper = h("div", { class: "dn-step" },
      h("button", { class: "dn-sb", type: "button", "aria-label": "One less", text: "\u2212", onclick: function () { f.comp.value = Math.max(0, Number(f.comp.value || 0) - 1); } }), f.comp,
      h("button", { class: "dn-sb", type: "button", "aria-label": "One more", text: "+", onclick: function () { f.comp.value = Math.min(20, Number(f.comp.value || 0) + 1); } }));
    add(comingMore, bf.el, h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "How many people are coming with them? (they also get breakfast)" }), stepper));
    function fill(r) { // details from a search result
      f.name.value = r.name || ""; f.batch.value = r.batch ? r.batch : ""; f.email.value = realMail(r.email); f.phone.value = r.phone || "";
      att.set(r.attending_alumni || "Yes"); bf.set(r.breakfast || "No"); f.comp.value = Number(r.companions || 0);
      tsh.set(r.wants_tshirt || "No"); f.size.value = r.tshirt_size || ""; member = r.member_id || member;
    }
    if (edit) {
      f.name.value = edit.name || ""; f.batch.value = edit.batch ? edit.batch : ""; f.email.value = realMail(edit.email); f.phone.value = edit.phone || "";
      f.amount.value = edit.contribution; att.set(edit.attending_alumni); bf.set(edit.breakfast); f.comp.value = Number(edit.companions || 0);
      tsh.set(edit.wants_tshirt); f.size.value = edit.tshirt_size || ""; deliv.set(edit.tshirt_delivered);
    } else { f.comp.value = 0; f.amount.value = ""; att.set("Yes"); tsh.set("No"); }

    // the search part (a new entry only): press Search or Enter; the server looks in the Alumni Meet 2026 responses first, then the main website
    var finder = null, search = h("input", { class: "dn-in", type: "search", placeholder: "Name, Gmail or phone", autocomplete: "off", "aria-label": "Search for the person" });
    var results = h("div", { class: "dn-res", "aria-live": "polite" });
    function runSearch(source) {
      var q = search.value.trim();
      if (q.length < 2) { clear(results); add(results, h("p", { class: "dn-hint dn-bad", text: "Type at least 2 letters." })); return; }
      clear(results); add(results, h("p", { class: "dn-hint", text: "Searching..." }));
      api("/api/admin/donor-search?q=" + encodeURIComponent(q) + (source ? "&source=" + source : "")).then(function (r) { showResults(r); },
        function (e) { clear(results); add(results, h("p", { class: "dn-hint dn-bad", text: e.message })); });
    }
    function showResults(r) {
      clear(results);
      var list = r.results || [];
      if (r.searched === "members") add(results, h("p", { class: "dn-hint", text: list.length ? (r.fellBack ? "Not found in Alumni Meet 2026. Showing the main website." : "Main website results.") : (r.fellBack ? "Not found in Alumni Meet 2026 or on the main website. Enter the details below." : "Nothing found on the main website.") }));
      else add(results, h("p", { class: "dn-hint", text: list.length ? "Found in Alumni Meet 2026." : "Not found in Alumni Meet 2026." }));
      list.forEach(function (p) {
        var bits = [p.batch ? "Batch " + p.batch : "", p.phone || "", realMail(p.email)].filter(Boolean).join(" \u00b7 ");
        results.appendChild(h("button", { class: "dn-pick", type: "button", onclick: function () {
          var rec = p.recorded && findDonation(p.recorded.id);
          if (rec) { st.flash = p.name + " is already recorded (" + money(rec.contribution) + "). You are editing that record."; openForm("contribution", rec); return; }
          fill(p); clear(results);
          add(results, h("p", { class: "dn-hint", text: "Details filled from " + (p.source === "meet" ? "Alumni Meet 2026" : "the main website") + ". Check them, add the amount and save." }));
          f.amount.focus();
        } }, h("b", { text: p.name }), h("span", { text: bits || "No other details" }),
          h("span", null, h("em", { class: "dn-tag " + (p.source === "meet" ? "dn-meet" : ""), style: "font-style:normal", text: p.source === "meet" ? "Alumni Meet 2026" : "Main website" }),
            p.recorded ? h("em", { class: "dn-tag dn-rec", style: "font-style:normal", text: "Already recorded " + money(p.recorded.contribution) }) : null)));
      });
      var acts = h("div", { class: "dn-actions" });
      if (r.searched !== "members") acts.appendChild(h("button", { class: "dn-link", type: "button", text: "Search the main website instead", onclick: function () { runSearch("members"); } }));
      acts.appendChild(h("button", { class: "dn-link", type: "button", text: "Enter the details manually", onclick: function () { f.name.focus(); } }));
      results.appendChild(acts);
    }
    search.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); runSearch(""); } });
    if (!edit) finder = h("div", { class: "dn-find" }, h("p", { text: "Find the person: Alumni Meet 2026 responses first, then the main website. Or enter the details yourself below." }),
      h("div", { class: "dn-srow" }, search, h("button", { class: "dn-btn dn-pri", type: "button", text: "Search", onclick: function () { runSearch(""); } })), results);

    var msg = h("p", { class: "dn-status", role: "status" }), save = h("button", { class: "dn-btn dn-pri", type: "submit", text: edit ? "Save changes" : "Add contribution" });
    var form = h("form", { class: "dn-panel", novalidate: true },
      h("h2", { text: edit ? "Edit contribution" : "New contribution" }),
      st.flash ? h("div", { class: "dn-flash", role: "status", text: st.flash }) : null, finder,
      h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "Name" }), f.name),
      h("div", { class: "dn-two" }, h("div", { class: "dn-f" }, h("label", { class: "dn-l" }, "Batch ", h("i", { text: "(optional)" })), f.batch),
        h("div", { class: "dn-f" }, h("label", { class: "dn-l" }, "Phone ", h("i", { text: "(optional)" })), f.phone)),
      h("div", { class: "dn-f" }, h("label", { class: "dn-l" }, "Gmail ", h("i", { text: "(optional)" })), f.email),
      h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "Contribution amount" }), h("div", { class: "dn-money" }, h("b", { text: "\u20b9" }), f.amount)),
      att.el, comingMore, tsh.el, sizeField, deliv.el,
      h("div", { class: "dn-actions" }, save, h("button", { class: "dn-btn", type: "button", text: edit ? "Cancel" : "Close", onclick: closeForm }), msg));
    st.flash = "";
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var amount = Number(f.amount.value || 0), comp = Number(f.comp.value || 0);
      if (!f.name.value.trim()) return say(msg, "Enter the name.", "bad");
      if (!(amount > 0) && !edit) return say(msg, "Enter the contribution amount.", "bad");
      if (!isFinite(amount) || amount < 0) return say(msg, "Enter a valid amount.", "bad");
      if (tsh.get() === "Yes" && !f.size.value) return say(msg, "Choose a T-shirt size.", "bad");
      if (att.get() === "Yes" && (!(comp >= 0 && comp <= 20) || Math.floor(comp) !== comp)) return say(msg, "People coming with them must be a number from 0 to 20.", "bad");
      var body = { name: f.name.value.trim(), batch: f.batch.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(), contribution: amount, attending_alumni: att.get(),
        breakfast: att.get() === "Yes" ? bf.get() : "No", companions: att.get() === "Yes" ? comp : 0, wants_tshirt: tsh.get(), tshirt_size: tsh.get() === "Yes" ? f.size.value : "",
        tshirt_delivered: tsh.get() === "Yes" ? deliv.get() : "No", member_id: member };
      save.disabled = true; say(msg, "Saving...");
      api(edit ? "/api/admin/donations/" + edit.id : "/api/admin/donations", { method: edit ? "PUT" : "POST", json: body }).then(function () {
        st.flash = (edit ? "Saved: " : "Added: ") + body.name + (amount > 0 ? " \u2014 " + money(amount) : "");
        st.form = edit ? null : { kind: "contribution", edit: null }; // adding: the form stays open, empty, for the next one
        reload().then(function () { drawEntry(); goTo(box.entry); });
      }, function (e) { save.disabled = false; say(msg, e.message, "bad"); });
    });
    return form;
  }

  // --- expense (no search here) ---
  function expenseForm(edit) {
    var income = edit && edit.transaction_type === "income"; // a manual income line made earlier can still be corrected
    var f = { amount: h("input", { class: "dn-in", type: "number", min: "0.01", step: "0.01", inputmode: "decimal", "aria-label": "Amount" }), reason: h("input", { class: "dn-in", maxlength: "255", placeholder: "What was it for?", autocomplete: "off", "aria-label": "Reason" }), date: h("input", { class: "dn-in", type: "date", "aria-label": "Date" }) };
    f.amount.value = edit ? edit.amount : ""; f.reason.value = edit ? edit.reason : ""; f.date.value = edit ? edit.transaction_date : today();
    var msg = h("p", { class: "dn-status", role: "status" }), save = h("button", { class: "dn-btn dn-pri", type: "submit", text: edit ? "Save changes" : "Add expense" });
    var form = h("form", { class: "dn-panel", novalidate: true }, h("h2", { text: edit ? (income ? "Edit income entry" : "Edit expense") : "New expense" }),
      st.flash ? h("div", { class: "dn-flash", role: "status", text: st.flash }) : null,
      h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "Amount" }), h("div", { class: "dn-money" }, h("b", { text: "\u20b9" }), f.amount)),
      h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "Reason" }), f.reason),
      h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "Date" }), f.date),
      h("div", { class: "dn-actions" }, save, h("button", { class: "dn-btn", type: "button", text: edit ? "Cancel" : "Close", onclick: closeForm }), msg));
    st.flash = "";
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { transaction_type: edit ? edit.transaction_type : "expense", amount: Number(f.amount.value), reason: f.reason.value.trim(), transaction_date: f.date.value };
      if (!(body.amount > 0)) return say(msg, "Enter an amount greater than zero.", "bad");
      if (!body.reason) return say(msg, "Enter what it was for.", "bad");
      if (!body.transaction_date) return say(msg, "Choose the date.", "bad");
      save.disabled = true; say(msg, "Saving...");
      api(edit ? "/api/admin/fund/" + edit.id : "/api/admin/fund", { method: edit ? "PUT" : "POST", json: body }).then(function () {
        st.flash = (edit ? "Saved: " : "Added: ") + body.reason + " \u2014 " + money(body.amount);
        st.form = edit ? null : { kind: "expense", edit: null };
        reload().then(function () { drawEntry(); goTo(box.entry); });
      }, function (e) { save.disabled = false; say(msg, e.message, "bad"); });
    });
    return form;
  }

  /* ---------- 3. the views: Fund (all) | Donations | Expenses | Audit ---------- */
  var TABS = [["fund", "Fund (all)"], ["donations", "Contributions"], ["expenses", "Expenses"], ["tshirt", "T-shirt"], ["batch", "Batchwise"], ["audit", "Audit"]];
  var PRINT_TABS = { tshirt: 1, batch: 1 }; // when these are printed, the money summary and the entry buttons are left out of the paper
  function drawTabs() {
    clear(box.tabs);
    root.classList.toggle("dn-pt", !!PRINT_TABS[st.tab]);
    var t = h("div", { class: "dn-tabs", role: "tablist" });
    TABS.forEach(function (x) { t.appendChild(h("button", { class: "dn-tab", type: "button", role: "tab", "aria-selected": st.tab === x[0] ? "true" : "false", text: x[1], onclick: function () { st.tab = x[0]; st.q = ""; st.showN = PAGE; drawTabs(); drawView(); } })); });
    add(box.tabs, h("div", { class: "dn-sec", text: "See" }), t);
  }
  function drawView() {
    clear(box.view);
    add(box.view, st.tab === "donations" ? donationsView() : st.tab === "expenses" ? ledgerView(true) : st.tab === "tshirt" ? tshirtView() : st.tab === "batch" ? batchView() : st.tab === "audit" ? auditView() : ledgerView(false));
  }
  function tools(placeholder, onType, csvFn) { // a search box, CSV and Print
    var s = h("input", { class: "dn-in", type: "search", placeholder: placeholder, value: st.q, "aria-label": placeholder });
    s.addEventListener("input", function () { st.q = s.value; st.showN = PAGE; onType(); });
    return h("div", { class: "dn-tools dn-noprint" }, s, csvFn ? h("button", { class: "dn-btn dn-sm", type: "button", text: "CSV", onclick: csvFn }) : null, h("button", { class: "dn-btn dn-sm", type: "button", text: "Print", onclick: function () { window.print(); } }));
  }
  function more(list, redraw) { // "Show more": long lists come 50 at a time
    return list.length > st.showN ? h("div", { class: "dn-center dn-noprint" }, h("button", { class: "dn-btn", type: "button", text: "Show more (" + (list.length - st.showN) + " left)", onclick: function () { st.showN += PAGE; redraw(); } })) : null;
  }
  function deleteDonation(id) {
    var d = findDonation(id);
    if (!d || !window.confirm("Delete the contribution record for " + d.name + "? Their line in the fund is removed too (the audit trail keeps a note of it).")) return;
    api("/api/admin/donations/" + id, { method: "DELETE" }).then(function () { reload(); }, function (e) { window.alert(e.message); });
  }

  // Fund (all) and Expenses: the ledger
  function ledgerView(expensesOnly) {
    var wrap = h("div"), list = h("div");
    function entries() {
      var q = st.q.toLowerCase();
      return st.fund.transactions.filter(function (x) { return (!expensesOnly || x.transaction_type === "expense") && (x.reason + " " + x.created_by + " " + x.transaction_date).toLowerCase().indexOf(q) >= 0; });
    }
    function draw() {
      clear(list);
      var all = entries();
      if (!all.length) { list.appendChild(h("p", { class: "dn-empty", text: expensesOnly ? "No expenses yet." : "Nothing in the fund yet." })); return; }
      all.slice(0, st.showN).forEach(function (x) {
        var linked = String(x.id).indexOf("donation-") === 0, inc = x.transaction_type === "income";
        var acts = h("div", { class: "dn-rowacts dn-noprint" }, h("button", { class: "dn-btn dn-sm", type: "button", text: "Edit", onclick: function () {
          if (linked) { var d = findDonation(String(x.id).slice(9)); if (d) return openForm("contribution", d); }
          openForm("expense", x); } }));
        if (st.isAdmin) acts.appendChild(h("button", { class: "dn-btn dn-sm dn-danger", type: "button", text: "Delete", onclick: function () {
          if (linked) return deleteDonation(String(x.id).slice(9));
          if (!window.confirm("Delete this entry? The audit trail keeps a note of it.")) return;
          api("/api/admin/fund/" + x.id, { method: "DELETE" }).then(function () { reload(); }, function (e) { window.alert(e.message); }); } }));
        list.appendChild(h("div", { class: "dn-row" }, h("div", { class: "dn-main" }, h("strong", { text: x.reason }), h("small", { text: x.transaction_date + " \u00b7 recorded by " + x.created_by })),
          h("div", { class: "dn-amt " + (inc ? "dn-inc" : "dn-exp"), text: (inc ? "+" : "\u2212") + money(x.amount) }), acts));
      });
      add(list, more(all, draw));
    }
    var total = 0; st.fund.transactions.forEach(function (x) { if (x.transaction_type === "expense") total += Number(x.amount); });
    add(wrap, h("div", { class: "dn-head" }, h("h2", { text: expensesOnly ? "Expenses" : "Fund (all)" }), expensesOnly ? h("strong", { text: money(total) }) : null),
      tools("Search reason, date or name", draw, function () {
        var r = [["Date", "Type", "Reason", "Amount", "Recorded by"]];
        entries().forEach(function (x) { r.push([x.transaction_date, x.transaction_type, x.reason, Number(x.amount), x.created_by]); });
        r.push([]); r.push(["", "", "Total collected", Number(st.fund.totalFund)]); r.push(["", "", "Total expenses", Number(st.fund.totalExpenses)]); r.push(["", "", "Remaining", Number(st.fund.remainingFund)]);
        download((expensesOnly ? "alumni-expenses-" : "alumni-fund-") + today() + ".csv", r); }), list);
    draw();
    return wrap;
  }

  // Donations: the donors
  function donationsView() {
    var wrap = h("div"), list = h("div"), t = st.totals;
    function entries() {
      var q = st.q.toLowerCase();
      return st.donations.filter(function (d) { return (d.name + " " + d.batch + " " + d.phone + " " + realMail(d.email)).toLowerCase().indexOf(q) >= 0; });
    }
    function draw() {
      clear(list);
      var all = entries();
      if (!all.length) { list.appendChild(h("p", { class: "dn-empty", text: "No donor records found." })); return; }
      all.slice(0, st.showN).forEach(function (d) {
        var people = (d.breakfast === "Yes" ? 1 : 0) + Number(d.companions || 0), chips = h("div", { class: "dn-chips" });
        chips.appendChild(h("span", { class: "dn-chip", text: d.attending_alumni === "Yes" ? "Coming" : "Not coming" }));
        if (people) chips.appendChild(h("span", { class: "dn-chip", text: "Breakfast \u00d7 " + people + (d.companions ? " (" + (d.breakfast === "Yes" ? "self + " : "") + d.companions + " with them)" : "") }));
        if (d.wants_tshirt === "Yes") chips.appendChild(h("span", { class: "dn-chip", text: "T-shirt " + (d.tshirt_size || "") + (d.tshirt_delivered === "Yes" ? " \u2713 delivered" : "") }));
        var acts = h("div", { class: "dn-rowacts dn-noprint" }, h("button", { class: "dn-btn dn-sm", type: "button", text: "Edit", onclick: function () { openForm("contribution", d); } }));
        if (st.isAdmin) acts.appendChild(h("button", { class: "dn-btn dn-sm dn-danger", type: "button", text: "Delete", onclick: function () { deleteDonation(d.id); } }));
        list.appendChild(h("div", { class: "dn-row" }, h("div", { class: "dn-main" }, h("strong", { text: d.name }),
          h("small", { text: [d.batch ? "Batch " + d.batch : "", d.phone || "", realMail(d.email)].filter(Boolean).join(" \u00b7 ") || "No other details" })),
          h("div", { class: "dn-amt", text: money(d.contribution) }), chips, acts));
      });
      add(list, more(all, draw));
    }
    add(wrap, h("div", { class: "dn-head" }, h("h2", { text: "Donations" }), h("strong", { text: (t.donors || st.donations.length) + " donors" })),
      h("p", { class: "dn-hint", text: "Coming: " + (t.attending || 0) + " \u00b7 T-shirts: " + (t.tshirts_requested || 0) + " wanted, " + (t.tshirts_delivered || 0) + " delivered \u00b7 Breakfast: " + (t.breakfast_people || 0) + " people" }),
      tools("Search name, batch, phone or Gmail", draw, function () {
        var r = [["Name", "Batch", "Phone", "Gmail", "Contribution", "Coming", "Breakfast", "People with them", "T-shirt", "Size", "T-shirt delivered"]];
        entries().forEach(function (d) { r.push([d.name, d.batch || "", d.phone || "", realMail(d.email), Number(d.contribution), d.attending_alumni, d.breakfast, Number(d.companions || 0), d.wants_tshirt, d.tshirt_size || "", d.tshirt_delivered]); });
        download("alumni-donations-" + today() + ".csv", r); }), list);
    draw();
    return wrap;
  }

  /* ---------- shared by the T-shirt and Batchwise tabs ---------- */
  function ord(n) { var s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function batchLabel(y) { y = Number(y); return !y ? "Other" : y < FIRST_BATCH ? String(y) : ord(y - FIRST_BATCH + 1) + "-" + y; } // 2010 -> "1st-2010"
  function byBatchName(a, b) { // oldest batch first, then A to Z inside a batch; no batch goes last
    var x = Number(a.batch) || 9999, y = Number(b.batch) || 9999;
    return x !== y ? x - y : String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase());
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/[.,'\-]/g, " ").replace(/\s+/g, " ").trim(); }
  function callLink(phone) { return phone ? h("a", { class: "dn-call", href: "tel:" + String(phone).replace(/[^\d+]/g, ""), text: phone }) : ""; }
  function dataTable(heads, rows) { // heads: [[label, class], ...]; rows: arrays of text / node / null
    var tb = h("tbody");
    rows.forEach(function (r) { var tr = h("tr"); r.forEach(function (c, i) { var td = h("td", { class: heads[i][1] || "" }); addOne(td, c); tr.appendChild(td); }); tb.appendChild(tr); });
    return h("div", { class: "dn-tw" }, h("table", { class: "dn-tbl" }, h("thead", null, h("tr", null, heads.map(function (x) { return h("th", { scope: "col", class: x[1] || "", text: x[0] }); }))), tb));
  }
  function stamp() { return h("p", { class: "dn-printonly", text: "JNV Murshidabad \u00b7 Alumni Meet 2026 \u00b7 " + new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) }); }
  function tile(big, label, cls) { return h("div", { class: "dn-tile " + (cls || "") }, h("b", { text: String(big) }), h("span", { text: label })); }

  /* ---------- T-shirt tab: who wants a T-shirt, the size, paid and delivered ---------- */
  function paidAuto(d) { // the contribution reaches the minimum for the batch
    var b = Number(d.batch) || 0, amt = Number(d.contribution) || 0;
    if (!b) return false;
    return amt >= (b >= TSHIRT_PAID.recentFrom ? TSHIRT_PAID.recentMin : TSHIRT_PAID.olderMin);
  }
  function paidYes(d) { return paidAuto(d) || d.minimum_amount_paid === "Yes"; }
  function tshirtView() {
    var wrap = h("div"), holder = h("div");
    var all = st.donations.filter(function (d) { return d.wants_tshirt === "Yes"; }).sort(byBatchName);
    var sizes = {}, paid = 0, given = 0;
    all.forEach(function (d) { var z = d.tshirt_size || "?"; sizes[z] = (sizes[z] || 0) + 1; if (paidYes(d)) paid++; if (d.tshirt_delivered === "Yes") given++; });
    var order = SIZES.concat(Object.keys(sizes).filter(function (k) { return SIZES.indexOf(k) < 0; }));
    var grid = h("div", { class: "dn-tiles" });
    order.forEach(function (z) { grid.appendChild(tile(sizes[z] || 0, z, sizes[z] ? "" : "dn-zero")); });
    var cut = Date.parse(TSHIRT_ADDON_FROM) / 1000; // records keep the time they were first added (created_at), so editing someone later does not move them
    function isAddon(d) { return Number(d.created_at) > cut; }
    function rows(addon) {
      var q = st.q.toLowerCase();
      return all.filter(function (d) { return isAddon(d) === addon && (d.name + " " + d.batch + " " + (d.phone || "") + " " + batchLabel(d.batch)).toLowerCase().indexOf(q) >= 0; });
    }
    function listTable(list) { // Batch | Name | Size | Paid | Phone | Delivery | Edit
      return dataTable([["Batch", "dn-nw"], ["Name", ""], ["Size", "dn-c"], ["Paid", "dn-c"], ["Phone", "dn-nw"], ["Delivery", "dn-c"], ["Edit", "dn-noprint dn-c"]],
        list.map(function (d) {
          return [batchLabel(d.batch), h("strong", { text: d.name }), d.tshirt_size || "", paidYes(d) ? h("span", { class: "dn-yes", text: "Yes" }) : "", callLink(d.phone),
            d.tshirt_delivered === "Yes" ? h("span", { class: "dn-yes", text: "Yes" }) : "",
            h("button", { class: "dn-link dn-edit", type: "button", text: "Edit", "aria-label": "Edit the T-shirt of " + d.name, onclick: function () { openForm("tshirt", d); } })];
        }));
    }
    function draw() {
      clear(holder);
      var main = rows(false), extra = rows(true), nExtra = all.filter(isAddon).length;
      if (!all.length) { holder.appendChild(h("p", { class: "dn-empty", text: "No one has asked for a T-shirt yet." })); return; }
      holder.appendChild(h("div", { class: "dn-tblhead" }, h("h3", { text: "T-shirt list" }), h("span", { text: main.length + (main.length === 1 ? " person" : " people") })));
      holder.appendChild(main.length ? listTable(main) : h("p", { class: "dn-empty", text: st.q ? "No one matches." : "No entries." }));
      // the add-on table: only for entries added after the cutoff
      if (nExtra) {
        holder.appendChild(h("div", { class: "dn-tblhead dn-addon" }, h("h3", { text: "Add-on list" }), h("span", { text: extra.length + (extra.length === 1 ? " person" : " people") + " \u00b7 added after " + new Date(TSHIRT_ADDON_FROM).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) })));
        holder.appendChild(extra.length ? listTable(extra) : h("p", { class: "dn-empty", text: "No one matches." }));
      }
    }
    add(wrap, h("div", { class: "dn-head" }, h("h2", { text: "T-shirts" }), h("strong", { text: all.length + " in all" })), stamp(),
      h("div", { class: "dn-hero2" }, h("div", { class: "dn-total" }, h("b", { text: String(all.length) }), h("span", { text: "Total T-shirts" })), grid,
        h("p", { class: "dn-hint", text: "Paid: " + paid + " of " + all.length + " \u00b7 Delivered: " + given + " of " + all.length })),
      h("p", { class: "dn-hint dn-noprint", text: "Paid shows Yes when the contribution is at least " + money(TSHIRT_PAID.recentMin) + " (batch " + TSHIRT_PAID.recentFrom + " and newer) or " + money(TSHIRT_PAID.olderMin) + " (batch " + (TSHIRT_PAID.recentFrom - 1) + " and older), or when it was marked by hand. Otherwise it stays blank." }),
      tools("Search name, batch or phone", draw, function () {
        var r = [["Batch", "Name", "Size", "Paid", "Phone", "Delivery", "Contribution", "List"]];
        [false, true].forEach(function (addon) { rows(addon).forEach(function (d) { r.push([batchLabel(d.batch), d.name, d.tshirt_size || "", paidYes(d) ? "Yes" : "", d.phone || "", d.tshirt_delivered === "Yes" ? "Yes" : "", Number(d.contribution), addon ? "Add-on" : "Main"]); }); });
        download("alumni-tshirts-" + today() + ".csv", r); }), holder);
    draw();
    return wrap;
  }
  // edit one person's T-shirt: size, paid and delivered (the other details are changed from Contributions)
  function tshirtForm(d) {
    var id = ++uid, auto = paidAuto(d), manual = d.minimum_amount_paid === "Yes";
    var size = h("select", { class: "dn-in", "aria-label": "T-shirt size" }, h("option", { value: "", text: "Select size" }));
    SIZES.forEach(function (z) { size.appendChild(h("option", { value: z, text: z })); });
    size.value = d.tshirt_size || "";
    var paid = yesNo("pd" + id, "Paid?", manual ? "Yes" : "No"), deliv = yesNo("dl" + id, "T-shirt delivered?", d.tshirt_delivered);
    var min = Number(d.batch) >= TSHIRT_PAID.recentFrom ? TSHIRT_PAID.recentMin : TSHIRT_PAID.olderMin;
    var paidNote = auto ? "Paid shows Yes automatically: " + money(d.contribution) + " is at least the " + money(min) + " minimum for this batch."
      : manual ? "Marked as paid by hand." : "Paid stays blank until the contribution reaches " + money(min) + ". You can also mark it as paid here.";
    var msg = h("p", { class: "dn-status", role: "status" }), save = h("button", { class: "dn-btn dn-pri", type: "submit", text: "Save changes" });
    var form = h("form", { class: "dn-panel", novalidate: true }, h("h2", { text: "Edit T-shirt" }),
      h("p", { class: "dn-hint" }, h("strong", { text: d.name }), " \u00b7 " + batchLabel(d.batch) + (d.phone ? " \u00b7 " + d.phone : "") + " \u00b7 contribution " + money(d.contribution)),
      h("div", { class: "dn-f" }, h("label", { class: "dn-l", text: "T-shirt size" }), size),
      (auto || manual) ? h("p", { class: "dn-hint", text: paidNote }) : [paid.el, h("p", { class: "dn-hint", text: paidNote })],
      deliv.el,
      h("div", { class: "dn-actions" }, save, h("button", { class: "dn-btn", type: "button", text: "Cancel", onclick: function () { st.form = null; drawEntry(); goTo(box.view); } }),
        h("button", { class: "dn-link", type: "button", text: "Edit the full contribution record", onclick: function () { openForm("contribution", d); } }), msg));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!size.value) return say(msg, "Choose a T-shirt size.", "bad");
      var body = { name: d.name, batch: d.batch ? d.batch : "", email: realMail(d.email), phone: d.phone || "", contribution: Number(d.contribution || 0), attending_alumni: d.attending_alumni,
        breakfast: d.breakfast, companions: Number(d.companions || 0), wants_tshirt: "Yes", tshirt_size: size.value, tshirt_delivered: deliv.get(),
        minimum_amount_paid: manual || paid.get() === "Yes" ? "Yes" : "No", member_id: d.member_id || "" };
      save.disabled = true; say(msg, "Saving...");
      api("/api/admin/donations/" + d.id, { method: "PUT", json: body }).then(function () {
        st.flash = "Saved the T-shirt of " + d.name + ".";
        st.form = null;
        reload().then(function () { drawEntry(); goTo(box.view); });
      }, function (e) { save.disabled = false; say(msg, e.message, "bad"); });
    });
    return form;
  }

  /* ---------- Batchwise tab: everyone coming or contributing, one list, grouped by batch ---------- */
  function loadMeet(force) { // the Alumni Meet 2026 answers (core members and admins can read them)
    if (st.meet && !force) return Promise.resolve(st.meet);
    return api("/api/meet/responses").then(function (r) { st.meet = r.responses || []; st.meetErr = ""; return st.meet; });
  }
  // one list: every donor, plus every Alumni Meet 2026 response that says Yes. A person in both is shown once (the donor record wins).
  function batchRows() {
    var rows = [], byMail = {}, byName = {};
    st.donations.forEach(function (d) {
      var yes = d.attending_alumni === "Yes", r = { batch: Number(d.batch) || 0, name: d.name, phone: d.phone || "", coming: yes, extra: yes ? Number(d.companions || 0) : 0, amount: Number(d.contribution || 0) };
      rows.push(r); var e = realMail(d.email).toLowerCase(); if (e) byMail[e] = r; byName[r.batch + "|" + norm(r.name)] = r;
    });
    (st.meet || []).forEach(function (m) {
      if (m.Attend !== "Yes") return;
      var b = Number(m.Batch) || 0, e = realMail(m.email).toLowerCase(), hit = (e && byMail[e]) || byName[b + "|" + norm(m.Name)];
      if (hit) { if (!hit.phone && m.Phone) hit.phone = String(m.Phone); return; }
      rows.push({ batch: b, name: m.Name, phone: m.Phone ? String(m.Phone) : "", coming: true, extra: m.Companions === "Yes" ? Number(m.CompanionCount) || 0 : 0, amount: 0 });
    });
    return rows.sort(byBatchName);
  }
  function comingText(r) { return r.coming ? (r.extra ? "1+" + r.extra : "1") : "No"; }
  function batchView() {
    var wrap = h("div");
    add(wrap, h("div", { class: "dn-head" }, h("h2", { text: "Batchwise" })));
    if (!st.meet) {
      if (st.meetErr) { add(wrap, h("p", { class: "dn-empty dn-bad", text: st.meetErr }), h("div", { class: "dn-center" }, h("button", { class: "dn-btn", type: "button", text: "Try again", onclick: function () { st.meetErr = ""; drawView(); } }))); return wrap; }
      add(wrap, h("p", { class: "dn-empty", text: "Loading the Alumni Meet 2026 answers..." }));
      loadMeet().then(function () { if (st.tab === "batch") drawView(); }, function (e) { st.meetErr = e.message; if (st.tab === "batch") drawView(); });
      return wrap;
    }
    var all = batchRows(), sums = {}, order = [], people = 0, withThem = 0, total = 0;
    all.forEach(function (r) {
      if (!(r.batch in sums)) { sums[r.batch] = 0; order.push(r.batch); }
      sums[r.batch] += r.amount; total += r.amount;
      if (r.coming) { people += 1 + r.extra; withThem += r.extra; }
    });
    var grid = h("div", { class: "dn-tiles" });
    order.forEach(function (b) { grid.appendChild(tile(money(sums[b]), batchLabel(b), sums[b] ? "" : "dn-zero")); });
    var holder = h("div");
    function rows() { var q = st.q.toLowerCase(); return all.filter(function (r) { return (r.name + " " + r.batch + " " + r.phone + " " + batchLabel(r.batch)).toLowerCase().indexOf(q) >= 0; }); }
    function draw() {
      clear(holder);
      var list = rows();
      if (!list.length) { holder.appendChild(h("p", { class: "dn-empty", text: "No one matches." })); return; }
      holder.appendChild(dataTable([["Batch", "dn-nw"], ["Name", ""], ["Phone", "dn-nw"], ["Attending", "dn-c"], ["Contribution", "dn-r"]],
        list.map(function (r) { return [batchLabel(r.batch), h("strong", { text: r.name }), callLink(r.phone), comingText(r), r.amount > 0 ? money(r.amount) : "\u2014"]; })));
    }
    add(wrap, stamp(),
      h("div", { class: "dn-hero2" }, h("div", { class: "dn-total" }, h("b", { text: money(total) }), h("span", { text: "Contribution of all batches" })),
        h("div", { class: "dn-sub", text: "Per batch contribution" }), grid,
        h("p", { class: "dn-hint", text: all.length + " people \u00b7 " + people + " coming (" + (people - withThem) + " alumni + " + withThem + " with them)" })),
      h("p", { class: "dn-hint dn-noprint", text: "Everyone who contributed, plus everyone who said Yes in Alumni Meet 2026. Attending: 1 = alone, 1+2 = with two more people. Tap a phone number to call." }),
      tools("Search name, batch or phone", draw, function () {
        var r = [["Batch", "Name", "Phone", "Attending", "Contribution"]];
        rows().forEach(function (x) { r.push([batchLabel(x.batch), x.name, x.phone, comingText(x), Number(x.amount)]); });
        download("alumni-batchwise-" + today() + ".csv", r); }), holder);
    draw();
    return wrap;
  }

  // Audit: who changed what
  var LABEL = { "donation.create": "Donor added", "donation.update": "Donor changed", "donation.delete": "Donor deleted", "donation.self.create": "Donor submitted the form", "donation.self.update": "Donor changed their response",
    "fund.create": "Entry added", "fund.update": "Entry changed", "fund.delete": "Entry deleted" };
  function describe(e) { // one plain sentence for each log line
    var d = {}; try { d = JSON.parse(e.detail || "{}"); } catch (x) {}
    var b = d.before, a = d.after;
    if (e.action.indexOf("donation") === 0) {
      var who = (a && a.name) || (b && b.name) || d.name || "";
      if (b && a && b.contribution !== undefined && a.contribution !== undefined && Number(b.contribution) !== Number(a.contribution)) return who + ": " + money(b.contribution) + " \u2192 " + money(a.contribution);
      if (a && a.contribution !== undefined) return who + ": " + money(a.contribution);
      if (b && b.contribution !== undefined) return who + ": " + money(b.contribution);
      return who;
    }
    var x = a || b || {}, kind = x.type || x.transaction_type || "";
    var line = (x.reason || "") + (x.amount !== undefined ? " \u2014 " + money(x.amount) : "") + (kind ? " (" + kind + ")" : "");
    if (b && a && Number(b.amount) !== Number(a.amount)) line += " \u00b7 was " + money(b.amount);
    return line;
  }
  function auditView() {
    var wrap = h("div"), list = h("div");
    function draw() {
      clear(list);
      if (!st.audit.length) { list.appendChild(h("p", { class: "dn-empty", text: "Nothing has been recorded yet." })); return; }
      st.audit.slice(0, st.showN).forEach(function (e) {
        list.appendChild(h("div", { class: "dn-row" }, h("div", { class: "dn-main" }, h("strong", { text: LABEL[e.action] || e.action }), h("small", { text: describe(e) }), h("small", { text: when(e.at) + " \u00b7 " + e.actor }))));
      });
      add(list, more(st.audit, draw));
    }
    add(wrap, h("div", { class: "dn-head" }, h("h2", { text: "Audit trail" })),
      h("p", { class: "dn-hint", text: "Every change is recorded here with who made it and what it was before. These lines cannot be edited or deleted. The latest 300 are shown." }),
      h("div", { class: "dn-tools dn-noprint" }, h("button", { class: "dn-btn dn-sm", type: "button", text: "CSV", onclick: function () {
        var r = [["When", "Who", "Action", "Record", "Details"]];
        st.audit.forEach(function (e) { r.push([when(e.at), e.actor, LABEL[e.action] || e.action, e.target || "", e.detail || ""]); });
        download("alumni-audit-" + today() + ".csv", r); } }), h("button", { class: "dn-btn dn-sm", type: "button", text: "Print", onclick: function () { window.print(); } })), list);
    draw();
    return wrap;
  }

  /* ---------- start ---------- */
  var tries = 0;
  (function wait() {
    if (window.JNVAuth) {
      Auth = window.JNVAuth;
      Auth.ready(function (u) { start(u); Auth.onChange(function (nu) { st.form = null; start(nu); }); }); // signed in or out here or in another tab
      return;
    }
    if (tries++ > 50) { root.textContent = "This page could not start (the site sign-in script is missing)."; return; }
    setTimeout(wait, 100);
  })();
})();
