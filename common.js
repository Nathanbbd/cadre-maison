/* ==========================================================================
   common.js : code partagé par toutes les pages du cadre.
   ES5 uniquement (pas de let/const/=>) : le cadre tourne sur un WebView
   Android 6. Chaque page le charge avec <script src="common.js"></script>
   AVANT son propre script.

   Fournit (en global) :
     CADRE_LAT, CADRE_LON       coordonnées de la maison (thème, météo, marées)
     el, pad, hhmm              petits utilitaires DOM / format
     parseLocal(s)              "2026-12-20" ou "2026-12-20T15:30" en heure LOCALE
     sunTimes(date, lat, lon)   lever / coucher du soleil
     currentTheme(), applyTheme()
     cput, cget, jget           cache hors ligne + requête JSON avec repli
     fitStage(id)               met la scène 1280x800 à l'échelle de l'écran
     cadreSlide(id, opts)       cycle de vie d'une slide (rafraîchissement + mode éco)
   ========================================================================== */

var CADRE_LAT = 47.1375, CADRE_LON = -2.1876;   /* La Plaine-sur-Mer */

function el(id) { return document.getElementById(id); }
function pad(n) { return n < 10 ? "0" + n : "" + n; }
function hhmm(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

/* Les API renvoient des heures locales sans fuseau ("2026-12-20T15:30").
   new Date("…T15:30") les lit en UTC sur les vieux WebView : on découpe à la main. */
function parseLocal(s) {
  var p = String(s).split(/[-T: ]/);
  return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1, +p[3] || 0, +p[4] || 0, +p[5] || 0);
}

/* ---------- lever / coucher du soleil (algorithme de l'Almanac, ±1 min) ---------- */
function sunTimes(date, lat, lon) {
  var rad = Math.PI / 180, deg = 180 / Math.PI;
  var y = date.getFullYear(), mo = date.getMonth(), da = date.getDate();
  var N = Math.round((Date.UTC(y, mo, da) - Date.UTC(y, 0, 0)) / 86400000);   /* jour de l'année */
  function calc(isRise) {
    var lngHour = lon / 15, t = N + ((isRise ? 6 : 18) - lngHour) / 24, M = (0.9856 * t) - 3.289;
    var L = M + (1.916 * Math.sin(rad * M)) + (0.020 * Math.sin(rad * 2 * M)) + 282.634; L = (L % 360 + 360) % 360;
    var RA = deg * Math.atan(0.91764 * Math.tan(rad * L)); RA = (RA % 360 + 360) % 360;
    RA = (RA + (Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90)) / 15;
    var sinDec = 0.39782 * Math.sin(rad * L), cosDec = Math.cos(Math.asin(sinDec));
    var cosH = (Math.cos(rad * 90.833) - (sinDec * Math.sin(rad * lat))) / (cosDec * Math.cos(rad * lat));
    if (cosH > 1 || cosH < -1) return null;
    var H = (isRise ? 360 - deg * Math.acos(cosH) : deg * Math.acos(cosH)) / 15;
    var UT = ((H + RA - (0.06571 * t) - 6.622 - lngHour) % 24 + 24) % 24;
    var d = new Date(Date.UTC(y, mo, da, 0, 0, 0));
    d.setUTCMinutes(Math.round(UT * 60));
    return d;
  }
  return { rise: calc(true), set: calc(false) };
}

/* ---------- thème clair / sombre (même minute sur toutes les slides) ---------- */
function currentTheme() {
  var ov = (location.search.match(/theme=(light|dark)/) || [])[1];
  if (ov) return ov;   /* ?theme=light ou ?theme=dark pour prévisualiser */
  var now = new Date(), s = sunTimes(now, CADRE_LAT, CADRE_LON);
  if (!s.rise || !s.set) { var h = now.getHours(); return (h >= 8 && h < 20) ? "light" : "dark"; }
  return (now >= s.rise && now < s.set) ? "light" : "dark";
}
function applyTheme() { document.documentElement.setAttribute("data-theme", currentTheme()); }

/* ---------- cache hors ligne ---------- */
function cput(k, s) { try { localStorage.setItem("cad_" + k, '{"t":' + Date.now() + ',"s":' + JSON.stringify(s) + '}'); } catch (e) {} }
function cget(k) { try { var r = localStorage.getItem("cad_" + k); return r ? JSON.parse(r) : null; } catch (e) { return null; } }

