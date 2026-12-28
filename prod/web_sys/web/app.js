/* roseWEB (cc.web) · Rosewood OS Pocket ROM.
 *
 * Inside Rosewood Desktop (the Electron shell, which enables Chromium's <webview> tag) the page
 * area hosts a real <webview partition="persist:rosewood">, so sites that refuse iframes render
 * normally and sign-ins survive restarts.
 *
 * In a plain browser (or a desk without <webview>) roseWEB never embeds a broken frame: it shows
 * its cartridge, the current address, a short note, and an "Open in a new tab" action.
 *
 * State: roseWEB remembers its last URL and interior zoom on its own origin, and also reports
 * them to the Rosewood desk with postMessage so the host can persist them:
 *   ROM  -> desk : { desk: "cc.srf", t: "rom-state", rom: "cc.web", state: { url, zoom } }
 *   desk -> ROM  : { desk: "cc.srf", t: "rom-state", state: { url, zoom } }   (restore)
 *   desk -> ROM  : { desk: "cc.srf", t: "rom-state-get" }                    (asks for a report)
 *   ROM  -> desk : { desk: "cc.srf", t: "rom-ready", rom: "cc.web", state: { url, zoom } }
 * A launch URL may also carry ?url= and ?zoom=.
 */
(function () {
  "use strict";

  var CFG = {
    kind: "web",
    id: "cc.web",
    title: "roseWEB",
    home: "https://alicebox.io",
    homeLabel: "alicebox.io",
    addressBar: true
  };
  var PARTITION = "persist:rosewood";
  var ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  var STORE_KEY = "rosewood." + CFG.id + ".state";

  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var page = $("page");
  var fallback = $("fallback");
  var errorBox = $("error");
  var urlInput = $("urlInput");
  var btnBack = $("btnBack");
  var btnFwd = $("btnFwd");
  var btnReload = $("btnReload");
  var btnHome = $("btnHome");
  var zoomLabel = $("btnZoomReset");
  var winTitle = $("winTitle");

  var state = { url: CFG.home, zoom: 1 };
  var view = null;          // the <webview>, when available
  var viewReady = false;
  var engine = "pending";
  var editingUrl = false;

  // ---------- URLs ----------
  function normalizeUrl(text) {
    var s = String(text || "").trim();
    if (!s) return "";
    if (/^about:blank$/i.test(s)) return s;
    if (/^https?:/i.test(s)) return isWebUrl(s) ? s : ""; // needs http(s):// plus a real host
    if (/^localhost(:\d+)?([\/?#]|$)/i.test(s) || /^127\.0\.0\.1(:\d+)?([\/?#]|$)/.test(s)) return "http://" + s;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return ""; // refuse javascript:, file:, data:, etc.
    if (/^[^\s]+\.[^\s]{2,}([\/?#].*)?$/.test(s) || /^[^\s]+\.[^\s]+:\d+/.test(s)) return "https://" + s;
    if (!/\s/.test(s) && /^[^\s]+\.[^\s]+/.test(s)) return "https://" + s;
    return "https://duckduckgo.com/?q=" + encodeURIComponent(s);
  }
  function isWebUrl(s) {
    // Only http(s) addresses with a real, non-empty host count (bare "http://" or "https://" do not).
    if (!/^https?:\/\//i.test(s)) return false;
    try {
      var u = new URL(s);
      return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname;
    } catch (e) { return false; }
  }
  function safeUrl(u) {
    var s = String(u || "").trim();
    if (/^about:blank$/i.test(s)) return "about:blank";
    return isWebUrl(s) ? s : "";
  }
  function prettyUrl(u) { return String(u || "").replace(/^https:\/\//, ""); }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function homeHost() { return hostOf(CFG.home); }

  // ---------- title (Window Title Bar Rule: the Alice Case name always leads) ----------
  function titleText() {
    if (CFG.kind === "web") {
      var h = hostOf(state.url);
      return h ? CFG.title + " · " + h : CFG.title;
    }
    return CFG.title;
  }
  function paintTitle() {
    var t = titleText();
    document.title = t;
    if (winTitle) winTitle.textContent = t;
  }

  // ---------- state ----------
  function readSaved() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      return o && typeof o === "object" ? o : null;
    } catch (e) { return null; }
  }
  function saveLocal() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ url: state.url, zoom: state.zoom })); } catch (e) {}
  }
  function postDesk(msg) {
    if (window.parent === window) return;
    msg.desk = "cc.srf";
    msg.rom = CFG.id;
    try { window.parent.postMessage(msg, "*"); } catch (e) {}
  }
  var reportT = 0;
  function reportState(kind) {
    saveLocal();
    clearTimeout(reportT);
    reportT = setTimeout(function () {
      postDesk({ t: kind || "rom-state", state: { url: state.url, zoom: state.zoom }, url: state.url, zoom: state.zoom, title: titleText() });
    }, kind === "rom-ready" ? 0 : 150);
  }
  function clampZoom(z) {
    z = Number(z);
    if (!isFinite(z) || z <= 0) return 1;
    return Math.max(ZOOM_STEPS[0], Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], Math.round(z * 100) / 100));
  }

  // ---------- engine detection ----------
  function webviewSupported() {
    try {
      var probe = document.createElement("webview");
      return typeof probe.setZoomFactor === "function" && typeof probe.getWebContentsId === "function";
    } catch (e) { return false; }
  }

  // ---------- painting ----------
  function paintUrl() {
    if (urlInput && !editingUrl && document.activeElement !== urlInput) urlInput.value = prettyUrl(state.url);
    var fbUrl = $("fbUrl");
    if (fbUrl) fbUrl.textContent = prettyUrl(state.url);
    var open = $("btnOpenTab");
    if (open) {
      var h = hostOf(state.url);
      if (/^about:blank$/i.test(state.url) || !h) {
        open.removeAttribute("href");
        open.textContent = "Open in a new tab";
        open.setAttribute("aria-disabled", "true");
      } else {
        open.href = state.url;
        open.removeAttribute("aria-disabled");
        open.textContent = "Open " + h + " in a new tab";
      }
    }
    var errOpen = $("errOpen");
    if (errOpen) errOpen.href = state.url;
    paintTitle();
  }
  function paintNav() {
    var back = false, fwd = false;
    if (view && viewReady) {
      try { back = view.canGoBack(); fwd = view.canGoForward(); } catch (e) {}
    }
    btnBack.hidden = !back;
    btnFwd.hidden = !fwd;
  }
  function paintZoom() {
    zoomLabel.textContent = Math.round(state.zoom * 100) + "%";
  }
  function applyZoom(z, silent) {
    state.zoom = clampZoom(z);
    if (view && viewReady) { try { view.setZoomFactor(state.zoom); } catch (e) {} }
    paintZoom();
    if (!silent) reportState();
  }
  function stepZoom(dir) {
    if (dir === "reset") return applyZoom(1);
    var cur = state.zoom, next = cur, i;
    if (dir === "in") { for (i = 0; i < ZOOM_STEPS.length; i++) if (ZOOM_STEPS[i] > cur + 0.001) { next = ZOOM_STEPS[i]; break; } }
    else { for (i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < cur - 0.001) { next = ZOOM_STEPS[i]; break; } }
    applyZoom(next);
  }

  // ---------- navigation ----------
  function setUrl(u, silent) {
    state.url = u;
    paintUrl();
    if (!silent) reportState();
  }
  function navigate(u) {
    u = safeUrl(u);
    if (!u) return;
    errorBox.hidden = true;
    setUrl(u);
    if (view) {
      try { view.src = u; } catch (e) { view.setAttribute("src", u); }
    }
  }
  function goHome() { navigate(CFG.home); }
  function reload() {
    if (!view) return;
    errorBox.hidden = true;
    try { view.reload(); } catch (e) {}
  }

  function showError(detail) {
    $("errDetail").textContent = detail || "";
    errorBox.hidden = false;
  }

  function mountWebview() {
    view = document.createElement("webview");
    view.setAttribute("partition", PARTITION);
    view.setAttribute("allowpopups", "");
    view.setAttribute("src", state.url);
    view.id = "liveView";
    page.insertBefore(view, page.firstChild);

    view.addEventListener("did-attach", function () { viewReady = true; applyZoom(state.zoom, true); paintNav(); });
    view.addEventListener("dom-ready", function () {
      if (!viewReady) viewReady = true;
      applyZoom(state.zoom, true);
      paintNav();
    });
    view.addEventListener("did-start-loading", function () { page.classList.add("is-loading"); });
    view.addEventListener("did-stop-loading", function () { page.classList.remove("is-loading"); paintNav(); });
    var nav = function (e) {
      if (e.isMainFrame === false) return;
      var u = safeUrl(e.url || (viewReady ? view.getURL() : ""));
      if (u) setUrl(u);
      errorBox.hidden = true;
      paintNav();
    };
    view.addEventListener("did-navigate", nav);
    view.addEventListener("did-navigate-in-page", nav);
    view.addEventListener("did-fail-load", function (e) {
      if (e.isMainFrame === false || e.errorCode === -3) return;
      page.classList.remove("is-loading");
      showError((e.validatedURL || state.url) + (e.errorDescription ? " · " + e.errorDescription : ""));
    });
    // Pages opened with target=_blank / window.open: keep them inside roseWEB when they are web pages.
    view.addEventListener("new-window", function (e) {
      var u = safeUrl(e.url);
      if (!u) return;
      if (CFG.kind === "web") navigate(u);
      else openInNewTab(u);
    });
    // Zoom keys pressed while focus is inside the guest page.
  }

  function useFallback() {
    engine = "fallback";
    root.setAttribute("data-rwb-engine", "fallback");
    fallback.hidden = false;
    btnReload.hidden = true; // nothing live to reload here
    paintNav();
    paintUrl();
  }

  // ---------- restore ----------
  function applyIncoming(o) {
    if (!o || typeof o !== "object") return;
    var st = o.state && typeof o.state === "object" ? o.state : o;
    if (st.zoom != null) applyZoom(st.zoom, true);
    var u = safeUrl(st.url);
    if (u && u !== state.url) navigate(u);
    saveLocal();
    paintUrl();
  }
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!d || typeof d !== "object" || d.desk !== "cc.srf") return;
    if (e.source !== window.parent) return;
    if (d.t === "rom-state" || d.t === "rom-state-restore") applyIncoming(d);
    else if (d.t === "rom-state-get") postDesk({ t: "rom-state", state: { url: state.url, zoom: state.zoom }, url: state.url, zoom: state.zoom, title: titleText() });
  });

  // ---------- tooltips (custom Rosewood tooltip; never the browser's title attribute) ----------
  var tip = $("tip");
  var tipFor = null;
  var tipTimer = 0;
  function showTip(el) {
    var text = el.getAttribute("data-tip");
    if (!text) return;
    tip.querySelector(".rw-tip-lab").textContent = text;
    tip.hidden = false;
    var r = el.getBoundingClientRect();
    var tr = tip.getBoundingClientRect();
    var x = Math.round(r.left + r.width / 2 - tr.width / 2);
    x = Math.max(6, Math.min(window.innerWidth - tr.width - 6, x));
    var y = Math.round(r.bottom + 7);
    if (y + tr.height > window.innerHeight - 6) y = Math.round(r.top - tr.height - 7);
    tip.style.left = x + "px";
    tip.style.top = y + "px";
    tipFor = el;
  }
  function hideTip() { clearTimeout(tipTimer); tip.hidden = true; tipFor = null; }
  document.addEventListener("pointerover", function (e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-tip]") : null;
    if (!el || el === tipFor) return;
    hideTip();
    tipTimer = setTimeout(function () { showTip(el); }, 420);
  });
  document.addEventListener("pointerout", function (e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-tip]") : null;
    if (el) hideTip();
  });
  document.addEventListener("pointerdown", hideTip, true);
  document.addEventListener("focusin", function (e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-tip]") : null;
    if (el && el.matches(":focus-visible")) showTip(el);
  });
  document.addEventListener("focusout", hideTip);

  // ---------- toast ----------
  var toastT = 0;
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.hidden = true; }, 2200);
  }

  function openInNewTab(u) {
    u = safeUrl(u);
    if (!u || /^about:blank$/i.test(u)) return;
    var a = document.createElement("a");
    a.href = u;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---------- shortcuts panel ----------
  var keys = $("keys");
  function toggleKeys(force) {
    var open = force != null ? force : keys.hidden;
    keys.hidden = !open;
  }

  // ---------- wiring ----------
  btnBack.addEventListener("click", function () { if (view && viewReady && view.canGoBack()) view.goBack(); });
  btnFwd.addEventListener("click", function () { if (view && viewReady && view.canGoForward()) view.goForward(); });
  btnReload.addEventListener("click", reload);
  if (btnHome) btnHome.addEventListener("click", goHome);
  $("btnZoomOut").addEventListener("click", function () { stepZoom("out"); });
  $("btnZoomIn").addEventListener("click", function () { stepZoom("in"); });
  zoomLabel.addEventListener("click", function () { stepZoom("reset"); });
  $("btnRetry").addEventListener("click", reload);

  $("btnPop").addEventListener("click", function () {
    // With "noopener", window.open always returns null even when the tab opens, so never
    // read that null as "blocked". Open through a real link instead.
    openInNewTab(state.url);
  });

  if (urlInput) {
    urlInput.addEventListener("focus", function () { editingUrl = true; urlInput.select(); });
    urlInput.addEventListener("blur", function () { editingUrl = false; paintUrl(); });
    urlInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        var u = normalizeUrl(urlInput.value);
        if (!u) { toast("That address cannot be opened."); return; }
        editingUrl = false;
        urlInput.value = prettyUrl(u);
        navigate(u);
        if (engine === "fallback") {
          // Plain browser: take the person straight to the page in a new tab.
          openInNewTab(u);
        }
        urlInput.blur();
      } else if (e.key === "Escape") {
        e.preventDefault();
        editingUrl = false;
        paintUrl();
        urlInput.blur();
      }
    });
  }

  document.addEventListener("keydown", function (e) {
    var mod = e.ctrlKey || e.metaKey;
    var k = e.key;
    if (e.altKey && !mod && k === "ArrowLeft") { e.preventDefault(); btnBack.click(); return; }
    if (e.altKey && !mod && k === "ArrowRight") { e.preventDefault(); btnFwd.click(); return; }
    if (e.altKey && !mod && k === "Home") { e.preventDefault(); goHome(); return; }
    if (mod && !e.altKey && (k === "r" || k === "R")) { if (view) { e.preventDefault(); reload(); } return; }
    if (mod && !e.altKey && (k === "l" || k === "L") && urlInput) { e.preventDefault(); urlInput.focus(); return; }
    if (mod && (k === "=" || k === "+" )) { if (view) { e.preventDefault(); stepZoom("in"); } return; }
    if (mod && k === "-") { if (view) { e.preventDefault(); stepZoom("out"); } return; }
    if (mod && k === "0") { if (view) { e.preventDefault(); stepZoom("reset"); } return; }
    if (k === "F5") { if (view) { e.preventDefault(); reload(); } return; }
    if (k === "Escape") {
      hideTip();
      if (!keys.hidden) { toggleKeys(false); return; }
    }
    var typing = e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.isContentEditable);
    if (!typing && !mod && !e.altKey && (k === "?" || (k === "/" && mod))) { e.preventDefault(); toggleKeys(); }
  });

  // ---------- boot ----------
  function boot() {
    var saved = readSaved() || {};
    var q = new URLSearchParams(location.search);
    var u = safeUrl(q.get("url")) || safeUrl(saved.url) || CFG.home;
    state.url = u;
    state.zoom = clampZoom(q.get("zoom") != null ? q.get("zoom") : (saved.zoom != null ? saved.zoom : 1));
    paintZoom();
    paintUrl();

    if (webviewSupported()) {
      engine = "webview";
      root.setAttribute("data-rwb-engine", "webview");
      fallback.hidden = true;
      mountWebview();
    } else {
      useFallback();
    }
    reportState("rom-ready");
  }

  // Small surface for tests and for the Rosewood desk.
  window.__rosewoodWebRom = {
    id: CFG.id,
    engine: function () { return engine; },
    state: function () { return { url: state.url, zoom: state.zoom }; },
    navigate: navigate,
    home: goHome,
    zoom: stepZoom,
    restore: applyIncoming,
    view: function () { return view; }
  };

  // Electron registers the <webview> element only after parsing finishes, so decide the
  // engine once the document is ready rather than while this script is still loading.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
