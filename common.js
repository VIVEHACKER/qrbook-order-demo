/* 세 화면(처음·주문·관리자)이 같이 쓰는 저장소, 상단 띠, 시트, 알림, 서식. */
(function () {
  "use strict";
  var D = window.QB_DATA;
  var QB = window.QB;
  var KEY = D.STORE_KEY;
  var memory = null;
  var storageBroken = false;
  var bootNote = "";

  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function num(n) { return Number(n || 0).toLocaleString("ko-KR"); }
  function won(n) { return num(n) + "원"; }
  function two(n) { return n < 10 ? "0" + n : String(n); }
  function fmtDate(iso) { var d = new Date(iso); return d.getFullYear() + "." + two(d.getMonth() + 1) + "." + two(d.getDate()); }
  function fmtDT(iso) { var d = new Date(iso); return fmtDate(iso) + " " + two(d.getHours()) + ":" + two(d.getMinutes()); }

  function readRaw() {
    try {
      return window.localStorage.getItem(KEY);
    } catch (err) {
      storageBroken = true;
      bootNote = "이 브라우저는 저장이 막혀 있어 새로 고치면 처음 상태로 돌아갑니다.";
      return null;
    }
  }

  function save(state) {
    memory = state;
    if (storageBroken) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch (err) {
      storageBroken = true;
      bootNote = "이 브라우저는 저장이 막혀 있어 새로 고치면 처음 상태로 돌아갑니다.";
      toast(bootNote);
    }
  }

  function load() {
    var raw = readRaw();
    if (raw) {
      var parsed = null;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        parsed = null;
      }
      if (QB.isValidState(parsed, D.SCHEMA)) { memory = parsed; return parsed; }
      bootNote = "저장된 내용이 맞지 않아 처음 상태로 되돌렸습니다.";
    } else if (storageBroken && memory) {
      return memory;
    }
    var fresh = D.seed();
    save(fresh);
    return fresh;
  }

  function reset() {
    if (!storageBroken) {
      try {
        window.localStorage.removeItem(KEY);
      } catch (err) {
        storageBroken = true;
      }
    }
    memory = null;
    save(D.seed());
  }

  // 다른 탭에서 저장하면 storage 이벤트가 온다. 같은 탭에서는 오지 않는다.
  function onExternalChange(cb) {
    window.addEventListener("storage", function (e) {
      if (e.key !== KEY && e.key !== null) return;
      cb(load());
    });
  }

  function takeBootNote() { var n = bootNote; bootNote = ""; return n; }

  function band(current) {
    var links = [
      ["index", "index.html", "처음 화면"],
      ["admin", "admin.html", "관리자"],
    ].filter(function (l) { return l[0] !== current; });
    return '<div class="band"><div class="band-in">' +
      '<p class="band-tag">시연용 가상 데이터</p>' +
      '<p class="band-txt">실제 결제·문자 발송 없음 · 입력한 내용은 이 브라우저에만 저장</p>' +
      '<div class="band-acts">' +
      links.map(function (l) { return '<a class="band-btn" href="' + l[1] + '">' + l[2] + "</a>"; }).join("") +
      '<button type="button" class="band-btn" data-act="reset">처음 상태로</button>' +
      "</div></div></div>";
  }

  // 판매자 표기. 상호·번호는 모두 시연용 가상 정보다.
  function bizFooter() {
    var rows = [["상호", "예시교재 총판(가상)"], ["대표", "김예시(가상)"], ["사업자등록번호", "000-00-00000(가상)"], ["통신판매업 신고", "제0000-가상-0000호"], ["연락처", "0000-0000(가상)"], ["주소", "가상시 예시구 샘플로 1(가상)"]];
    return '<footer class="biz"><div class="biz-in">' +
      '<p class="biz-h">판매·배송·환불: ' + esc(D.DISTRIBUTOR) + "</p>" +
      '<dl class="biz-dl">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" +
      '<p class="biz-note">사업자 정보는 모두 시연용 가상 정보입니다. 학원은 주문을 모아 주는 \'주문 학원\'이며 교재 대금을 받지 않습니다.</p>' +
      "</div></footer>";
  }

  function bindReset() {
    document.addEventListener("click", function (e) {
      var t = e.target.closest('[data-act="reset"]');
      if (!t) return;
      e.preventDefault();
      reset();
      window.location.replace(window.location.pathname + window.location.search);
    });
  }

  /* 알림: 화면 아래 잠깐 떴다 사라진다. 클릭을 가로막지 않는다. */
  var toastTimer = 0;
  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      el.className = "toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.hidden = true; }, 3200);
  }

  /* 시트: 아래에서 올라오는 창(넓은 화면에서는 가운데). */
  var sheetState = { opener: null, openerSel: "", onClose: null };
  function sheetOpen(opts) {
    var layer = document.getElementById("sheet");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "sheet";
      layer.className = "sheet-layer";
      document.body.appendChild(layer);
      layer.addEventListener("click", function (e) {
        if (e.target === layer || e.target.closest('[data-act="sheet-close"]')) sheetClose();
      });
    }
    var fresh = layer.hidden !== false || !layer.innerHTML;
    if (fresh) {
      sheetState.opener = document.activeElement;
      sheetState.openerSel = focusSelector(document.activeElement);
    }
    sheetState.onClose = opts.onClose || null;
    var paint = function () {
      var old = layer.querySelector(".sheet-body");
      var top = old ? old.scrollTop : 0;
      layer.innerHTML = '<section class="sheet ' + esc(opts.cls || "") + '" role="dialog" aria-modal="true" aria-labelledby="sheet-title">' +
        '<header class="sheet-head"><h2 id="sheet-title" tabindex="-1">' + esc(opts.title) + '</h2>' +
        '<button type="button" class="sheet-x" data-act="sheet-close">닫기</button></header>' +
        '<div class="sheet-body">' + opts.body + "</div>" +
        (opts.foot ? '<footer class="sheet-foot">' + opts.foot + "</footer>" : "") +
        "</section>";
      if (top) layer.querySelector(".sheet-body").scrollTop = top;
    };
    // 열린 시트를 새 내용으로 다시 그릴 때는 시트 안 키보드 포커스와 스크롤을 지킨다.
    if (fresh) paint(); else keepFocus(paint);
    layer.hidden = false;
    document.body.classList.add("has-sheet");
    if (fresh) layer.querySelector("#sheet-title").focus();
  }

  function sheetClose() {
    var layer = document.getElementById("sheet");
    if (!layer || layer.hidden) return;
    layer.hidden = true;
    layer.innerHTML = "";
    document.body.classList.remove("has-sheet");
    var cb = sheetState.onClose;
    sheetState.onClose = null;
    if (cb) cb();
    // 호출 버튼으로 돌아간다. 그 사이 화면을 다시 그렸으면 같은 식별자의 새 버튼을 찾는다.
    var back = sheetState.opener && sheetState.opener.isConnected ? sheetState.opener : (sheetState.openerSel ? document.querySelector(sheetState.openerSel) : null);
    if (back) back.focus();
    // 시트가 열린 동안 미뤄 둔 다른 탭 변경을 화면이 반영할 수 있게 알린다(받는 쪽은 keepFocus 로 그려 이 버튼을 다시 잡는다).
    document.dispatchEvent(new CustomEvent("qb:sheet-closed"));
  }

  function sheetIsOpen() { var l = document.getElementById("sheet"); return Boolean(l && !l.hidden && l.innerHTML); }

  document.addEventListener("keydown", function (e) { if (e.key === "Escape") sheetClose(); });

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function printHtml(html) {
    var root = document.getElementById("print-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "print-root";
      document.body.appendChild(root);
    }
    root.innerHTML = html;
    window.print();
  }

  // 다시 그린 뒤 같은 요소를 찾는 선택자: id, 없으면 data-act 와 나머지 data-* 묶음(버튼마다 고정된 식별자).
  function focusSelector(el) {
    if (!el || el === document.body || !el.tagName) return "";
    if (el.id) return "#" + CSS.escape(el.id);
    if (!el.dataset || !el.dataset.act) return "";
    return el.tagName.toLowerCase() + Array.from(el.attributes)
      .filter(function (a) { return a.name.indexOf("data-") === 0; })
      .map(function (a) { return "[" + a.name + '="' + CSS.escape(a.value) + '"]'; }).join("");
  }

  // 사람이 쓰는 입력 칸만 초안으로 본다. 읽기 전용(주문 주소 등)·비활성 칸은 새 값이 맞다.
  function editable(el) {
    if (el.readOnly || el.disabled) return false;
    return el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|hidden)$/.test(el.type));
  }

  // 다시 그려도 포커스와, 쓰던 입력 칸의 글자·커서를 그대로 둔다.
  function keepFocus(draw) {
    var el = document.activeElement;
    var sel = focusSelector(el);
    var typed = Boolean(sel) && editable(el);
    var val = typed ? el.value : null;
    var start = null;
    var end = null;
    if (typed) {
      try { start = el.selectionStart; end = el.selectionEnd; } catch (err) { start = null; }
    }
    var y = window.scrollY;
    draw();
    if (!sel) return;
    var again = document.querySelector(sel);
    if (!again) return;
    if (typed && editable(again) && again.value !== val) again.value = val;
    again.focus({ preventScroll: true });
    if (typed && start !== null) {
      try { again.setSelectionRange(start, end); } catch (err) { start = null; }
    }
    window.scrollTo(0, y);
  }

  function stars(n) {
    var s = "";
    for (var i = 1; i <= 5; i++) s += i <= n ? "★" : "☆";
    return '<span class="stars-view" aria-hidden="true">' + s + '</span><span class="vh">별 ' + n + "개</span>";
  }

  function badge(kind, text) { return '<span class="badge b-' + kind + '">' + esc(text) + "</span>"; }

  var SHIP_TONE = { received: "gray", preparing: "orange", shipping: "navy", done: "green", cancel_req: "red", cancelled: "gray" };
  var PAY_TONE = { waiting: "orange", paid: "green", partial: "orange", refunded: "gray", void: "gray" };
  function shipBadge(o) { return badge(SHIP_TONE[o.ship] || "gray", QB.shipLabel(o)); }
  function payBadge(o) { return badge(PAY_TONE[o.payStatus] || "gray", QB.payLabel(o)); }

  bindReset();

  window.QBApp = {
    KEY: KEY, load: load, save: save, reset: reset, onExternalChange: onExternalChange, takeBootNote: takeBootNote,
    band: band, bizFooter: bizFooter, toast: toast, sheet: { open: sheetOpen, close: sheetClose, isOpen: sheetIsOpen },
    download: download, printHtml: printHtml, keepFocus: keepFocus, esc: esc, num: num, won: won, fmtDate: fmtDate, fmtDT: fmtDT,
    stars: stars, badge: badge, shipBadge: shipBadge, payBadge: payBadge,
  };
})();