/* jget(clé, url, ok) : GET JSON.
   ok(données, périmé, horodatage) est appelé avec la réponse fraîche, ou avec
   la copie en cache (périmé = true) si le réseau échoue.
   Si rien n'est disponible (ni réseau ni cache), nouvel essai toutes les minutes. */
var JGET_RETRY = {};
function jget(key, url, ok) {
  var x = new XMLHttpRequest(), done = false;
  function retry() {
    if (JGET_RETRY[key]) return;
    JGET_RETRY[key] = setTimeout(function () { JGET_RETRY[key] = null; jget(key, url, ok); }, 60000);
  }
  function fb() {
    if (done) return; done = true;
    var c = cget(key);
    if (c) { try { ok(JSON.parse(c.s), true, c.t); return; } catch (e) {} }
    retry();
  }
  try { x.open("GET", url); } catch (e) { fb(); return; }
  x.timeout = 12000;
  x.onload = function () {
    if (x.status === 200) {
      try { var d = JSON.parse(x.responseText); done = true; cput(key, x.responseText); ok(d, false, Date.now()); return; } catch (e) {}
    }
    fb();
  };
  x.onerror = fb; x.ontimeout = fb;
  try { x.send(); } catch (e) { fb(); }
}

/* ---------- mise à l'échelle de la scène 1280x800 ---------- */
function fitStage(id) {
  var s = Math.min(window.innerWidth / 1280, window.innerHeight / 800), st = el(id || "stage").style;
  st.webkitTransform = st.transform = "scale(" + s + ")";
  st.left = ((window.innerWidth - 1280 * s) / 2) + "px";
  st.top = ((window.innerHeight - 800 * s) / 2) + "px";
}

/* ---------- cycle de vie d'une slide + mode éco ----------
   cadreSlide("marees", { render: fn, load: fn, refreshMin: 30 })
   - render() est appelé à chaque changement de minute ;
   - load() toutes les refreshMin minutes ;
   - quand la slide est cachée (le shell index.html envoie {type:"actif"}),
     on ne fait plus rien ; à son retour à l'écran, on redessine tout de suite
     et on recharge les données si elles ont plus de refreshMin minutes.
   Ouverte seule (hors du shell), la slide est considérée comme visible. */
function cadreSlide(id, opts) {
  var visible = true, lastLoad = 0, refreshMs = (opts.refreshMin || 15) * 60000;
  function doRender() { applyTheme(); if (opts.render) opts.render(); }
  function doLoad() { lastLoad = Date.now(); if (opts.load) opts.load(); }

  window.CADRE_VISIBLE = function () { return visible; };
  window.addEventListener("message", function (e) {
    if (!e.data || e.data.type !== "actif") return;
    var vis = e.data.value === id;
    if (vis === visible) return;
    visible = vis;
    if (vis) { doRender(); if (Date.now() - lastLoad >= refreshMs) doLoad(); }
  });

  window.onresize = function () { fitStage(); };
  fitStage();
  doRender();
  doLoad();
  (function tick() {
    setTimeout(function () { if (visible) doRender(); tick(); }, 60000 - (Date.now() % 60000) + 50);
  })();
  setInterval(function () { if (visible) doLoad(); }, refreshMs);
}

/* ---------- marées (format du Worker maree) ----------
   tideExtrema(payload) → [{type:"PM"|"BM", height, coef, date}] trié
   tideHeight(ext, date) → hauteur d'eau estimée (interpolation en cosinus), ou null */
function tideExtrema(payload) {
  var out = [];
  for (var i = 0; i < payload.data.length; i++) {
    var day = payload.data[i];
    for (var j = 0; j < day.extrema.length; j++) {
      var e = day.extrema[j];
      out.push({ type: e.type, height: e.height, coef: e.coef, date: parseLocal(day.date + "T" + e.time) });
    }
  }
  out.sort(function (a, b) { return a.date - b.date; });
  return out;
}
function tideHeight(ext, t) {
  for (var i = 0; i < ext.length - 1; i++) {
    var a = ext[i], b = ext[i + 1];
    if (t >= a.date && t <= b.date) {
      var f = (t - a.date) / (b.date - a.date);
      return a.height + (b.height - a.height) * (1 - Math.cos(Math.PI * f)) / 2;
    }
  }
  return null;
}
