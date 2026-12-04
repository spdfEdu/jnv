/* JNV MSD alumni meet donation form (member page). Needs signin.js (window.JNVAuth): the sign-in and the API address come from there,
   so nothing is set up on this page. Each signed-in alumnus sees and saves only their own response. */
(function () {
  "use strict";
  var root = document.getElementById("jnv-contribute");
  if (!root) return;
  var Auth = null;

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
  function loginUrl() { return (Auth && Auth.config && Auth.config.login) || "/p/login.html"; }
  function show(node) { clear(root); root.className = "jd jd-narrow"; root.appendChild(node); }
  function head() {
    return h("div", null, h("div", { class: "jd-eyebrow", text: "JNVMSD \u00b7 Alumni Meet" }),
      h("h1", { text: "Your contribution, your reunion." }),
      h("p", { class: "jd-sub", text: "Complete your alumni meet response and contribution details below. This is your personal form; you will only see and update your own submission." }));
  }
  function panel() { var p = h("section", { class: "jd-panel" }); for (var i = 0; i < arguments.length; i++) addOne(p, arguments[i]); return p; }
  function page(inner) { show(h("div", null, head(), h("div", { style: "height:18px" }), inner)); }
  function message(title, text, withLogin, retry) {
    page(panel(h("h2", { text: title }), h("p", { class: "jd-hint", text: text }),
      h("div", { class: "jd-actions" },
        withLogin ? h("a", { class: "jd-btn jd-pri", href: loginUrl(), style: "text-decoration:none;display:inline-flex;align-items:center", text: "Sign in" }) : null,
        retry ? h("button", { class: "jd-btn", type: "button", text: "Try again", onclick: retry }) : null)));
  }

  /* ---------- the screens ---------- */
  function load(user) {
    if (!user) return message("Sign-in required", "Please sign in with your alumni profile (search your name on the sign-in page, then confirm with Google). Your donation form is for signed-in alumni only.", true);
    page(panel(h("p", { class: "jd-center jd-sub", text: "Loading your form..." })));
    Auth.api("/api/donation/me").then(function (d) {
      if (!d.profile) return message("No alumni profile yet", "No alumni profile is linked to this account. Please complete your registration on the sign-in page first.", true);
      if (!d.profile.approved) return message("Waiting for approval", "Your alumni profile is awaiting approval. You can submit this form after it is approved.", false);
      form(d);
    }, function (e) { message("Could not open the form", e.message, false, function () { load(user); }); });
  }

  function form(d) {
    var pr = d.profile, don = d.donation, locked = !!(don && don.locked);
    function item(label, val) { return h("div", { class: "jd-pi" }, h("small", { text: label }), h("strong", { text: val })); }
    var attending = h("select", { id: "jd-att", required: true }, h("option", { value: "Yes", text: "Yes" }), h("option", { value: "No", text: "No" }));
    var wants = h("select", { id: "jd-want", required: true }, h("option", { value: "No", text: "No" }), h("option", { value: "Yes", text: "Yes" }));
    var size = h("select", { id: "jd-size" }, h("option", { value: "", text: "Select size" }));
    ["XS", "S", "M", "L", "XL", "XXL", "XXXL"].forEach(function (s) { size.appendChild(h("option", { value: s, text: s })); });
    var amount = h("input", { id: "jd-amt", type: "number", min: "0", max: "10000000", step: "0.01", required: true, inputmode: "decimal" });
    amount.value = "0";
    if (don) { attending.value = don.attending_alumni || "Yes"; wants.value = don.wants_tshirt || "No"; size.value = don.tshirt_size || ""; amount.value = String(Number(don.contribution || 0)); }
    if (locked) amount.disabled = true;
    var sizeField = h("div", { class: "jd-field", hidden: true }, h("label", { for: "jd-size", text: "Choose your T-shirt size" }), size);
    function toggleSize() { var yes = wants.value === "Yes"; sizeField.hidden = !yes; size.required = yes; if (!yes) size.value = ""; }
    wants.addEventListener("change", toggleSize); toggleSize();
    var status = h("p", { class: "jd-status", "aria-live": "polite" });
    var btn = h("button", { class: "jd-btn jd-pri jd-full", type: "submit", text: don ? "Update my response" : "Submit my response" });
    var f = h("form", { novalidate: true },
      h("h2", { text: "Alumni meet response" }),
      h("div", { class: "jd-row" }, h("div", { class: "jd-field" }, h("label", { for: "jd-att", text: "Will you attend the alumni meet?" }), attending),
        h("div", { class: "jd-field" }, h("label", { for: "jd-want", text: "Would you like a reunion T-shirt?" }), wants)),
      sizeField,
      h("div", { class: "jd-field" }, h("label", { for: "jd-amt", text: "Your contribution amount" }),
        h("div", { class: "jd-amount" }, h("span", { text: "\u20b9" }), amount),
        h("div", { class: "jd-hint", text: locked ? "An admin has confirmed your payment, so the amount is locked. To change it, please contact an admin. You can still change your other answers." : "Enter the amount you are contributing. No fund balance, other donations or transaction records are shown on this page." })),
      btn, status);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var n = Number(amount.value);
      if (wants.value === "Yes" && !size.value) { status.textContent = "Choose a T-shirt size."; status.className = "jd-status jd-error"; return; }
      if (!isFinite(n) || n < 0) { status.textContent = "Enter a valid contribution amount."; status.className = "jd-status jd-error"; return; }
      btn.disabled = true; btn.textContent = "Submitting..."; status.textContent = ""; status.className = "jd-status";
      var payload = { data: { attending_alumni: attending.value, contribution: n, wants_tshirt: wants.value, tshirt_size: wants.value === "Yes" ? size.value : null } };
      Auth.api("/api/donation/me", { method: "PUT", json: payload }).then(function (r) {
        status.textContent = r.message || "Your response has been saved."; status.className = "jd-status jd-success";
        btn.disabled = false; btn.textContent = "Update my response";
      }, function (e) { status.textContent = e.message; status.className = "jd-status jd-error"; btn.disabled = false; btn.textContent = don ? "Update my response" : "Submit my response"; });
    });
    page(panel(
      h("h2", { text: "Your profile" }),
      h("div", { class: "jd-profile" }, item("Name", pr.name || "\u2014"), item("Batch", pr.batch || "\u2014"), item("Email", pr.email || "\u2014"),
        h("div", { class: "jd-pi" }, h("small", { text: "Phone" }), pr.phone ? h("strong", { text: pr.phone }) : h("a", { href: loginUrl() + "#edit", text: "Add phone to your profile" }))),
      f,
      h("div", { class: "jd-notice", text: "Your name, email, batch and phone number are taken from your approved alumni profile and cannot be changed here. To update them, edit your profile on the main website. Admins will manage payment confirmation and T-shirt delivery separately." })));
  }

  /* ---------- start ---------- */
  var tries = 0;
  (function wait() {
    if (window.JNVAuth) {
      Auth = window.JNVAuth;
      root.className = "jd jd-narrow";
      Auth.ready(function (u) { load(u); Auth.onChange(function (nu) { load(nu); }); }); // signed in or out here or in another tab
      return;
    }
    if (tries++ > 50) { root.className = "jd jd-narrow"; root.textContent = "The form could not start (the site sign-in script is missing)."; return; }
    setTimeout(wait, 100);
  })();
})();
