/* 주문몰 계산 규칙. 화면(DOM)을 건드리지 않는다. 브라우저는 window.QB, Node 는 require 로 쓴다.
   상태를 바꾸는 함수는 받은 객체를 고치지 않고 새 객체를 돌려준다. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.QB = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  var CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/;
  var GRADES = ["초1", "초2", "초3", "초4", "초5", "초6", "중1", "중2", "중3", "고1", "고2", "고3"];
  var OTP_TTL_MS = 3 * 60 * 1000;
  var LOCK_LIMIT = 5;
  var LOCK_MS = 10 * 60 * 1000;
  var PIN_LOCK_MS = 30 * 60 * 1000;
  var PARCEL_FEE = 3000;
  var DEMO_OTP = "482913";

  var SHIP_LABEL = { received: "배송 전", preparing: "배송 준비", shipping: "배송 중", done: "수령 완료", cancel_req: "취소 요청", cancelled: "취소됨" };
  var PAY_LABEL = { waiting: "입금 대기", paid: "결제 완료", partial: "부분 환불", refunded: "환불 완료", void: "주문 취소" };
  var PAY_METHOD = { card: "카드", bank: "계좌이체", vbank: "가상계좌", easy: "간편결제" };
  var STOCK_LABEL = { on: "판매 중", out: "품절", soon: "입고 예정" };
  var RECEIVE_LABEL = { pickup: "학원 수령", parcel: "택배" };
  var BUYER_LABEL = { guardian: "보호자", student14: "학생 본인(만 14세 이상)", student13: "학생 본인(만 14세 미만)" };

  // 배송·결제 상태 전이 표. 배송은 앞으로만 간다(취소 요청을 되돌리는 경우만 예외).
  var FLOW = {
    received: ["preparing", "shipping", "done", "cancel_req", "cancelled"],
    preparing: ["shipping", "done", "cancel_req", "cancelled"],
    shipping: ["done"],
    done: [],
    cancel_req: ["cancelled", "received", "preparing"],
    cancelled: [],
    waiting: ["paid", "void"],
    paid: ["partial", "refunded"],
    partial: ["partial", "refunded"],
    refunded: [],
    void: [],
  };

  var PRICE_NOTE = "포인트·사은품 같은 경제상 이익까지 합쳐도 정가의 15%를 넘을 수 없습니다.";
  var PRICE_LIMIT_MSG = "도서정가제: 가격 할인은 정가의 10%까지입니다.";
  var SECOND_FACTOR_MSG = "남의 주문을 볼 수 없게 인증을 한 번 더 합니다.";
  var LOCK_NOTE = "틀린 횟수가 쌓이면 잠시 잠가 남의 주문을 볼 수 없게 합니다.";
  var MINOR_NOTE = "미성년자가 법정대리인 동의 없이 한 주문은 본인이나 법정대리인이 취소할 수 있습니다.";
  var RETURN_NOTE = "보낸 교재는 반품이 도착한 날, 출고 전 주문은 취소를 접수한 날부터 3영업일 안에 환불합니다.";
  var SHIPPED_NOTE = "이미 보낸 교재는 받으신 뒤 반품으로 처리합니다.";
  var RETURN_RULE = "받은 날부터 7일 안에 반품할 수 있습니다. 내용 확인을 위해 포장을 뜯은 것만으로는 거절하지 않으며, 필기 등으로 가치가 크게 줄었으면 반품이 제한될 수 있습니다. 교재에 하자가 있으면 기간이 더 깁니다.";
  var CANCEL_NOW_NOTE = "출고 전이라 바로 취소됩니다.";

  function sum(list, fn) { return list.reduce(function (s, x) { return s + fn(x); }, 0); }
  function digits(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }
  function pad(n, w) { var s = String(n); while (s.length < w) s = "0" + s; return s; }

  function defaultRandom() {
    var c = typeof globalThis !== "undefined" ? globalThis.crypto : null;
    if (c && c.getRandomValues) {
      var a = new Uint32Array(1);
      c.getRandomValues(a);
      return a[0] / 4294967296;
    }
    return Math.random();
  }

  /* ---------- 학원 코드 ---------- */

  function isValidCode(code) { return CODE_RE.test(String(code || "")); }

  // existing: 이미 쓴 코드(현재+예전) 목록. rnd: 0 이상 1 미만을 돌려주는 함수(시험에서 바꿔 끼운다).
  function newAcademyCode(existing, rnd) {
    var taken = new Set(Array.from(existing || []).map(function (c) { return String(c).toUpperCase(); }));
    var r = typeof rnd === "function" ? rnd : defaultRandom;
    for (var tries = 0; tries < 500; tries++) {
      var s = "";
      for (var i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(r() * CODE_CHARS.length) % CODE_CHARS.length];
      if (!taken.has(s)) return s;
    }
    throw new Error("겹치지 않는 학원 코드를 찾지 못했습니다.");
  }

  function allCodes(state) {
    var out = [];
    state.academies.forEach(function (a) { out.push(a.code); (a.oldCodes || []).forEach(function (c) { out.push(c); }); });
    return out;
  }

  // 주문 주소의 코드로 학원을 찾는다. status: ok | inactive | moved | missing
  function academyByCode(state, code) {
    var c = String(code || "").trim().toUpperCase();
    if (!c) return { status: "missing", academy: null };
    var a = state.academies.find(function (x) { return x.code === c; });
    if (a) return { status: a.active ? "ok" : "inactive", academy: a };
    var old = state.academies.find(function (x) { return (x.oldCodes || []).indexOf(c) >= 0; });
    return { status: old ? "moved" : "missing", academy: null };
  }

  function gradeIndex(g) { var i = GRADES.indexOf(g); return i < 0 ? 99 : i; }

  function visibleCourses(state, code, grade) {
    var found = academyByCode(state, code);
    if (found.status !== "ok") return [];
    return state.courses
      .filter(function (c) { return c.academyId === found.academy.id && (!grade || c.grade === grade); })
      .slice()
      .sort(function (a, b) { return gradeIndex(a.grade) - gradeIndex(b.grade); });
  }

  function gradesFor(state, code) {
    var seen = [];
    visibleCourses(state, code).forEach(function (c) { if (seen.indexOf(c.grade) < 0) seen.push(c.grade); });
    return seen.sort(function (a, b) { return gradeIndex(a) - gradeIndex(b); });
  }

  /* ---------- 가격 ---------- */

  function discountRate(list, sale) {
    return Math.round(((list - sale) / list) * 10000) / 100;
  }

  // 정가 대비 판매가 검사. 90% 정확히는 통과, 그보다 낮으면 실패.
  function priceCheck(list, sale) {
    var L = Number(list);
    var S = Number(sale);
    if (!Number.isInteger(L) || L <= 0) return { ok: false, discountRate: null, message: "정가를 원 단위 숫자로 넣어 주세요." };
    if (!Number.isInteger(S) || S <= 0) return { ok: false, discountRate: null, message: "판매가를 원 단위 숫자로 넣어 주세요." };
    var rate = discountRate(L, S);
    if (S > L) return { ok: false, discountRate: rate, message: "판매가는 정가보다 높을 수 없습니다." };
    if (S * 10 < L * 9) return { ok: false, discountRate: rate, message: PRICE_LIMIT_MSG };
    return { ok: true, discountRate: rate, message: rate === 0 ? "정가 판매" : "할인 " + rate + "%" };
  }

  function orderable(book) { return Boolean(book) && book.stock !== "out"; }

  /* ---------- 장바구니(학원별) ---------- */

  function cartKey(academyId) { return "a:" + academyId; }

  function cartFor(carts, academyId) { return (carts && carts[cartKey(academyId)]) || []; }

  function withCart(carts, academyId, list) {
    var next = Object.assign({}, carts || {});
    if (list.length) next[cartKey(academyId)] = list;
    else delete next[cartKey(academyId)];
    return next;
  }

  function addToCart(carts, academyId, item) {
    var list = cartFor(carts, academyId);
    var qty = Math.max(1, Math.floor(Number(item.qty) || 1));
    var i = list.findIndex(function (x) { return x.bookId === item.bookId && x.courseId === item.courseId; });
    var next = i >= 0
      ? list.map(function (x, j) { return j === i ? Object.assign({}, x, { qty: Math.min(99, x.qty + qty) }) : x; })
      : list.concat([{ bookId: item.bookId, courseId: item.courseId, qty: qty }]);
    return withCart(carts, academyId, next);
  }

  function setCartQty(carts, academyId, bookId, courseId, qty) {
    var q = Math.floor(Number(qty) || 0);
    var list = cartFor(carts, academyId)
      .map(function (x) { return x.bookId === bookId && x.courseId === courseId ? Object.assign({}, x, { qty: Math.min(99, q) }) : x; })
      .filter(function (x) { return x.qty > 0; });
    return withCart(carts, academyId, list);
  }

  function clearCart(carts, academyId) { return withCart(carts, academyId, []); }

  // 강좌의 필수 교재 중 장바구니에 없는 것을 담는다. 품절은 건너뛴다.
  function addRequired(carts, academyId, course, books) {
    var byId = {};
    (books || []).forEach(function (b) { byId[b.id] = b; });
    var have = cartFor(carts, academyId);
    var next = carts;
    var added = [];
    var skipped = [];
    course.items.filter(function (it) { return it.required; }).forEach(function (it) {
      var b = byId[it.bookId];
      if (!orderable(b)) { skipped.push(it.bookId); return; }
      if (have.some(function (x) { return x.bookId === it.bookId && x.courseId === course.id; })) return;
      next = addToCart(next, academyId, { bookId: it.bookId, courseId: course.id, qty: 1 });
      added.push(it.bookId);
    });
    return { carts: next, added: added, skipped: skipped };
  }

  // 담은 뒤에 관리자가 지정 교재를 빼거나 품절로 바꿀 수 있으므로, 줄마다 지금 기준으로 다시 본다.
  var CART_PROBLEM = { book: "교재 정보가 없어졌습니다", course: "강좌가 없어졌습니다", academy: "이 학원 강좌가 아닙니다", detached: "학원이 지정 교재에서 뺐습니다", out: "품절" };
  var CHANGED_MSG = "교재 정보가 바뀌었습니다. 다시 확인해 주세요.";

  function lineProblem(academyId, x, b, c) {
    if (!b) return "book";
    if (!c) return "course";
    if (c.academyId !== academyId) return "academy";
    if (!c.items.some(function (it) { return it.bookId === x.bookId; })) return "detached";
    if (!orderable(b)) return "out";
    return "";
  }

  function cartLines(state, academyId, carts) {
    return cartFor(carts, academyId).map(function (x) {
      var b = state.books.find(function (bk) { return bk.id === x.bookId; }) || null;
      var c = state.courses.find(function (cs) { return cs.id === x.courseId; }) || null;
      var problem = lineProblem(academyId, x, b, c);
      return {
        bookId: x.bookId, courseId: x.courseId, courseName: c ? c.name : "", grade: c ? c.grade : "",
        title: b ? b.title : "(없어진 교재)", publisher: b ? b.publisher : "", qty: x.qty, unit: b ? b.sale : 0, list: b ? b.list : 0,
        stock: b ? b.stock : "out", problem: problem, problemText: problem ? CART_PROBLEM[problem] : "", available: !problem,
      };
    });
  }

  // 화면에 보여 준 장바구니와 지금 장바구니가 같은지 비교하는 표식(교재·강좌·수량·단가·문제·배송비).
  function cartSignature(lines, fee) {
    return JSON.stringify([fee || 0, (lines || []).map(function (l) { return [l.bookId, l.courseId, l.qty, l.unit, l.problem || ""]; })]);
  }

  // 주문 확정 직전 검사. expect 를 주면 그때 본 장바구니와 달라졌는지도 본다.
  // 돌려줌: { ok, reason: academy|changed|problem|empty, message, lines, problems, signature, fee }
  function checkCart(state, academyId, receive, expect) {
    var academy = state.academies.find(function (a) { return a.id === academyId; });
    if (!academy || !academy.active) return { ok: false, reason: "academy", message: "주문을 받지 않는 학원입니다. 학원에 새 주소를 문의해 주세요.", lines: [], problems: [], signature: "", fee: 0 };
    var lines = cartLines(state, academyId, state.device.carts);
    var fee = shippingFee(academy, receive);
    var sig = cartSignature(lines, fee);
    var problems = lines.filter(function (l) { return l.problem; }).map(function (l) { return { bookId: l.bookId, courseId: l.courseId, title: l.title, reason: l.problem, message: l.problemText }; });
    var base = { lines: lines, problems: problems, signature: sig, fee: fee };
    if (expect != null && expect !== sig) return Object.assign({ ok: false, reason: "changed", message: CHANGED_MSG }, base);
    if (problems.length) return Object.assign({ ok: false, reason: "problem", message: "주문할 수 없는 교재가 있습니다: " + problems.map(function (p) { return p.title + "(" + p.message + ")"; }).join(", ") }, base);
    if (!lines.length) return Object.assign({ ok: false, reason: "empty", message: "장바구니가 비었습니다." }, base);
    return Object.assign({ ok: true, reason: "", message: "" }, base);
  }

  /* ---------- 금액 ---------- */

  function orderTotal(lines, shipping) {
    var subtotal = 0;
    var count = 0;
    (lines || []).forEach(function (l) {
      var q = Math.max(0, Math.floor(Number(l.qty) || 0));
      var u = Math.max(0, Math.floor(Number(l.unit) || 0));
      subtotal += q * u;
      count += q;
    });
    var fee = Math.max(0, Math.floor(Number(shipping) || 0));
    return { subtotal: subtotal, shipping: fee, total: subtotal + fee, count: count };
  }

  function shippingFee(academy, receive) {
    return receive === "parcel" && academy && academy.parcel ? PARCEL_FEE : 0;
  }

  /* ---------- 입력 검사 ---------- */

  function isPhone(p) { return /^01[016789]\d{7,8}$/.test(digits(p)); }

  function normalizePhone(p) {
    var d = digits(p);
    if (!isPhone(d)) return null;
    return d.length === 11 ? d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7) : d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
  }

  function maskPhone(p) {
    var d = digits(p);
    if (d.length === 11) return d.slice(0, 3) + "-****-" + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + "-***-" + d.slice(6);
    return d ? d.replace(/\d/g, "*") : "";
  }

  function validateOrderForm(form, academy) {
    var f = form || {};
    var e = {};
    if (f.buyer === "student13") e.buyer = "만 14세 미만은 보호자가 주문해 주세요.";
    else if (f.buyer !== "guardian" && f.buyer !== "student14") e.buyer = "주문하는 분을 골라 주세요.";
    else if (f.buyer === "student14" && !f.agreeMinor) e.agreeMinor = "미성년자 주문 취소 안내를 읽고 확인에 표시해 주세요.";
    if (String(f.guardianName || "").trim().length < 2) e.guardianName = "이름을 2자 이상 넣어 주세요.";
    if (!isPhone(f.guardianPhone)) e.guardianPhone = "휴대폰 번호 형식이 맞지 않습니다. 예: 010-0000-0000";
    if (String(f.studentName || "").trim().length < 2) e.studentName = "이름을 2자 이상 넣어 주세요.";
    if (f.receive === "parcel") {
      if (!academy || !academy.parcel) e.receive = "이 학원은 학원 수령만 됩니다.";
      else if (String(f.address || "").trim().length < 5) e.address = "택배 받을 주소를 넣어 주세요.";
    } else if (f.receive !== "pickup") e.receive = "수령 방법을 골라 주세요.";
    if (!/^\d{6}$/.test(String(f.pin || ""))) e.pin = "주문 비밀번호는 숫자 6자리입니다.";
    if (!f.agreePrivacy) e.agreePrivacy = "개인정보 수집·이용에 동의해야 주문할 수 있습니다.";
    if (!f.agreeTerms) e.agreeTerms = "구매 조건을 확인해 주세요.";
    return { ok: Object.keys(e).length === 0, errors: e };
  }

  /* ---------- 날짜 ---------- */

  function localParts(ms) {
    var d = new Date(ms);
    return { y: d.getFullYear(), m: pad(d.getMonth() + 1, 2), d: pad(d.getDate(), 2), hh: pad(d.getHours(), 2), mm: pad(d.getMinutes(), 2), ss: pad(d.getSeconds(), 2) };
  }

  function localDay(ms) { var p = localParts(ms); return p.y + "-" + p.m + "-" + p.d; }

  function orderNo(ms, seq) { return "QB-" + localDay(ms).replace(/-/g, "") + "-" + pad(seq, 4); }

  /* ---------- 상태 전이 ---------- */

  function canTransition(from, to) {
    return Object.prototype.hasOwnProperty.call(FLOW, from) && FLOW[from].indexOf(to) >= 0;
  }

  function shipLabel(order) {
    if (order.ship === "shipping") return order.receive === "parcel" ? "배송 중" : "학원 도착";
    return SHIP_LABEL[order.ship] || order.ship;
  }

  function payLabel(order) { return PAY_LABEL[order.payStatus] || order.payStatus; }

  function isPaid(order) { return order.payStatus === "paid" || order.payStatus === "partial"; }

  function liveLines(order) {
    var gone = refundedLineIds(order);
    return order.lines.filter(function (l) { return !gone.has(l.id); });
  }

  // 보낼 교재가 남은 결제 완료 주문만 출고한다(교재를 다 환불하고 배송비만 남은 주문은 보내지 않는다).
  function shippable(order) { return isPaid(order) && liveLines(order).length > 0; }

  function replaceOrder(state, order) {
    return Object.assign({}, state, { orders: state.orders.map(function (o) { return o.id === order.id ? order : o; }) });
  }

  function findOrder(state, id) { return state.orders.find(function (o) { return o.id === id; }) || null; }

  // 여러 주문의 배송 상태를 한 번에 바꾼다. 거꾸로 가는 변경이나 결제 안 된 주문은 건너뛴다.
  function changeShip(state, ids, to, meta) {
    var m = meta || {};
    var at = m.at || new Date().toISOString();
    var by = m.by || "시연 관리자";
    var changed = [];
    var skipped = [];
    var log = [];
    var orders = state.orders.map(function (o) {
      if (ids.indexOf(o.id) < 0) return o;
      if (!isPaid(o)) { skipped.push({ id: o.id, reason: "결제가 끝나지 않은 주문" }); return o; }
      if (!shippable(o)) { skipped.push({ id: o.id, reason: "교재를 모두 환불해 보낼 교재가 없는 주문" }); return o; }
      if (o.ship === to) { skipped.push({ id: o.id, reason: "이미 같은 상태" }); return o; }
      if (!canTransition(o.ship, to)) { skipped.push({ id: o.id, reason: "이미 지난 단계" }); return o; }
      changed.push(o.id);
      var tracking = m.tracking && m.tracking[o.id] !== undefined ? String(m.tracking[o.id]).trim() : o.tracking;
      log.push({ at: at, orderId: o.id, orderNo: o.no, from: o.ship, to: to, by: by });
      return Object.assign({}, o, { ship: to, tracking: tracking, history: o.history.concat([{ at: at, from: o.ship, to: to, by: by }]) });
    });
    return { state: Object.assign({}, state, { orders: orders, shipLog: log.concat(state.shipLog || []) }), changed: changed, skipped: skipped };
  }

  // 취소 요청을 눌렀을 때 갈 길: cancel(출고 전, 바로 취소) | return(출고 뒤, 받은 뒤 반품) | none
  function cancelMode(order) {
    var live = order.payStatus === "paid" || order.payStatus === "waiting" || order.payStatus === "partial";
    if (!live) return "none";
    if (order.ship === "received" || order.ship === "preparing") return "cancel";
    if (order.ship === "shipping" && order.payStatus !== "waiting") return "return";
    return "none";
  }

  function canRequestCancel(order) { return cancelMode(order) !== "none"; }

  // 출고 전 주문을 바로 취소한다. 입금 전 가상계좌는 돈이 오가지 않았으므로 주문 취소로 끝나고,
  // 결제된 주문은 '취소됨'이 되고 환불은 관리자가 처리한다(취소 접수일부터 3영업일 안).
  function requestCancel(state, orderId, meta) {
    var o = findOrder(state, orderId);
    if (!o) throw new Error("주문을 찾지 못했습니다.");
    var mode = cancelMode(o);
    if (mode === "return") throw new Error("이미 보낸 교재는 받으신 뒤 반품으로 처리합니다.");
    if (mode !== "cancel") throw new Error("취소할 수 없는 주문입니다.");
    var at = (meta && meta.at) || new Date().toISOString();
    var by = (meta && meta.by) || "주문자";
    var next = Object.assign({}, o, {
      ship: "cancelled", cancelledAt: at, payStatus: o.payStatus === "waiting" ? "void" : o.payStatus,
      history: o.history.concat([{ at: at, from: o.ship, to: "cancelled", by: by }]),
    });
    return replaceOrder(state, next);
  }

  // 취소됐지만 아직 돈을 돌려주지 않은 주문
  function refundPending(order) {
    return order.ship === "cancelled" && (order.payStatus === "paid" || order.payStatus === "partial");
  }

  /* ---------- 반품 ---------- */

  function openReturns(order) { return (order.returns || []).filter(function (r) { return r.status === "requested"; }); }

  // 반품 접수할 수 있는 줄: 아직 환불하지 않았고 접수 중인 반품에도 없는 줄
  function returnableLines(order) {
    var gone = refundedLineIds(order);
    var pending = new Set();
    openReturns(order).forEach(function (r) { r.lineIds.forEach(function (id) { pending.add(id); }); });
    return order.lines.filter(function (l) { return !gone.has(l.id) && !pending.has(l.id); });
  }

  function canRequestReturn(order) {
    return (order.ship === "shipping" || order.ship === "done") && (order.payStatus === "paid" || order.payStatus === "partial") && returnableLines(order).length > 0;
  }

  function requestReturn(state, orderId, lineIds, reason, meta) {
    var o = findOrder(state, orderId);
    if (!o) throw new Error("주문을 찾지 못했습니다.");
    if (!canRequestReturn(o)) throw new Error("배송이 시작된 뒤에만 반품 접수를 할 수 있습니다.");
    var ids = Array.from(new Set(lineIds || []));
    if (!ids.length) throw new Error("반품할 교재를 골라 주세요.");
    var allowed = returnableLines(o).map(function (l) { return l.id; });
    ids.forEach(function (id) { if (allowed.indexOf(id) < 0) throw new Error("이미 환불했거나 반품 접수한 교재입니다."); });
    var why = String(reason || "").trim();
    if (why.length < 2) throw new Error("반품 사유를 적어 주세요.");
    var at = (meta && meta.at) || new Date().toISOString();
    var ret = { id: "rt" + ((o.returns || []).length + 1), at: at, lineIds: ids, reason: why, status: "requested" };
    return replaceOrder(state, Object.assign({}, o, { returns: (o.returns || []).concat([ret]) }));
  }

  /* ---------- 환불 ---------- */

  function refundedTotal(order) { return sum(order.refunds || [], function (r) { return r.amount; }); }

  // 환불할 수 있는 범위. mode: refund(환불) | cancel(입금 전이라 주문 취소) | none
  function refundable(order) {
    var paid = order.amount;
    var refunded = refundedTotal(order);
    if (order.payStatus === "waiting") return { mode: "cancel", paid: paid, refunded: 0, remaining: 0, lines: [], shipping: 0 };
    var done = new Set();
    (order.refunds || []).forEach(function (r) { r.lineIds.forEach(function (id) { done.add(id); }); });
    var shipDone = (order.refunds || []).some(function (r) { return r.shipping; });
    var asked = new Set();
    openReturns(order).forEach(function (r) { r.lineIds.forEach(function (id) { asked.add(id); }); });
    var open = order.payStatus === "paid" || order.payStatus === "partial";
    return {
      mode: open ? "refund" : "none",
      paid: paid,
      refunded: refunded,
      remaining: paid - refunded,
      lines: order.lines.map(function (l) { return { id: l.id, title: l.title, qty: l.qty, amount: l.unit * l.qty, refunded: done.has(l.id), returnRequested: asked.has(l.id) }; }),
      shipping: open && order.fee > 0 && !shipDone ? order.fee : 0,
    };
  }

  function refundAmount(order, lineIds, includeShipping) {
    var info = refundable(order);
    var ids = Array.from(new Set(lineIds || []));
    var lines = ids.map(function (id) {
      var l = info.lines.find(function (x) { return x.id === id; });
      if (!l) throw new Error("주문에 없는 교재입니다.");
      if (l.refunded) throw new Error("이미 환불한 교재는 다시 고를 수 없습니다.");
      return l;
    });
    if (includeShipping && !info.shipping) throw new Error("돌려줄 배송비가 없습니다.");
    return { ids: ids, amount: sum(lines, function (l) { return l.amount; }) + (includeShipping ? info.shipping : 0), info: info };
  }

  // 교재 줄(lineIds)과 배송비를 환불한 새 주문을 돌려준다. 결제 금액을 넘으면 거절.
  function applyRefund(order, lineIds, includeShipping, meta) {
    var m = meta || {};
    var mode = refundable(order).mode;
    if (mode !== "refund") throw new Error(mode === "cancel" ? "입금 전 주문은 환불이 아니라 주문 취소로 처리합니다." : "환불할 수 없는 주문입니다.");
    var calc = refundAmount(order, lineIds, includeShipping);
    var info = calc.info;
    if (calc.amount <= 0) throw new Error("환불할 교재를 골라 주세요.");
    if (info.refunded + calc.amount > info.paid) throw new Error("환불 금액이 결제 금액을 넘습니다.");
    var at = m.at || new Date().toISOString();
    var refunds = (order.refunds || []).concat([{ id: "r" + ((order.refunds || []).length + 1), at: at, lineIds: calc.ids, shipping: Boolean(includeShipping), amount: calc.amount, reason: String(m.reason || "").trim(), by: m.by || "시연 관리자" }]);
    var total = info.refunded + calc.amount;
    var payStatus = total >= info.paid ? "refunded" : "partial";
    var goneAfter = new Set();
    refunds.forEach(function (r) { r.lineIds.forEach(function (id) { goneAfter.add(id); }); });
    var returns = (order.returns || []).map(function (rt) {
      return rt.status === "requested" && rt.lineIds.every(function (id) { return goneAfter.has(id); }) ? Object.assign({}, rt, { status: "refunded", refundedAt: at }) : rt;
    });
    var history = order.history;
    var ship = order.ship;
    if (payStatus === "refunded" && canTransition(ship, "cancelled")) {
      history = history.concat([{ at: at, from: ship, to: "cancelled", by: m.by || "시연 관리자" }]);
      ship = "cancelled";
    }
    return Object.assign({}, order, { refunds: refunds, returns: returns, payStatus: payStatus, ship: ship, history: history });
  }

  function fullRefundIds(order) {
    return refundable(order).lines.filter(function (l) { return !l.refunded; }).map(function (l) { return l.id; });
  }

  // 가상계좌 입금 전 주문을 취소한다(돈이 오가지 않았으므로 환불이 아니다).
  function cancelUnpaid(order, meta) {
    if (order.payStatus !== "waiting") throw new Error("입금 전 주문만 이 방법으로 취소합니다.");
    var at = (meta && meta.at) || new Date().toISOString();
    return Object.assign({}, order, { payStatus: "void", ship: "cancelled", history: order.history.concat([{ at: at, from: order.ship, to: "cancelled", by: (meta && meta.by) || "시연 관리자" }]) });
  }

  /* ---------- 주문 ---------- */

  function placeOrder(state, input) {
    var academy = state.academies.find(function (a) { return a.id === input.academyId; });
    if (!academy || !academy.active) throw new Error("주문을 받지 않는 학원입니다.");
    var check = validateOrderForm(input.form, academy);
    if (!check.ok) throw new Error("주문서에 고칠 곳이 있습니다.");
    var cart = checkCart(state, academy.id, input.form.receive, input.expect);
    if (!cart.ok) {
      var err = new Error(cart.message);
      err.reason = cart.reason;
      err.problems = cart.problems;
      throw err;
    }
    var lines = cart.lines;
    var f = input.form;
    var now = input.now || Date.now();
    var seq = state.seq + 1;
    var fee = shippingFee(academy, f.receive);
    var totals = orderTotal(lines, fee);
    var at = new Date(now).toISOString();
    var order = {
      id: "o" + seq, no: orderNo(now, seq), token: input.token, academyId: academy.id, academyName: academy.name,
      createdAt: at, day: localDay(now), buyer: f.buyer,
      guardianName: String(f.guardianName).trim(), guardianPhone: normalizePhone(f.guardianPhone),
      studentName: String(f.studentName).trim(), studentGrade: f.studentGrade || lines[0].grade,
      receive: f.receive, address: f.receive === "parcel" ? String(f.address).trim() : "", fee: fee, pin: String(f.pin),
      lines: lines.map(function (l, i) { return { id: "l" + (i + 1), bookId: l.bookId, title: l.title, publisher: l.publisher, courseId: l.courseId, courseName: l.courseName, qty: l.qty, unit: l.unit, list: l.list }; }),
      amount: totals.total, payMethod: input.payMethod, payStatus: "paid", paidAt: at,
      ship: "received", tracking: "", refunds: [], history: [{ at: at, from: null, to: "received", by: "주문" }],
    };
    var device = Object.assign({}, state.device, {
      carts: clearCart(state.device.carts, academy.id),
      drafts: Object.assign({}, state.device.drafts),
      myOrders: [input.token].concat(state.device.myOrders || []),
    });
    delete device.drafts[academy.id];
    return { state: Object.assign({}, state, { seq: seq, orders: [order].concat(state.orders), device: device }), order: order };
  }

  /* ---------- 다른 기기 조회 ---------- */

  function lockOf(locks, key, now) {
    var l = (locks || {})[key];
    if (!l) return { fails: 0, until: 0 };
    if (l.until && l.until <= now) return { fails: 0, until: 0 };
    return l;
  }

  function failLookup(reason, message, locks, extra) {
    return Object.assign({ ok: false, reason: reason, message: message, orders: [], locks: locks }, extra || {});
  }

  function leftText(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + "분 " + (s % 60) + "초";
  }

  function lockedFail(locks, until, now) {
    return failLookup("locked", "5번 틀려 조회를 잠갔습니다. 남은 시간 " + leftText(until - now) + ". " + LOCK_NOTE, locks, { until: until });
  }

  function countFail(locks, key, now, lock, lockMs, wrongMsg) {
    var fails = lock.fails + 1;
    var until = fails >= LOCK_LIMIT ? now + lockMs : 0;
    var next = Object.assign({}, locks);
    next[key] = { fails: fails, until: until };
    if (until) return lockedFail(next, until, now);
    return failLookup("wrong", wrongMsg + " (남은 기회 " + (LOCK_LIMIT - fails) + "번) " + LOCK_NOTE, next);
  }

  function clearLock(locks, key) {
    var next = Object.assign({}, locks);
    delete next[key];
    return next;
  }

  function needsSecondFactor(req) {
    return !(req.phone && req.otp) && !(req.orderNo && req.pin);
  }

  // req: {phone, otp} 또는 {orderNo, pin}. ctx: {orders, locks, now, issued: {phone, at}, otp}
  // 휴대폰 번호나 주문번호 하나만으로는 열리지 않는다. 문자 인증은 5번 틀리면 10분, 주문 비밀번호는 주문번호별 5번 틀리면 30분 잠근다.
  function verifyLookup(req, ctx) {
    var r = req || {};
    var c = ctx || {};
    var locks = c.locks || {};
    var now = c.now || Date.now();
    var orders = c.orders || [];
    if (needsSecondFactor(r)) {
      return failLookup("second-factor", SECOND_FACTOR_MSG + " " + (r.phone ? "문자 인증번호를 넣어 주세요." : "주문 비밀번호를 넣어 주세요."), locks);
    }
    if (r.phone) {
      var d = digits(r.phone);
      if (!isPhone(d)) return failLookup("phone", "휴대폰 번호를 확인해 주세요.", locks);
      var pkey = "p:" + d;
      var plock = lockOf(locks, pkey, now);
      if (plock.until > now) return lockedFail(locks, plock.until, now);
      var issued = c.issued;
      if (!issued || digits(issued.phone) !== d) return failLookup("not-issued", "먼저 '인증번호 받기'를 눌러 주세요.", locks);
      if (now - issued.at > OTP_TTL_MS) return failLookup("expired", "인증번호 유효 시간(3분)이 지났습니다. 다시 받아 주세요.", locks);
      if (String(r.otp).trim() !== String(c.otp || DEMO_OTP)) return countFail(locks, pkey, now, plock, LOCK_MS, "인증번호가 맞지 않습니다.");
      return { ok: true, reason: "ok", message: "", orders: orders.filter(function (o) { return digits(o.guardianPhone) === d; }), locks: clearLock(locks, pkey) };
    }
    var no = String(r.orderNo).trim().toUpperCase();
    var okey = "o:" + no;
    var olock = lockOf(locks, okey, now);
    if (olock.until > now) return lockedFail(locks, olock.until, now);
    var hit = orders.find(function (o) { return o.no === no; });
    if (!hit || hit.pin !== String(r.pin).trim()) return countFail(locks, okey, now, olock, PIN_LOCK_MS, "주문번호 또는 주문 비밀번호가 맞지 않습니다.");
    return { ok: true, reason: "ok", message: "", orders: [hit], locks: clearLock(locks, okey) };
  }

  /* ---------- 집계 ---------- */

  function inRange(order, f) {
    if (f.from && order.day < f.from) return false;
    if (f.to && order.day > f.to) return false;
    if (f.academyId && order.academyId !== f.academyId) return false;
    return true;
  }

  function matchStatus(order, status) {
    if (!status || status === "all") return true;
    if (status === "waiting") return order.payStatus === "waiting";
    if (status === "refund") return (order.refunds || []).length > 0 || order.payStatus === "void";
    if (status === "return") return openReturns(order).length > 0;
    if (status === "cancelled") return order.ship === "cancelled";
    return order.ship === status && order.payStatus !== "waiting";
  }

  function refundedLineIds(order) {
    var s = new Set();
    (order.refunds || []).forEach(function (r) { r.lineIds.forEach(function (id) { s.add(id); }); });
    return s;
  }

  // 학원 × 교재 수량 합계(출판사 발주용). 결제가 끝난 주문만, 환불한 줄은 뺀다.
  function aggregateByBook(orders, filter) {
    var f = filter || {};
    var map = new Map();
    (orders || []).forEach(function (o) {
      if (!shippable(o) || o.ship === "cancelled" || !inRange(o, f) || !matchStatus(o, f.status)) return;
      var gone = refundedLineIds(o);
      o.lines.forEach(function (l) {
        if (gone.has(l.id) || (f.courseId && l.courseId !== f.courseId)) return;
        var key = o.academyId + "|" + l.bookId;
        var row = map.get(key) || { academyId: o.academyId, academyName: o.academyName, bookId: l.bookId, title: l.title, publisher: l.publisher, qty: 0, amount: 0 };
        map.set(key, Object.assign({}, row, { qty: row.qty + l.qty, amount: row.amount + l.qty * l.unit }));
      });
    });
    return Array.from(map.values()).sort(function (a, b) {
      return a.publisher.localeCompare(b.publisher, "ko") || a.title.localeCompare(b.title, "ko") || a.academyName.localeCompare(b.academyName, "ko");
    });
  }

  // 수강생별 명단. 주문 줄 하나가 한 행이고 최근 주문이 위에 온다.
  function rosterRows(orders, filter) {
    var f = filter || {};
    var rows = [];
    (orders || []).slice().sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : -1); }).forEach(function (o) {
      if (!inRange(o, f) || !matchStatus(o, f.status)) return;
      var gone = refundedLineIds(o);
      o.lines.forEach(function (l) {
        if (f.courseId && l.courseId !== f.courseId) return;
        rows.push({
          orderId: o.id, orderNo: o.no, createdAt: o.createdAt, day: o.day, academyId: o.academyId, academyName: o.academyName,
          courseName: l.courseName, studentName: o.studentName, guardianPhone: o.guardianPhone, title: l.title, qty: l.qty,
          refunded: gone.has(l.id), pay: payLabel(o), ship: shipLabel(o),
        });
      });
    });
    return rows;
  }

  function csvCell(v) {
    if (v === null || v === undefined) return "";
    var s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(rows) {
    return (rows || []).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  function csvFile(rows) { return "\uFEFF" + toCsv(rows); }

  /* ---------- 관리자: 학원·강좌 ---------- */

  function createAcademy(state, input, opt) {
    var o = opt || {};
    var name = String(input.name || "").trim();
    if (name.length < 2) throw new Error("학원 이름을 2자 이상 넣어 주세요.");
    if (state.academies.some(function (a) { return a.name === name; })) throw new Error("같은 이름의 학원이 이미 있습니다.");
    if (input.phone && !isPhone(input.phone)) throw new Error("연락처 형식이 맞지 않습니다.");
    var id = "a" + (state.academies.reduce(function (m, a) { return Math.max(m, Number(a.id.slice(1)) || 0); }, 0) + 1);
    var academy = {
      id: id, code: newAcademyCode(allCodes(state), o.rnd), oldCodes: [], name: name, levels: "",
      manager: String(input.manager || "").trim(), phone: input.phone ? normalizePhone(input.phone) : "",
      parcel: Boolean(input.parcel), active: true, createdAt: new Date(o.now || Date.now()).toISOString(),
    };
    return { state: Object.assign({}, state, { academies: state.academies.concat([academy]) }), academy: academy };
  }

  function updateAcademy(state, id, patch) {
    return Object.assign({}, state, { academies: state.academies.map(function (a) { return a.id === id ? Object.assign({}, a, patch) : a; }) });
  }

  // 주소를 새로 발급한다. 예전 코드는 oldCodes 로 옮겨 '주소가 바뀌었습니다'로 안내한다.
  function reissueCode(state, id, rnd) {
    var a = state.academies.find(function (x) { return x.id === id; });
    if (!a) throw new Error("학원을 찾지 못했습니다.");
    var code = newAcademyCode(allCodes(state), rnd);
    return updateAcademy(state, id, { code: code, oldCodes: (a.oldCodes || []).concat([a.code]) });
  }

  function setAcademyActive(state, id, active) { return updateAcademy(state, id, { active: Boolean(active) }); }

  function nextCourseId(state) {
    return "c" + (state.courses.reduce(function (m, c) { return Math.max(m, Number(c.id.slice(1)) || 0); }, 0) + 1);
  }

  function addCourse(state, academyId, input) {
    var name = String(input.name || "").trim();
    if (name.length < 2) throw new Error("강좌 이름을 2자 이상 넣어 주세요.");
    if (GRADES.indexOf(input.grade) < 0) throw new Error("학년을 골라 주세요.");
    var course = { id: nextCourseId(state), academyId: academyId, name: name, grade: input.grade, items: [] };
    return { state: Object.assign({}, state, { courses: state.courses.concat([course]) }), course: course };
  }

  function updateCourse(state, courseId, fn) {
    return Object.assign({}, state, { courses: state.courses.map(function (c) { return c.id === courseId ? fn(c) : c; }) });
  }

  function attachBook(state, courseId, bookId, required) {
    return updateCourse(state, courseId, function (c) {
      if (c.items.some(function (it) { return it.bookId === bookId; })) return c;
      return Object.assign({}, c, { items: c.items.concat([{ bookId: bookId, required: required !== false, memo: "" }]) });
    });
  }

  function detachBook(state, courseId, bookId) {
    return updateCourse(state, courseId, function (c) { return Object.assign({}, c, { items: c.items.filter(function (it) { return it.bookId !== bookId; }) }); });
  }

  function setRequired(state, courseId, bookId, required) {
    return updateCourse(state, courseId, function (c) {
      return Object.assign({}, c, { items: c.items.map(function (it) { return it.bookId === bookId ? Object.assign({}, it, { required: Boolean(required) }) : it; }) });
    });
  }

  function moveItem(state, courseId, bookId, dir) {
    return updateCourse(state, courseId, function (c) {
      var i = c.items.findIndex(function (it) { return it.bookId === bookId; });
      var j = i + (dir < 0 ? -1 : 1);
      if (i < 0 || j < 0 || j >= c.items.length) return c;
      var items = c.items.slice();
      var t = items[i];
      items[i] = items[j];
      items[j] = t;
      return Object.assign({}, c, { items: items });
    });
  }

  // 다른 학원 강좌를 그대로 복사한다(교재 목록·필수 표시 포함). 같은 이름이 있으면 건너뛴다.
  function copyCourses(state, fromAcademyId, toAcademyId, courseIds) {
    var next = state;
    var copied = [];
    state.courses.filter(function (c) { return c.academyId === fromAcademyId && (!courseIds || courseIds.indexOf(c.id) >= 0); }).forEach(function (c) {
      if (next.courses.some(function (x) { return x.academyId === toAcademyId && x.name === c.name; })) return;
      var copy = { id: nextCourseId(next), academyId: toAcademyId, name: c.name, grade: c.grade, items: c.items.map(function (it) { return Object.assign({}, it); }) };
      next = Object.assign({}, next, { courses: next.courses.concat([copy]) });
      copied.push(copy.id);
    });
    return { state: next, copied: copied };
  }

  function academyStats(state, academyId, since) {
    var orders = state.orders.filter(function (o) { return o.academyId === academyId && (!since || o.day >= since) && o.payStatus !== "void"; });
    return {
      courses: state.courses.filter(function (c) { return c.academyId === academyId; }).length,
      orders: orders.length,
      amount: sum(orders, function (o) { return o.amount - refundedTotal(o); }),
    };
  }

  /* ---------- 관리자: 교재 ---------- */

  function usageCount(state, bookId) {
    var s = new Set();
    state.courses.forEach(function (c) { if (c.items.some(function (it) { return it.bookId === bookId; })) s.add(c.academyId); });
    return s.size;
  }

  function saveBook(state, input) {
    var title = String(input.title || "").trim();
    if (title.length < 2) return { ok: false, field: "title", message: "제목을 넣어 주세요." };
    if (!String(input.publisher || "").trim()) return { ok: false, field: "publisher", message: "출판사를 넣어 주세요." };
    var check = priceCheck(input.list, input.sale);
    if (!check.ok) return { ok: false, field: "sale", message: check.message };
    var book = {
      id: input.id || "b" + (state.books.reduce(function (m, b) { return Math.max(m, Number(b.id.slice(1)) || 0); }, 0) + 1),
      title: title, publisher: String(input.publisher).trim(), subject: String(input.subject || "").trim(), grade: input.grade || "",
      isbn: String(input.isbn || "").trim(), list: Number(input.list), sale: Number(input.sale), stock: STOCK_LABEL[input.stock] ? input.stock : "on",
      composition: String(input.composition || "").trim(),
    };
    var exists = state.books.some(function (b) { return b.id === book.id; });
    var books = exists ? state.books.map(function (b) { return b.id === book.id ? book : b; }) : state.books.concat([book]);
    return { ok: true, state: Object.assign({}, state, { books: books }), book: book, message: check.message };
  }

  function setStock(state, bookIds, stock) {
    if (!STOCK_LABEL[stock]) throw new Error("모르는 재고 상태입니다.");
    return Object.assign({}, state, { books: state.books.map(function (b) { return bookIds.indexOf(b.id) >= 0 ? Object.assign({}, b, { stock: stock }) : b; }) });
  }

  /* ---------- 저장 상태 검사 ---------- */

  function isValidState(s, schema) {
    return Boolean(s) && typeof s === "object" && s.schema === schema &&
      Array.isArray(s.academies) && Array.isArray(s.books) && Array.isArray(s.courses) && Array.isArray(s.orders) &&
      Array.isArray(s.feedback) && Number.isInteger(s.seq) && Boolean(s.device) && typeof s.device === "object" &&
      Boolean(s.device.carts) && Array.isArray(s.device.myOrders);
  }

  return {
    GRADES: GRADES, SHIP_LABEL: SHIP_LABEL, PAY_LABEL: PAY_LABEL, PAY_METHOD: PAY_METHOD, STOCK_LABEL: STOCK_LABEL,
    RECEIVE_LABEL: RECEIVE_LABEL, BUYER_LABEL: BUYER_LABEL, PRICE_NOTE: PRICE_NOTE, PRICE_LIMIT_MSG: PRICE_LIMIT_MSG,
    SECOND_FACTOR_MSG: SECOND_FACTOR_MSG, LOCK_NOTE: LOCK_NOTE, MINOR_NOTE: MINOR_NOTE, RETURN_NOTE: RETURN_NOTE, SHIPPED_NOTE: SHIPPED_NOTE, CANCEL_NOW_NOTE: CANCEL_NOW_NOTE,
    OTP_TTL_MS: OTP_TTL_MS, LOCK_LIMIT: LOCK_LIMIT, LOCK_MS: LOCK_MS, PIN_LOCK_MS: PIN_LOCK_MS, PARCEL_FEE: PARCEL_FEE, DEMO_OTP: DEMO_OTP,
    isValidCode: isValidCode, newAcademyCode: newAcademyCode, allCodes: allCodes, academyByCode: academyByCode,
    visibleCourses: visibleCourses, gradesFor: gradesFor, priceCheck: priceCheck, orderable: orderable,
    cartKey: cartKey, cartFor: cartFor, addToCart: addToCart, setCartQty: setCartQty, clearCart: clearCart, addRequired: addRequired, cartLines: cartLines,
    orderTotal: orderTotal, shippingFee: shippingFee, isPhone: isPhone, normalizePhone: normalizePhone, maskPhone: maskPhone,
    validateOrderForm: validateOrderForm, localDay: localDay, orderNo: orderNo,
    canTransition: canTransition, shipLabel: shipLabel, payLabel: payLabel, isPaid: isPaid, liveLines: liveLines, shippable: shippable, findOrder: findOrder, replaceOrder: replaceOrder,
    changeShip: changeShip, cancelMode: cancelMode, canRequestCancel: canRequestCancel, requestCancel: requestCancel, refundPending: refundPending,
    openReturns: openReturns, returnableLines: returnableLines, canRequestReturn: canRequestReturn, requestReturn: requestReturn,
    refundedTotal: refundedTotal, refundable: refundable, refundAmount: refundAmount, applyRefund: applyRefund, fullRefundIds: fullRefundIds, cancelUnpaid: cancelUnpaid,
    placeOrder: placeOrder, checkCart: checkCart, cartSignature: cartSignature, CHANGED_MSG: CHANGED_MSG, RETURN_RULE: RETURN_RULE, verifyLookup: verifyLookup,
    aggregateByBook: aggregateByBook, rosterRows: rosterRows, toCsv: toCsv, csvFile: csvFile,
    createAcademy: createAcademy, updateAcademy: updateAcademy, reissueCode: reissueCode, setAcademyActive: setAcademyActive,
    addCourse: addCourse, attachBook: attachBook, detachBook: detachBook, setRequired: setRequired, moveItem: moveItem, copyCourses: copyCourses,
    academyStats: academyStats, usageCount: usageCount, saveBook: saveBook, setStock: setStock, isValidState: isValidState,
  };
});
