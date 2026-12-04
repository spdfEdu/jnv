/* JNV MSD alumni donations: admin page (donor records, the fund ledger and the audit trail).
   Needs signin.js (window.JNVAuth): the sign-in and the API address come from there, so nothing is set up on this page.
   Admins and owners can change things. Core members can only read the ledger and the audit trail. The server checks the role on every call. */
(function () {
  "use strict";
  var root = document.getElementById("jnv-contributions");
  if (!root) return;
  var Auth = null;
  var st = { role: "", tab: "donors", donations: [], totals: {}, fund: null, audit: [], editId: "", fEditId: "", q: "", ftype: "all", fq: "" };

  /* ---------- small helpers ---------- */
  function addOne(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (c instanceof Array) { for (var i = 0; i < c.length; i++) addOne(el, c[i]); return; }
    el.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
  }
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
    try { inr = inr || new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }); return inr.format(Number(n || 0)); } catch (e) { return "\u20b9" + Number(n || 0).toFixed(2); }
  }
  function today() { var d = new Date(), p = function (x) { return (x < 10 ? "0" : "") + x; }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
  function when(ts) { try { return new Date(ts * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (e) { return String(ts); } }
  function loginUrl() { return (Auth && Auth.config && Auth.config.login) || "/p/login.html"; }
  function field(label, input) { return h("div", { class: "jd-field" }, h("label", { text: label }), input); }
  function select(opts, val) { var s = h("select"); opts.forEach(function (o) { s.appendChild(h("option", { value: o[0], text: o[1] })); }); if (val !== undefined) s.value = val; return s; }
  function status(el, msg, ok) { el.textContent = msg || ""; el.className = "jd-status" + (msg ? (ok ? " jd-success" : " jd-error") : ""); }
  function fail(el) { return function (e) { status(el, e.message, false); }; }
  // a file the admin can keep for the audit (opens in Excel); cells that start with = + - @ are made safe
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

  /* ---------- the page ---------- */
  function frame() { clear(root); root.className = "jd"; }
  function note(title, text, withLogin, retry) {
    frame();
    root.appendChild(h("div", { class: "jd-panel jd-center" }, h("h2", { text: title }), h("p", { class: "jd-hint", text: text }),
      h("div", { class: "jd-actions", style: "justify-content:center" },
        withLogin ? h("a", { class: "jd-btn jd-pri", href: loginUrl(), style: "text-decoration:none;display:inline-flex;align-items:center", text: "Sign in" }) : null,
        retry ? h("button", { class: "jd-btn", type: "button", text: "Try again", onclick: retry }) : null)));
  }
  function api(path, opts) { return Auth.api(path, opts); }

  function start(user) {
    if (!user) return note("Sign-in required", "Please sign in with your admin account. This page is for admins and core members.", true);
    frame(); root.appendChild(h("p", { class: "jd-center", text: "Loading..." }));
    api("/api/me").then(function (me) {
      st.role = me.isAdmin ? "admin" : me.isCore ? "core" : "";
      if (!st.role) return note("Admins and core members only", "This page is for admins and core members. You can use the donation form instead.", false);
      st.tab = st.role === "admin" ? "donors" : "fund";
      return refresh().then(draw, function (e) { note("Could not load", e.message, false, function () { start(user); }); });
    }, function (e) { note("Could not load", e.message, false, function () { start(user); }); });
  }
  function refresh() { // the donor list is admin only; the ledger and the audit trail are for admins and core members
    var jobs = [api("/api/admin/fund"), api("/api/admin/fund/audit")];
    if (st.role === "admin") jobs.push(api("/api/admin/donations"));
    return Promise.all(jobs).then(function (r) {
      st.fund = r[0]; st.audit = r[1].entries || [];
      if (r[2]) { st.donations = r[2].donations || []; st.totals = r[2].totals || {}; }
    });
  }
  function reload(after) { refresh().then(function () { draw(); if (after) after(); }, function (e) { alert(e.message); }); }

  function draw() {
    frame();
    var tabs = h("div", { class: "jd-tabs", role: "tablist" });
    function tab(id, label) { tabs.appendChild(h("button", { class: "jd-tab", type: "button", role: "tab", "aria-selected": st.tab === id ? "true" : "false", text: label, onclick: function () { st.tab = id; draw(); } })); }
    if (st.role === "admin") tab("donors", "Donors");
    tab("fund", "Fund ledger"); tab("audit", "Audit trail");
    root.appendChild(h("header", { class: "jd-top" }, h("div", null, h("div", { class: "jd-eyebrow", text: "JNVMSD \u00b7 Administration" }), h("h1", { text: "Alumni donations" }),
      h("p", { class: "jd-sub", text: st.role === "admin" ? "Manage donor details, contributions, the fund ledger and T-shirt distribution." : "You can view the fund ledger and the audit trail (read only)." })),
      h("button", { class: "jd-btn jd-noprint", type: "button", text: "\u21bb Refresh data", onclick: function () { reload(); } })));
    root.appendChild(tabs);
    root.appendChild(st.tab === "donors" ? donorsView() : st.tab === "audit" ? auditView() : fundView());
  }

  /* ---------- donors (admins) ---------- */
  function stat(label, value) { return h("div", { class: "jd-stat" }, h("small", { text: label }), h("strong", { text: value })); }
  function donorsView() {
    var t = st.totals || {};
    var box = h("div");
    box.appendChild(h("div", { class: "jd-stats" }, stat("Total donors", String(t.donors || st.donations.length)), stat("Total contributions", money(t.total_contributions)),
      stat("Attending the meet", String(t.attending || 0)), stat("T-shirts delivered", (t.tshirts_delivered || 0) + " of " + (t.tshirts_requested || 0))));
    var f = {
      name: h("input", { maxlength: "80", required: true }), email: h("input", { type: "email", required: true }), phone: h("input", { required: true }),
      batch: h("input", { type: "number", min: "2000", max: "2100", placeholder: "2018", required: true }), amount: h("input", { type: "number", min: "0", step: "0.01", value: "0" }),
      att: select([["Yes", "Yes"], ["No", "No"]]), want: select([["Yes", "Yes"], ["No", "No"]], "No"), size: select([["", "Select size"], ["XS", "XS"], ["S", "S"], ["M", "M"], ["L", "L"], ["XL", "XL"], ["XXL", "XXL"], ["XXXL", "XXXL"]]),
      paid: select([["No", "No"], ["Yes", "Yes"]]), deliv: select([["No", "No"], ["Yes", "Yes"]]), member: h("input", { placeholder: "Existing member ID" }), by: h("input", { placeholder: "Admin name or email" })
    };
    var title = h("h2", { text: "Add donor" }), msg = h("p", { class: "jd-status" });
    var save = h("button", { class: "jd-btn jd-pri", type: "submit", text: "Add donor" }), cancel = h("button", { class: "jd-btn jd-hidden", type: "button", text: "Cancel edit" });
    function reset() {
      st.editId = ""; f.name.value = f.email.value = f.phone.value = f.batch.value = f.member.value = f.by.value = ""; f.amount.value = "0";
      f.att.value = "Yes"; f.want.value = "No"; f.size.value = ""; f.paid.value = "No"; f.deliv.value = "No";
      title.textContent = "Add donor"; save.textContent = "Add donor"; cancel.classList.add("jd-hidden");
    }
    function edit(d) {
      st.editId = d.id; f.name.value = d.name || ""; f.email.value = d.email || ""; f.phone.value = d.phone || ""; f.batch.value = d.batch || ""; f.amount.value = d.contribution || 0;
      f.att.value = d.attending_alumni || "No"; f.want.value = d.wants_tshirt || "No"; f.size.value = d.tshirt_size || ""; f.paid.value = d.minimum_amount_paid || "No";
      f.deliv.value = d.tshirt_delivered || "No"; f.member.value = d.member_id || ""; f.by.value = d.contributed_by || "";
      title.textContent = "Edit donor"; save.textContent = "Save changes"; cancel.classList.remove("jd-hidden"); form.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    cancel.addEventListener("click", reset);
    var form = h("form", { class: "jd-panel", novalidate: true }, title,
      field("Full name", f.name), field("Email", f.email),
      h("div", { class: "jd-row" }, field("Phone", f.phone), field("Batch year", f.batch)),
      field("Contribution (\u20b9)", f.amount),
      h("div", { class: "jd-row" }, field("Attending alumni meet?", f.att), field("Wants T-shirt?", f.want)),
      h("div", { class: "jd-row" }, field("T-shirt size", f.size), field("Minimum amount paid?", f.paid)),
      h("div", { class: "jd-row" }, field("T-shirt delivered?", f.deliv), field("Member ID (optional)", f.member)),
      field("Contribution recorded by", f.by),
      h("div", { class: "jd-actions" }, save, cancel), msg,
      h("div", { class: "jd-notice", text: "Adding, editing or deleting a donor also updates the matching donation income in the fund ledger. Every change is written to the audit trail. Email must be unique." }));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { name: f.name.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(), batch: Number(f.batch.value), contribution: Number(f.amount.value || 0),
        attending_alumni: f.att.value, wants_tshirt: f.want.value, tshirt_size: f.want.value === "Yes" ? f.size.value : "", minimum_amount_paid: f.paid.value,
        tshirt_delivered: f.deliv.value, member_id: f.member.value.trim(), contributed_by: f.by.value.trim() };
      if (body.wants_tshirt === "Yes" && !body.tshirt_size) return status(msg, "Choose a T-shirt size.", false);
      var id = st.editId; save.disabled = true;
      api(id ? "/api/admin/donations/" + id : "/api/admin/donations", { method: id ? "PUT" : "POST", json: body }).then(function () {
        save.disabled = false; var done = id ? "Donor updated." : "Donor added."; reset();
        reload(function () { var m = root.querySelector(".jd-status"); if (m) status(m, done, true); });
      }, function (e) { save.disabled = false; status(msg, e.message, false); });
    });

    var search = h("input", { class: "jd-search", placeholder: "Search name, email or batch\u2026", value: st.q, "aria-label": "Search donors" });
    var body = h("tbody"), pageMsg = h("p", { class: "jd-status" });
    function rows() {
      clear(body);
      var q = st.q.toLowerCase();
      var list = st.donations.filter(function (d) { return (d.name + " " + d.email + " " + d.batch).toLowerCase().indexOf(q) >= 0; });
      if (!list.length) { body.appendChild(h("tr", null, h("td", { colspan: "7", class: "jd-muted", text: "No donor records found." }))); return; }
      list.forEach(function (d) {
        body.appendChild(h("tr", null,
          h("td", null, h("strong", { text: d.name }), h("br"), h("span", { class: "jd-muted", text: d.email }), h("br"), h("span", { class: "jd-muted", text: d.phone })),
          h("td", { text: String(d.batch) }), h("td", { class: "jd-num" }, h("strong", { text: money(d.contribution) })), h("td", { text: d.attending_alumni }),
          h("td", { text: d.wants_tshirt + (d.wants_tshirt === "Yes" ? " \u00b7 " + (d.tshirt_size || "\u2014") : "") }),
          h("td", null, "Paid: " + d.minimum_amount_paid, h("br"), "Delivered: " + d.tshirt_delivered),
          h("td", null, h("div", { class: "jd-actions" }, h("button", { class: "jd-btn jd-sm", type: "button", text: "Edit", onclick: function () { edit(d); } }),
            h("button", { class: "jd-btn jd-sm jd-danger", type: "button", text: "Delete", onclick: function () {
              if (!window.confirm("Delete the donation record for " + d.name + "? The matching donation income will also be removed from the fund ledger (the audit trail keeps a note of it).")) return;
              api("/api/admin/donations/" + d.id, { method: "DELETE" }).then(function () { reload(); }, fail(pageMsg));
            } })))));
      });
    }
    search.addEventListener("input", function () { st.q = search.value; rows(); });
    rows();
    var exportBtn = h("button", { class: "jd-btn jd-sm jd-noprint", type: "button", text: "Download CSV", onclick: function () {
      var r = [["Name", "Email", "Phone", "Batch", "Contribution", "Attending", "T-shirt", "Size", "Minimum paid", "Delivered", "Recorded by"]];
      st.donations.forEach(function (d) { r.push([d.name, d.email, d.phone, d.batch, Number(d.contribution), d.attending_alumni, d.wants_tshirt, d.tshirt_size || "", d.minimum_amount_paid, d.tshirt_delivered, d.contributed_by]); });
      download("alumni-donors-" + today() + ".csv", r);
    } });
    var list = h("section", { class: "jd-panel" }, h("div", { class: "jd-toolbar" }, h("h2", { style: "margin:0", text: "Donor records" }), h("div", { class: "jd-actions" }, search, exportBtn)),
      h("div", { class: "jd-tablewrap" }, h("table", null, h("thead", null, h("tr", null, ["Donor", "Batch", "Contribution", "Attending", "T-shirt", "Payment / delivery", "Actions"].map(function (x, i) { return h("th", { class: i === 2 ? "jd-num" : "", text: x }); }))), body)), pageMsg);
    box.appendChild(h("div", { class: "jd-grid" }, form, list));
    return box;
  }

  /* ---------- fund ledger ---------- */
  function fundView() {
    var fd = st.fund || { totalFund: 0, totalExpenses: 0, remainingFund: 0, transactions: [] }, admin = st.role === "admin";
    var box = h("div");
    box.appendChild(h("div", { class: "jd-stats", style: "grid-template-columns:repeat(3,minmax(0,1fr))" }, stat("Total collected (income)", money(fd.totalFund)), stat("Total expenses", money(fd.totalExpenses)), stat("Remaining fund", money(fd.remainingFund))));
    var f = { type: select([["expense", "Expense"], ["income", "Income"]]), amount: h("input", { type: "number", min: "0.01", step: "0.01", required: true }), reason: h("input", { maxlength: "255", required: true, placeholder: "What was it for?" }), date: h("input", { type: "date", value: today(), required: true }) };
    var title = h("h2", { text: "Add ledger entry" }), msg = h("p", { class: "jd-status" });
    var save = h("button", { class: "jd-btn jd-pri", type: "submit", text: "Add entry" }), cancel = h("button", { class: "jd-btn jd-hidden", type: "button", text: "Cancel edit" });
    function reset() { st.fEditId = ""; f.type.value = "expense"; f.amount.value = ""; f.reason.value = ""; f.date.value = today(); title.textContent = "Add ledger entry"; save.textContent = "Add entry"; cancel.classList.add("jd-hidden"); }
    cancel.addEventListener("click", reset);
    var form = h("form", { class: "jd-panel jd-noprint", novalidate: true }, title, field("Type", f.type), field("Amount (\u20b9)", f.amount), field("Reason", f.reason), field("Date", f.date),
      h("div", { class: "jd-actions" }, save, cancel), msg,
      h("div", { class: "jd-notice", text: "Donations from the donor records appear here automatically as income and are changed from the Donors tab. Every change is written to the audit trail." }));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { transaction_type: f.type.value, amount: Number(f.amount.value), reason: f.reason.value.trim(), transaction_date: f.date.value };
      if (!(body.amount > 0)) return status(msg, "Enter an amount greater than zero.", false);
      if (!body.reason) return status(msg, "Reason is required.", false);
      var id = st.fEditId; save.disabled = true;
      api(id ? "/api/admin/fund/" + id : "/api/admin/fund", { method: id ? "PUT" : "POST", json: body }).then(function () {
        save.disabled = false; var done = id ? "Entry updated." : "Entry added."; reset();
        reload(function () { var m = root.querySelector(".jd-status"); if (m) status(m, done, true); });
      }, function (e) { save.disabled = false; status(msg, e.message, false); });
    });
    var typeSel = select([["all", "All entries"], ["income", "Income"], ["expense", "Expenses"]], st.ftype), search = h("input", { class: "jd-search", placeholder: "Search reason\u2026", value: st.fq, "aria-label": "Search the ledger" });
    var body = h("tbody"), pageMsg = h("p", { class: "jd-status" });
    function visible() { var q = st.fq.toLowerCase(); return fd.transactions.filter(function (x) { return (st.ftype === "all" || x.transaction_type === st.ftype) && (x.reason + " " + x.created_by).toLowerCase().indexOf(q) >= 0; }); }
    function rows() {
      clear(body);
      var list = visible();
      if (!list.length) { body.appendChild(h("tr", null, h("td", { colspan: "6", class: "jd-muted", text: "No ledger entries." }))); return; }
      list.forEach(function (x) {
        var linked = String(x.id).indexOf("donation-") === 0, acts = null;
        if (admin) acts = linked ? h("span", { class: "jd-muted", text: "From donor record" }) : h("div", { class: "jd-actions" },
          h("button", { class: "jd-btn jd-sm", type: "button", text: "Edit", onclick: function () {
            st.fEditId = x.id; f.type.value = x.transaction_type; f.amount.value = x.amount; f.reason.value = x.reason; f.date.value = x.transaction_date;
            title.textContent = "Edit ledger entry"; save.textContent = "Save changes"; cancel.classList.remove("jd-hidden"); form.scrollIntoView({ behavior: "smooth", block: "start" }); } }),
          h("button", { class: "jd-btn jd-sm jd-danger", type: "button", text: "Delete", onclick: function () {
            if (!window.confirm("Delete this ledger entry? The audit trail keeps a note of it.")) return;
            api("/api/admin/fund/" + x.id, { method: "DELETE" }).then(function () { reload(); }, fail(pageMsg)); } }));
        body.appendChild(h("tr", null, h("td", { text: x.transaction_date }), h("td", null, h("span", { class: "jd-pill " + (x.transaction_type === "income" ? "jd-income" : "jd-expense"), text: x.transaction_type })),
          h("td", { text: x.reason }), h("td", { class: "jd-num" }, h("strong", { text: (x.transaction_type === "expense" ? "\u2212" : "") + money(x.amount) })), h("td", { class: "jd-muted", text: x.created_by }), admin ? h("td", null, acts) : null));
      });
    }
    typeSel.addEventListener("change", function () { st.ftype = typeSel.value; rows(); });
    search.addEventListener("input", function () { st.fq = search.value; rows(); });
    rows();
    var tools = h("div", { class: "jd-actions jd-noprint" }, typeSel, search,
      h("button", { class: "jd-btn jd-sm", type: "button", text: "Download CSV", onclick: function () {
        var r = [["Date", "Type", "Reason", "Amount", "Recorded by"]];
        visible().forEach(function (x) { r.push([x.transaction_date, x.transaction_type, x.reason, Number(x.amount), x.created_by]); });
        r.push([]); r.push(["", "", "Total collected", Number(fd.totalFund)]); r.push(["", "", "Total expenses", Number(fd.totalExpenses)]); r.push(["", "", "Remaining fund", Number(fd.remainingFund)]);
        download("alumni-fund-ledger-" + today() + ".csv", r); } }),
      h("button", { class: "jd-btn jd-sm", type: "button", text: "Print", onclick: function () { window.print(); } }));
    typeSel.className = "jd-search"; typeSel.style.maxWidth = "170px";
    var list = h("section", { class: "jd-panel" }, h("div", { class: "jd-toolbar" }, h("h2", { style: "margin:0", text: "Fund ledger" }), tools),
      h("div", { class: "jd-tablewrap" }, h("table", null, h("thead", null, h("tr", null, ["Date", "Type", "Reason", "Amount", "Recorded by"].concat(admin ? ["Actions"] : []).map(function (x, i) { return h("th", { class: i === 3 ? "jd-num" : "", text: x }); }))), body)), pageMsg);
    box.appendChild(admin ? h("div", { class: "jd-grid" }, form, list) : list);
    return box;
  }

  /* ---------- audit trail ---------- */
  var LABEL = { "donation.create": "Donor added", "donation.update": "Donor changed", "donation.delete": "Donor deleted", "donation.self.create": "Donor submitted the form", "donation.self.update": "Donor changed their response",
    "fund.create": "Ledger entry added", "fund.update": "Ledger entry changed", "fund.delete": "Ledger entry deleted" };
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
    var body = h("tbody");
    if (!st.audit.length) body.appendChild(h("tr", null, h("td", { colspan: "4", class: "jd-muted", text: "Nothing has been recorded yet." })));
    st.audit.forEach(function (e) { body.appendChild(h("tr", null, h("td", { text: when(e.at) }), h("td", { text: e.actor }), h("td", { text: LABEL[e.action] || e.action }), h("td", { text: describe(e) }))); });
    var tools = h("div", { class: "jd-actions jd-noprint" }, h("button", { class: "jd-btn jd-sm", type: "button", text: "Download CSV", onclick: function () {
      var r = [["When", "Who", "Action", "Record", "Details"]];
      st.audit.forEach(function (e) { r.push([when(e.at), e.actor, LABEL[e.action] || e.action, e.target || "", e.detail || ""]); });
      download("alumni-fund-audit-" + today() + ".csv", r); } }), h("button", { class: "jd-btn jd-sm", type: "button", text: "Print", onclick: function () { window.print(); } }));
    return h("section", { class: "jd-panel" }, h("div", { class: "jd-toolbar" }, h("h2", { style: "margin:0", text: "Audit trail" }), tools),
      h("p", { class: "jd-hint", text: "Every donor and ledger change is recorded here with who made it and what it was before. These lines cannot be edited or deleted. The most recent 300 are shown." }),
      h("div", { class: "jd-tablewrap" }, h("table", null, h("thead", null, h("tr", null, ["When", "Who", "What happened", "Details"].map(function (x) { return h("th", { text: x }); }))), body)));
  }

  /* ---------- start ---------- */
  var tries = 0;
  (function wait() {
    if (window.JNVAuth) {
      Auth = window.JNVAuth; root.className = "jd";
      Auth.ready(function (u) { start(u); Auth.onChange(function (nu) { start(nu); }); }); // signed in or out here or in another tab
      return;
    }
    if (tries++ > 50) { root.className = "jd"; root.textContent = "This page could not start (the site sign-in script is missing)."; return; }
    setTimeout(wait, 100);
  })();
})();
