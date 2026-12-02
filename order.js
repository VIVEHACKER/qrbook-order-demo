/* 학부모 주문 화면. order.html?a=<학원 코드> */
(function () {
  "use strict";
  var QB = window.QB;
  var A = window.QBApp;
  var D = window.QB_DATA;
  var esc = A.esc;
  var won = A.won;
  var app = document.getElementById("app");

  var S = A.load();
  var code = (new URLSearchParams(window.location.search).get("a") || "").trim().toUpperCase();
  var ui = { grade: null, payError: "", lookupTab: "phone", issued: null, lookupMsg: "", lockUntil: 0, found: null, unlocked: {}, otpTimer: 0, returnFor: null, returnFromCancel: false, returnErr: "", cancelFor: null, changed: false, shownSig: null, pending: false };

  function persist(next) { S = next; A.save(S); }
  function academyInfo() { return QB.academyByCode(S, code); }
  function bookById(id) { return S.books.find(function (b) { return b.id === id; }) || null; }
  function courseById(id) { return S.courses.find(function (c) { return c.id === id; }) || null; }
  function orderByToken(t) { return S.orders.find(function (o) { return o.token === t; }) || null; }
  function canSee(o) { return Boolean(o) && (S.device.myOrders.indexOf(o.token) >= 0 || ui.unlocked[o.token]); }

  function newToken() {
    var a = new Uint32Array(4);
    window.crypto.getRandomValues(a);
    return Array.from(a).map(function (n) { return n.toString(36); }).join("").slice(0, 20);
  }

  function parseRoute() {
    var h = window.location.hash.replace(/^#/, "") || "/";
    var m;
    if ((m = h.match(/^\/c\/([\w-]+)$/))) return { name: "course", id: m[1] };
    if ((m = h.match(/^\/done\/([\w-]+)$/))) return { name: "done", token: m[1] };
    if ((m = h.match(/^\/o\/([\w-]+)$/))) return { name: "order", token: m[1] };
    if (h === "/checkout") return { name: "checkout" };
    if (h === "/pay") return { name: "pay" };
    if (h === "/my") return { name: "my" };
    if (h === "/lookup") return { name: "lookup" };
    return { name: "home" };
  }

  /* ---------- 공통 조각 ---------- */

  function priceHtml(b) {
    if (b.sale < b.list) {
      return '<span class="price"><s class="price-list"><span class="vh">정가 </span>' + won(b.list) + '</s> <span class="price-rate">' + QB.priceCheck(b.list, b.sale).discountRate + '%</span> <b class="price-sale"><span class="vh">판매가 </span>' + won(b.sale) + "</b></span>";
    }
    return '<span class="price"><b class="price-sale">' + won(b.sale) + "</b></span>";
  }

  function customerStatus(o) {
    if (o.payStatus === "waiting") return ["orange", "입금 대기"];
    if (o.payStatus === "void") return ["gray", "주문 취소"];
    if (o.payStatus === "refunded") return ["gray", "환불 완료"];
    if (QB.refundPending(o)) return ["red", "취소됨 · 환불 대기"];
    var map = { received: ["green", "결제 완료"], preparing: ["orange", "배송 준비"], shipping: ["navy", QB.shipLabel(o)], done: ["green", "수령 완료"], cancel_req: ["red", "취소 요청"], cancelled: ["gray", "취소됨"] };
    return map[o.ship] || ["gray", o.ship];
  }

  function statusBadges(o) {
    var s = customerStatus(o);
    var out = A.badge(s[0], s[1]);
    if (QB.openReturns(o).length) out += A.badge("orange", "반품 접수");
    if (o.payStatus === "partial") out += A.badge("orange", "부분 환불");
    return out;
  }

  function cartInfo(academy) {
    var lines = QB.cartLines(S, academy.id, S.device.carts);
    var draft = S.device.drafts[academy.id] || {};
    var fee = QB.shippingFee(academy, draft.receive);
    var avail = lines.filter(function (l) { return l.available; });
    return { lines: lines, fee: fee, totals: QB.orderTotal(avail, fee), receive: draft.receive === "parcel" && academy.parcel ? "parcel" : "pickup" };
  }

  function sumList(t, receive) {
    return '<dl class="sum">' +
      '<div><dt>교재 합계</dt><dd>' + won(t.subtotal) + "</dd></div>" +
      '<div><dt>배송비</dt><dd>' + won(t.shipping) + ' <span class="muted">(' + QB.RECEIVE_LABEL[receive] + ")</span></dd></div>" +
      '<div class="sum-total"><dt>결제 예정 금액</dt><dd>' + won(t.total) + "</dd></div></dl>";
  }

  function header(academy) {
    var title = academy ? esc(academy.name) : "교재 주문";
    return '<header class="o-head"><div class="o-head-in">' +
      '<a class="o-brand" href="#/">' + (academy ? '<span class="o-brand-l">주문 학원</span>' : "") + "<b>" + title + "</b></a>" +
      '<nav class="o-nav" aria-label="주문"><a href="#/my">내 주문</a><a href="#/lookup">주문 조회</a></nav>' +
      "</div></header>";
  }

  /* ---------- 화면 ---------- */

  function viewClosed(status) {
    var head = status === "inactive" ? "지금은 주문을 받지 않습니다" : "이 주소로는 주문할 수 없습니다";
    return '<section class="closed"><h1 tabindex="-1">' + head + "</h1>" +
      '<p class="closed-msg">주문 기간이 아니거나 주소가 바뀌었습니다. 학원에 새 주소를 문의해 주세요.</p>' +
      '<p class="muted">이미 주문했다면 아래에서 주문 내역을 볼 수 있습니다.</p>' +
      '<div class="btn-row"><a class="btn btn-line" href="#/my">내 주문</a><a class="btn btn-line" href="#/lookup">주문 조회</a></div></section>';
  }

  function viewHome(academy) {
    var grades = QB.gradesFor(S, academy.code);
    if (!ui.grade || grades.indexOf(ui.grade) < 0) ui.grade = grades[0] || null;
    var courses = ui.grade ? QB.visibleCourses(S, academy.code, ui.grade) : [];
    var tabs = grades.length ? '<div class="seg seg-scroll" role="group" aria-label="학년">' + grades.map(function (g) {
      return '<button type="button" data-act="grade" data-grade="' + esc(g) + '" aria-pressed="' + (g === ui.grade) + '">' + esc(g) + "</button>";
    }).join("") + "</div>" : "";
    var list = courses.length ? '<ul class="course-list">' + courses.map(function (c) {
      var req = c.items.filter(function (it) { return it.required; });
      var reqSum = req.reduce(function (s, it) { var b = bookById(it.bookId); return s + (b ? b.sale : 0); }, 0);
      return '<li><a class="course" href="#/c/' + c.id + '">' +
        '<span class="course-top"><b class="course-name">' + esc(c.name) + '</b><span class="course-grade">' + esc(c.grade) + "</span></span>" +
        '<span class="course-meta">필수 ' + req.length + "권 · 선택 " + (c.items.length - req.length) + "권" + (req.length ? " · 필수만 " + won(reqSum) : "") + "</span>" +
        '<span class="course-go">교재 보기</span></a></li>';
    }).join("") + "</ul>" : '<p class="empty">아직 준비된 강좌가 없습니다. 학원에 문의해 주세요.</p>';
    return '<section class="o-intro"><p class="seller">판매·배송·환불: ' + esc(D.DISTRIBUTOR) + "</p>" +
      '<h1 tabindex="-1">지정 교재 주문</h1>' +
      '<p class="o-academy">주문 학원 <b>' + esc(academy.name) + "</b></p>" +
      '<p class="muted">학년을 고르고 다니는 강좌를 누르세요. 학원이 정한 교재만 나옵니다. 교재 대금은 학원이 아니라 ' + esc(D.DISTRIBUTOR) + "이 받습니다.</p></section>" +
      tabs + list;
  }

  function viewCourse(academy, course) {
    if (!course || course.academyId !== academy.id) return '<section class="closed"><h1 tabindex="-1">강좌를 찾지 못했습니다</h1><div class="btn-row"><a class="btn btn-line" href="#/">강좌 목록</a></div></section>';
    var cart = QB.cartFor(S.device.carts, academy.id);
    var req = course.items.filter(function (it) { return it.required; }).length;
    var rows = course.items.map(function (it) {
      var b = bookById(it.bookId);
      if (!b) return "";
      var inCart = cart.filter(function (x) { return x.bookId === b.id && x.courseId === course.id; }).reduce(function (s, x) { return s + x.qty; }, 0);
      var badges = A.badge(it.required ? "navy" : "line", it.required ? "필수" : "선택") +
        (b.stock === "out" ? A.badge("red", "품절") : "") + (b.stock === "soon" ? A.badge("orange", "입고 예정") : "") +
        (inCart ? A.badge("green", "담음 " + inCart) : "");
      var act = b.stock === "out"
        ? '<button type="button" class="btn btn-line btn-add" disabled>품절</button>'
        : '<button type="button" class="btn btn-line btn-add" data-act="add" data-book="' + b.id + '" data-course="' + course.id + '">담기<span class="vh"> ' + esc(b.title) + "</span></button>";
      return '<li class="book"><button type="button" class="book-main" data-act="detail" data-book="' + b.id + '" data-course="' + course.id + '">' +
        '<span class="book-badges">' + badges + "</span>" +
        '<span class="book-title">' + esc(b.title) + "</span>" +
        '<span class="book-meta">' + esc(b.publisher) + " · " + esc(b.subject) + "</span>" +
        priceHtml(b) +
        (b.stock === "soon" ? '<span class="stock-note">입고 예정 · 주문 가능(입고 후 배송)</span>' : "") +
        '</button><div class="book-act">' + act + "</div></li>";
    }).join("");
    return '<a class="back" href="#/">강좌 목록</a>' +
      '<h1 tabindex="-1">' + esc(course.name) + "</h1>" +
      '<p class="muted">' + esc(course.grade) + " · 필수 " + req + "권 · 선택 " + (course.items.length - req) + "권</p>" + '<p class="seller">판매·배송·환불: ' + esc(D.DISTRIBUTOR) + "</p>" +
      (req ? '<div class="req-bar"><button type="button" class="btn btn-primary btn-block" data-act="add-required" data-course="' + course.id + '">필수 교재 한 번에 담기</button></div>' : "") +
      '<ul class="books">' + rows + "</ul>" +
      '<p class="fine">교재 줄을 누르면 구성과 학원 메모를 볼 수 있습니다.</p>';
  }

  function cartBar(academy) {
    var c = cartInfo(academy);
    if (!c.totals.count && !c.lines.length) return "";
    return '<div class="cartbar"><div class="cartbar-in">' +
      '<p class="cartbar-sum">장바구니 <b data-cart-count>' + c.totals.count + "</b>권 · <b>" + won(c.totals.total) + "</b></p>" +
      '<button type="button" class="btn btn-primary" data-act="cart">장바구니 보기</button></div></div>';
  }

  function cartSheetBody(academy) {
    var c = cartInfo(academy);
    if (!c.lines.length) return { body: '<p class="empty">장바구니가 비었습니다.</p>', foot: '<button type="button" class="btn btn-line btn-block" data-act="sheet-close">교재 고르러 가기</button>' };
    var rows = c.lines.map(function (l) {
      var key = 'data-book="' + l.bookId + '" data-course="' + l.courseId + '"';
      return '<li class="cart-line"><div class="cl-info"><b>' + esc(l.title) + '</b><span class="muted">' + esc(l.courseName) + " · " + won(l.unit) + "</span>" +
        (l.available ? "" : A.badge("red", l.problemText + " · 주문 불가")) + "</div>" +
        '<div class="cl-ctrl"><div class="stepper" role="group" aria-label="' + esc(l.title) + ' 수량">' +
        '<button type="button" data-act="qty" data-d="-1" ' + key + ' aria-label="한 권 빼기">−</button>' +
        '<output aria-live="polite">' + l.qty + "</output>" +
        '<button type="button" data-act="qty" data-d="1" ' + key + ' aria-label="한 권 더">+</button></div>' +
        '<b class="cl-sum">' + won(l.unit * l.qty) + "</b>" +
        '<button type="button" class="btn-text" data-act="remove" ' + key + ">빼기</button></div></li>";
    }).join("");
    var body = '<p class="fine">이 장바구니에는 ' + esc(academy.name) + " 교재만 담깁니다. 다른 학원 교재는 그 학원 주소에서 따로 주문해 주세요.</p>" +
      '<ul class="cart-lines">' + rows + "</ul>" + sumList(c.totals, c.receive) +
      (academy.parcel ? '<p class="fine">택배로 받으면 배송비 ' + won(QB.PARCEL_FEE) + "이 붙습니다. 수령 방법은 주문서에서 고릅니다.</p>" : '<p class="fine">이 학원은 학원 수령만 됩니다(배송비 0원).</p>');
    return { body: body, foot: '<button type="button" class="btn btn-primary btn-block" data-act="to-checkout"' + (c.totals.count ? "" : " disabled") + ">주문서 작성</button>" };
  }

  function openCart() {
    var academy = academyInfo().academy;
    if (!academy) return;
    var parts = cartSheetBody(academy);
    A.sheet.open({ title: "장바구니", body: parts.body, foot: parts.foot, cls: "sheet-cart" });
  }

  function openDetail(bookId, courseId) {
    var b = bookById(bookId);
    var c = courseById(courseId);
    if (!b || !c) return;
    var it = c.items.find(function (x) { return x.bookId === b.id; }) || {};
    var check = QB.priceCheck(b.list, b.sale);
    var body = '<p class="book-badges">' + A.badge(it.required ? "navy" : "line", it.required ? "필수" : "선택") + A.badge(b.stock === "on" ? "green" : b.stock === "out" ? "red" : "orange", QB.STOCK_LABEL[b.stock]) + "</p>" +
      '<p class="detail-title">' + esc(b.title) + "</p>" +
      '<dl class="kv">' +
      "<div><dt>출판사</dt><dd>" + esc(b.publisher) + "</dd></div>" +
      "<div><dt>과목·학년</dt><dd>" + esc(b.subject) + " · " + esc(b.grade) + "</dd></div>" +
      "<div><dt>ISBN</dt><dd>" + esc(b.isbn) + ' <span class="muted">(시연용 가짜 번호)</span></dd></div>' +
      "<div><dt>구성</dt><dd>" + esc(b.composition) + "</dd></div>" +
      "<div><dt>정가</dt><dd>" + won(b.list) + "</dd></div>" +
      "<div><dt>판매가</dt><dd><b>" + won(b.sale) + "</b>" + (check.discountRate ? ' <span class="muted">(정가에서 ' + check.discountRate + "% 할인)</span>" : "") + "</dd></div>" +
      (b.stock === "soon" ? "<div><dt>배송</dt><dd>입고 예정 · 주문 가능(입고 후 배송)</dd></div>" : "") +
      "</dl>" +
      '<div class="memo"><p class="memo-h">학원 메모</p><p>' + (it.memo ? esc(it.memo) : "학원이 남긴 메모가 없습니다.") + "</p></div>";
    var foot = b.stock === "out" ? '<button type="button" class="btn btn-line btn-block" disabled>품절</button>' : '<button type="button" class="btn btn-primary btn-block" data-act="add" data-book="' + b.id + '" data-course="' + c.id + '" data-close="1">장바구니에 담기</button>';
    A.sheet.open({ title: "교재 정보", body: body, foot: foot });
  }

  function fieldErr(errors, name) {
    return errors && errors[name] ? '<p class="fld-err" id="err-' + name + '">' + esc(errors[name]) + "</p>" : "";
  }

  function inputAttrs(errors, name) {
    return errors && errors[name] ? ' aria-invalid="true" aria-describedby="err-' + name + '"' : "";
  }

  // 관리자가 그 사이 바꾼 교재(지정 해제·품절·가격)를 주문서 위에 알린다.
  function cartNotices(c) {
    var probs = c.lines.filter(function (l) { return !l.available; });
    var changed = ui.changed ? '<p class="warn" role="alert" id="changed-note">' + esc(QB.CHANGED_MSG) + "</p>" : "";
    if (!probs.length) return changed;
    return changed + '<div class="err-box" role="alert" id="cart-problems"><p>주문할 수 없는 교재가 있습니다. 빼고 다시 확인해 주세요.</p><ul class="fine-list">' +
      probs.map(function (l) { return "<li>" + esc(l.title) + " · " + esc(l.problemText) + "</li>"; }).join("") +
      '</ul><div class="btn-row"><button type="button" class="btn btn-line" data-act="drop-problems">주문할 수 없는 교재 빼기</button></div></div>';
  }

  function viewCheckout(academy, errors) {
    var c = cartInfo(academy);
    var notices = cartNotices(c);
    var blocked = c.lines.some(function (l) { return !l.available; });
    if (!c.totals.count) {
      return '<a class="back" href="#/">강좌 목록</a><h1 tabindex="-1">주문서</h1>' + notices +
        '<p class="empty">' + (blocked ? "주문할 수 있는 교재가 없습니다. 강좌에서 다른 교재를 골라 주세요." : "장바구니가 비었습니다. 강좌에서 교재를 먼저 담아 주세요.") + "</p>";
    }
    var d = S.device.drafts[academy.id] || {};
    var buyer = d.buyer || "guardian";
    var receive = c.receive;
    var grade = c.lines[0].grade;
    var radio = function (name, value, label, checked, extra) {
      return '<label class="choice"><input type="radio" name="' + name + '" value="' + value + '"' + (checked ? " checked" : "") + "> <span>" + label + "</span>" + (extra || "") + "</label>";
    };
    var mini = c.lines.filter(function (l) { return l.available; }).map(function (l) {
      return "<li><span>" + esc(l.title) + ' <span class="muted">× ' + l.qty + "</span></span><b>" + won(l.unit * l.qty) + "</b></li>";
    }).join("");
    var errSum = errors ? '<div class="err-box" role="alert" tabindex="-1" id="err-sum">고칠 곳이 ' + Object.keys(errors).length + "군데 있습니다. 빨간 글씨를 확인해 주세요.</div>" : "";
    return '<a class="back" href="#/">강좌 목록</a><h1 tabindex="-1">주문서</h1>' + notices +
      '<section class="box"><h2 class="box-h">주문 교재</h2><ul class="mini-lines">' + mini + "</ul>" +
      '<div class="btn-row"><button type="button" class="btn btn-line" data-act="cart">장바구니 고치기</button></div></section>' +
      '<form id="order-form" class="form" novalidate>' + errSum +
      '<fieldset class="fs"><legend>주문하는 분</legend><div class="choices choices-1">' +
      radio("buyer", "guardian", "보호자", buyer === "guardian") +
      radio("buyer", "student14", "학생 본인(만 14세 이상)", buyer === "student14") +
      radio("buyer", "student13", "학생 본인(만 14세 미만)", buyer === "student13") +
      "</div>" + '<p class="warn" id="u14"' + (buyer === "student13" ? "" : " hidden") + ">만 14세 미만은 보호자가 주문해 주세요. 이 주소를 보호자 휴대폰으로 보내 보호자가 주문하면 됩니다.</p>" +
      '<div class="minor" id="minor"' + (buyer === "student14" ? "" : " hidden") + '><p class="warn">' + esc(QB.MINOR_NOTE) + "</p>" +
      '<label class="check"><input type="checkbox" name="agreeMinor"' + (d.agreeMinor ? " checked" : "") + "> <span>위 내용을 확인했습니다</span></label>" + fieldErr(errors, "agreeMinor") + "</div>" +
      fieldErr(errors, "buyer") + "</fieldset>" +
      '<fieldset class="fs"><legend>보호자</legend>' +
      '<div class="fld"><label for="f-gname">보호자 이름</label><input id="f-gname" name="guardianName" autocomplete="name" value="' + esc(d.guardianName || "") + '"' + inputAttrs(errors, "guardianName") + ">" + fieldErr(errors, "guardianName") + "</div>" +
      '<div class="fld"><label for="f-gphone">보호자 휴대폰</label><input id="f-gphone" name="guardianPhone" inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" value="' + esc(d.guardianPhone || "") + '"' + inputAttrs(errors, "guardianPhone") + ">" + fieldErr(errors, "guardianPhone") + '<p class="hint">배송 안내와 다른 기기 주문 조회에 씁니다.</p></div>' +
      "</fieldset>" +
      '<fieldset class="fs"><legend>수강생</legend>' +
      '<div class="fld"><label for="f-sname">수강생 이름</label><input id="f-sname" name="studentName" value="' + esc(d.studentName || "") + '"' + inputAttrs(errors, "studentName") + ">" + fieldErr(errors, "studentName") + "</div>" +
      '<div class="fld"><p class="fld-label">학년</p><p class="fld-static">' + esc(grade) + ' <span class="muted">(강좌에서 자동)</span></p></div>' +
      "</fieldset>" +
      '<fieldset class="fs"><legend>수령 방법</legend>' +
      (academy.parcel
        ? '<div class="choices choices-2">' + radio("receive", "pickup", "학원 수령", receive === "pickup", '<span class="choice-sub">배송비 0원</span>') + radio("receive", "parcel", "택배", receive === "parcel", '<span class="choice-sub">배송비 ' + won(QB.PARCEL_FEE) + "</span>") + "</div>" +
          '<div class="fld" id="addr-fld"' + (receive === "parcel" ? "" : " hidden") + '><label for="f-addr">받는 주소</label><input id="f-addr" name="address" autocomplete="street-address" value="' + esc(d.address || "") + '"' + inputAttrs(errors, "address") + ">" + fieldErr(errors, "address") + "</div>"
        : '<input type="hidden" name="receive" value="pickup"><p class="fld-static">학원 수령 <span class="muted">(배송비 0원)</span></p><p class="hint">이 학원은 학원 수령만 됩니다. 교재는 학원으로 한꺼번에 보내고 학원에서 나눠 줍니다.</p>') +
      fieldErr(errors, "receive") + "</fieldset>" +
      '<fieldset class="fs"><legend>주문 비밀번호</legend>' +
      '<div class="fld"><label for="f-pin">숫자 6자리</label><input id="f-pin" name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" value="' + esc(d.pin || "") + '"' + inputAttrs(errors, "pin") + ">" + fieldErr(errors, "pin") + '<p class="hint">다른 휴대폰이나 PC에서 주문번호로 조회할 때 씁니다.</p></div>' +
      "</fieldset>" +
      '<fieldset class="fs"><legend>동의</legend>' +
      '<label class="check"><input type="checkbox" name="agreePrivacy"' + (d.agreePrivacy ? " checked" : "") + "> <span>[필수] 개인정보 수집·이용에 동의합니다</span></label>" +
      '<table class="terms"><caption class="vh">개인정보 수집·이용 내용</caption><tbody>' +
      '<tr><th scope="row">수집 항목</th><td>보호자 이름·휴대폰 번호, 수강생 이름·학년, 택배일 때 받는 주소</td></tr>' +
      '<tr><th scope="row">이용 목적</th><td>교재 주문 처리, 학원별 배분, 배송, 주문 조회 때 본인 확인</td></tr>' +
      '<tr><th scope="row">보관 기간</th><td id="retention"><ul class="fine-list">' +
      "<li>계약·청약철회, 대금 결제, 재화 공급 기록: 5년(전자상거래법)</li>" +
      "<li>소비자 불만·분쟁 처리 기록: 3년(전자상거래법)</li>" +
      "<li>그 밖의 개인정보: 주문 처리 목적을 이루면 바로 파기</li></ul>" +
      "<p>실제 보관 기간은 판매자가 개인정보 처리방침에서 정합니다. 시연에서는 입력한 내용이 이 브라우저에만 저장됩니다.</p></td></tr>" +
      "</tbody></table>" + fieldErr(errors, "agreePrivacy") +
      '<label class="check"><input type="checkbox" name="agreeTerms"' + (d.agreeTerms ? " checked" : "") + "> <span>[필수] 구매 조건을 확인했습니다</span></label>" +
      '<ul class="fine-list"><li>판매자는 ' + esc(D.DISTRIBUTOR) + "입니다. 학원은 교재 대금을 받지 않습니다.</li><li>학원 수령은 교재가 학원에 도착한 뒤 학원에서 나눠 줍니다.</li><li>출고 전에는 취소 요청으로 바로 취소되고, 이미 보낸 교재는 받으신 뒤 반품으로 처리합니다.</li><li id='return-rule'>" + esc(QB.RETURN_RULE) + "</li><li>" + esc(QB.RETURN_NOTE) + "</li></ul>" +
      fieldErr(errors, "agreeTerms") + "</fieldset>" +
      sumList(c.totals, receive) +
      '<button type="submit" class="btn btn-primary btn-block" id="go-pay"' + (buyer === "student13" || blocked ? " disabled" : "") + ">결제하기 · " + won(c.totals.total) + "</button></form>";
  }

  function viewPay(academy) {
    var c = cartInfo(academy);
    var d = S.device.drafts[academy.id];
    if (!c.totals.count || !d) return '<a class="back" href="#/checkout">주문서로</a><h1 tabindex="-1">결제</h1><p class="empty">주문서를 먼저 써 주세요.</p>';
    if (c.lines.some(function (l) { return !l.available; })) return '<a class="back" href="#/checkout">주문서로</a><h1 tabindex="-1">결제</h1>' + cartNotices(c) + '<div class="btn-row"><a class="btn btn-primary" href="#/checkout">주문서에서 다시 확인</a></div>';
    var method = d.payMethod || "card";
    var opts = Object.keys(QB.PAY_METHOD).map(function (k) {
      return '<label class="choice"><input type="radio" name="payMethod" value="' + k + '"' + (k === method ? " checked" : "") + "> <span>" + QB.PAY_METHOD[k] + "</span></label>";
    }).join("");
    return '<a class="back" href="#/checkout">주문서로</a><h1 tabindex="-1">결제</h1>' +
      '<div class="demo-box"><p class="demo-box-h">시연에서는 실제 결제가 일어나지 않습니다</p><p>실제 서비스에서는 이 단계에서 카드사·결제대행사 결제창이 열립니다. 아래 두 버튼으로 결과를 골라 보세요.</p></div>' +
      sumList(c.totals, c.receive) +
      '<fieldset class="fs"><legend>결제 수단</legend><div class="choices choices-4">' + opts + "</div></fieldset>" +
      (ui.payError ? '<p class="err-box" role="alert">' + esc(ui.payError) + "</p>" : "") +
      '<div class="btn-row btn-row-2"><button type="button" class="btn btn-primary" data-act="pay-ok">결제 완료로 진행</button><button type="button" class="btn btn-line" data-act="pay-fail">결제 실패로 진행</button></div>' +
      '<p class="fine">가상계좌를 고르면 시연에서는 입금까지 끝난 것으로 처리합니다.</p>';
  }

  function viewDone(token) {
    var o = orderByToken(token);
    if (!canSee(o)) return '<h1 tabindex="-1">주문을 찾지 못했습니다</h1><div class="btn-row"><a class="btn btn-line" href="#/my">내 주문</a></div>';
    var sent = S.feedback.some(function (f) { return f.orderId === o.id; });
    var stars = [1, 2, 3, 4, 5].map(function (n) {
      return '<label class="star"><input type="radio" name="stars" value="' + n + '" class="vh-input"><span class="star-g" aria-hidden="true">☆</span><span class="vh">별 ' + n + "개</span></label>";
    }).join("");
    return '<h1 tabindex="-1">주문을 받았습니다</h1>' +
      '<dl class="kv kv-done"><div><dt>주문번호</dt><dd data-order-no>' + esc(o.no) + "</dd></div>" +
      "<div><dt>결제 금액</dt><dd><b>" + won(o.amount) + "</b></dd></div>" +
      "<div><dt>결제 수단</dt><dd>" + QB.PAY_METHOD[o.payMethod] + "</dd></div>" +
      "<div><dt>수령 방법</dt><dd>" + QB.RECEIVE_LABEL[o.receive] + (o.receive === "parcel" ? " · " + esc(o.address) : " · " + esc(o.academyName)) + "</dd></div></dl>" +
      '<p class="ok-box">이 휴대폰에 주문을 저장했습니다. 다른 기기에서는 주문 조회에서 휴대폰 인증이나 주문번호와 비밀번호로 볼 수 있습니다.</p>' +
      '<div class="btn-row btn-row-2"><a class="btn btn-primary" href="#/o/' + o.token + '">내 주문 보기</a><a class="btn btn-line" href="#/">강좌 목록으로</a></div>' +
      '<section class="box fb"><h2 class="box-h">주문해 보니 어떠셨나요? <span class="muted">(선택)</span></h2>' +
      (sent ? '<p class="ok-box" role="status">의견 고맙습니다. 다음 학기 주문 화면을 고칠 때 참고하겠습니다.</p>'
        : '<form id="fb-form" class="form" novalidate data-order="' + o.id + '"><fieldset class="stars-in"><legend class="vh">별점</legend>' + stars + "</fieldset>" +
          '<div class="fld"><label for="fb-text">한 줄 의견</label><input id="fb-text" name="text" maxlength="80" placeholder="예: 교재 찾기가 쉬웠어요"></div>' +
          '<div class="btn-row"><button type="submit" class="btn btn-line">의견 보내기</button></div><p class="fld-err" id="fb-err" hidden>별점을 골라 주세요.</p></form>') +
      "</section>";
  }

  function orderCard(o) {
    var first = o.lines[0];
    return '<li><a class="order-card" href="#/o/' + o.token + '">' +
      '<span class="oc-top"><b>' + esc(o.no) + '</b><span class="muted">' + A.fmtDate(o.createdAt) + "</span></span>" +
      '<span class="oc-mid">' + esc(o.academyName) + " · " + esc(first.title) + (o.lines.length > 1 ? " 외 " + (o.lines.length - 1) + "권" : "") + "</span>" +
      '<span class="oc-bot"><span class="oc-badges">' + statusBadges(o) + "</span><b>" + won(o.amount) + "</b></span></a></li>";
  }

  function viewMy() {
    var mine = S.device.myOrders.map(orderByToken).filter(Boolean);
    return '<h1 tabindex="-1">내 주문</h1><p class="muted">이 기기에서 주문한 내역입니다.</p>' +
      (mine.length ? '<ul class="order-list">' + mine.map(orderCard).join("") + "</ul>" : '<p class="empty">이 기기에 저장된 주문이 없습니다.</p>') +
      '<section class="box"><h2 class="box-h">다른 기기에서 주문했나요?</h2><p class="muted">보호자 휴대폰 인증이나 주문번호와 주문 비밀번호로 조회할 수 있습니다.</p><div class="btn-row"><a class="btn btn-line" href="#/lookup">주문 조회</a></div></section>';
  }

  var STEP_INDEX = { received: 0, preparing: 1, shipping: 2, done: 3 };

  function steps(o) {
    if (QB.refundPending(o)) return '<p class="warn">이 주문은 취소되었습니다. 취소를 접수한 날부터 3영업일 안에 환불합니다.</p>';
    if (o.ship === "cancelled" || o.payStatus === "void" || o.payStatus === "refunded") return '<p class="warn">이 주문은 취소되었습니다.' + (o.refunds.length ? " 환불 내역은 아래에 있습니다." : "") + "</p>";
    if (o.ship === "cancel_req") return '<p class="warn">취소 요청을 보냈습니다. 총판이 확인하면 환불합니다.</p>';
    var cur = STEP_INDEX[o.ship];
    var names = [o.payStatus === "waiting" ? "입금 대기" : "결제 완료", "배송 준비", "배송 중·학원 도착", "수령 완료"];
    return '<ol class="steps" aria-label="주문 진행">' + names.map(function (n, i) {
      var cls = i < cur ? "is-done" : i === cur ? "is-now" : "";
      return '<li class="' + cls + '"' + (i === cur ? ' aria-current="step"' : "") + '><span class="step-n">' + (i + 1) + '</span><span class="step-t">' + n + "</span></li>";
    }).join("") + "</ol>";
  }

  function viewOrder(token) {
    var o = orderByToken(token);
    if (!canSee(o)) return '<a class="back" href="#/my">내 주문</a><h1 tabindex="-1">주문을 볼 수 없습니다</h1><p class="muted">이 기기에서 한 주문이 아니면 주문 조회에서 인증을 먼저 해 주세요.</p><div class="btn-row"><a class="btn btn-line" href="#/lookup">주문 조회</a></div>';
    var gone = new Set();
    o.refunds.forEach(function (r) { r.lineIds.forEach(function (id) { gone.add(id); }); });
    var lines = o.lines.map(function (l) {
      return '<li><span class="ol-t"><b>' + esc(l.title) + '</b><span class="muted">' + esc(l.courseName) + " · " + l.qty + "권</span>" + (gone.has(l.id) ? A.badge("gray", "환불됨") : "") + "</span><b>" + won(l.unit * l.qty) + "</b></li>";
    }).join("");
    var refunds = o.refunds.length ? '<section class="box" id="refunds"><h2 class="box-h">환불 내역</h2><ul class="refund-list">' + o.refunds.map(function (r) {
      var names = r.lineIds.map(function (id) { var l = o.lines.find(function (x) { return x.id === id; }); return l ? l.title : id; });
      if (r.shipping) names.push("배송비");
      return '<li><span class="rf-t"><b>' + won(r.amount) + '</b><span class="muted">' + A.fmtDT(r.at) + "</span></span><span>" + esc(names.join(", ")) + (r.reason ? " · " + esc(r.reason) : "") + "</span></li>";
    }).join("") + "</ul></section>" : "";
    var receive = QB.RECEIVE_LABEL[o.receive] + (o.receive === "parcel" ? (o.tracking ? " · 송장 " + esc(o.tracking) : " · 송장 등록 전") : " · " + esc(o.academyName));
    return '<a class="back" href="#/my">내 주문</a><h1 tabindex="-1">주문 상세</h1>' +
      '<p class="muted">' + esc(o.no) + " · " + A.fmtDT(o.createdAt) + "</p>" +
      '<div class="oc-badges" data-status>' + statusBadges(o) + "</div>" + steps(o) +
      '<section class="box"><h2 class="box-h">교재</h2><ul class="ol-lines">' + lines + "</ul></section>" +
      '<section class="box"><h2 class="box-h">결제와 수령</h2><dl class="kv">' +
      "<div><dt>수강생</dt><dd>" + esc(o.studentName) + " · " + esc(o.studentGrade) + "</dd></div>" +
      "<div><dt>결제 수단</dt><dd>" + QB.PAY_METHOD[o.payMethod] + "</dd></div>" +
      "<div><dt>결제 금액</dt><dd>" + won(o.amount) + (o.fee ? ' <span class="muted">(배송비 ' + won(o.fee) + " 포함)</span>" : "") + "</dd></div>" +
      (o.refunds.length ? "<div><dt>환불 금액</dt><dd>" + won(QB.refundedTotal(o)) + "</dd></div>" : "") +
      "<div><dt>수령 방법</dt><dd>" + receive + "</dd></div></dl></section>" +
      returnsBox(o) + refunds + orderActions(o);
  }

  function returnsBox(o) {
    var list = o.returns || [];
    if (!list.length) return "";
    return '<section class="box" id="returns"><h2 class="box-h">반품 접수</h2><ul class="refund-list">' + list.map(function (r) {
      var names = r.lineIds.map(function (id) { var l = o.lines.find(function (x) { return x.id === id; }); return l ? l.title : id; });
      return '<li><span class="rf-t">' + A.badge(r.status === "requested" ? "orange" : "green", r.status === "requested" ? "반품 접수" : "반품 환불 완료") + '<span class="muted">' + A.fmtDT(r.at) + "</span></span><span>" + esc(names.join(", ")) + " · " + esc(r.reason) + "</span></li>";
    }).join("") + '</ul><p class="fine">' + esc(QB.RETURN_NOTE) + "</p></section>";
  }

  function orderActions(o) {
    var mode = QB.cancelMode(o);
    var note = '<p class="fine">' + esc(QB.RETURN_NOTE) + "</p>";
    if (ui.returnFor === o.id && QB.canRequestReturn(o)) {
      var rows = QB.returnableLines(o).map(function (l) {
        return '<li><label class="check"><input type="checkbox" name="line" value="' + l.id + '"> <span>' + esc(l.title) + ' <span class="muted">' + l.qty + "권 · " + won(l.unit * l.qty) + "</span></span></label></li>";
      }).join("");
      return '<form id="return-form" class="box form" data-order="' + o.id + '" novalidate><h2 class="box-h">반품 접수</h2>' +
        (ui.returnFromCancel ? '<p class="warn">' + esc(QB.SHIPPED_NOTE) + "</p>" : "") +
        '<fieldset class="fs"><legend>반품할 교재</legend><ul class="ck-list">' + rows + "</ul></fieldset>" +
        '<div class="fld"><label for="rt-reason">반품 사유</label><input id="rt-reason" name="reason" maxlength="80" placeholder="예: 같은 교재가 이미 있음"></div>' +
        (ui.returnErr ? '<p class="err-box" role="alert">' + esc(ui.returnErr) + "</p>" : "") + '<p class="fine">' + esc(QB.RETURN_RULE) + "</p>" + note +
        '<div class="btn-row btn-row-2"><button type="submit" class="btn btn-primary">반품 접수하기</button><button type="button" class="btn btn-line" data-act="return-close">그만두기</button></div></form>';
    }
    if (ui.cancelFor === o.id && mode === "cancel") {
      return '<div class="box confirm" role="alert"><p class="confirm-h">' + esc(QB.CANCEL_NOW_NOTE) + "</p>" +
        "<p>" + (o.payStatus === "waiting" ? "입금 전이라 돈이 오가지 않았으므로 주문만 취소합니다." : "취소를 접수한 날부터 3영업일 안에 결제한 수단으로 환불합니다.") + "</p>" +
        '<div class="btn-row btn-row-2"><button type="button" class="btn btn-danger" data-act="cancel-yes" data-order="' + o.id + '">취소하기</button><button type="button" class="btn btn-line" data-act="cancel-no">그만두기</button></div></div>';
    }
    var btns = [];
    if (mode !== "none") btns.push('<button type="button" class="btn btn-line" data-act="cancel-req" data-order="' + o.id + '">주문 취소 요청</button>');
    if (QB.canRequestReturn(o)) btns.push('<button type="button" class="btn btn-line" data-act="return-open" data-order="' + o.id + '">반품 접수</button>');
    if (!btns.length) return "";
    return '<div class="btn-row' + (btns.length === 2 ? " btn-row-2" : "") + '">' + btns.join("") + "</div>" + note;
  }

  function otpLeft() {
    if (!ui.issued) return 0;
    return Math.max(0, QB.OTP_TTL_MS - (Date.now() - ui.issued.at));
  }

  function fmtLeft(ms) { var s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

  function viewLookup() {
    var tab = ui.lookupTab;
    var seg = '<div class="seg" role="group" aria-label="조회 방법">' +
      '<button type="button" data-act="lk-tab" data-tab="phone" aria-pressed="' + (tab === "phone") + '">휴대폰 인증</button>' +
      '<button type="button" data-act="lk-tab" data-tab="order" aria-pressed="' + (tab === "order") + '">주문번호</button></div>';
    var left = otpLeft();
    var form = tab === "phone"
      ? '<form id="lk-phone" class="form" novalidate>' +
        '<div class="fld"><label for="lk-ph">보호자 휴대폰</label><div class="fld-row"><input id="lk-ph" name="phone" inputmode="tel" placeholder="010-0000-0000" value="' + esc(ui.issued ? ui.issued.phone : "") + '"><button type="button" class="btn btn-line" data-act="otp-send">인증번호 받기</button></div></div>' +
        (ui.issued ? '<div class="demo-box" id="otp-box"><p class="demo-box-h">시연 인증번호 <b>' + esc(D.DEMO_OTP) + '</b></p><p>남은 시간 <b id="otp-left">' + (left ? fmtLeft(left) : "0:00") + "</b> · 실제로는 문자로 보냅니다. 5번 틀리면 10분 동안 막힙니다.</p></div>" : "") +
        '<div class="fld"><label for="lk-otp">인증번호 6자리</label><input id="lk-otp" name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>' +
        '<button type="submit" class="btn btn-primary btn-block">조회</button></form>'
      : '<form id="lk-order" class="form" novalidate>' +
        '<div class="fld"><label for="lk-no">주문번호</label><input id="lk-no" name="orderNo" placeholder="QB-20261202-0013" autocapitalize="characters"></div>' +
        '<div class="fld"><label for="lk-pin">주문 비밀번호 6자리</label><input id="lk-pin" name="pin" type="password" inputmode="numeric" maxlength="6"></div>' +
        '<button type="submit" class="btn btn-primary btn-block">조회</button></form>';
    var found = "";
    if (ui.found) {
      var list = ui.found.map(orderByToken).filter(Boolean);
      found = '<section class="found"><h2 class="box-h">조회 결과</h2>' + (list.length ? '<ul class="order-list">' + list.map(orderCard).join("") + "</ul>" : '<p class="empty">이 번호로 된 주문이 없습니다.</p>') + "</section>";
    }
    return '<a class="back" href="#/my">내 주문</a><h1 tabindex="-1">주문 조회</h1>' +
      '<p class="muted">다른 휴대폰이나 PC에서 주문을 볼 때 씁니다. 휴대폰 번호나 주문번호만으로는 열리지 않습니다. 남의 주문을 볼 수 없게 인증을 한 번 더 합니다.</p>' +
      '<p class="fine">' + esc(QB.LOCK_NOTE) + " 문자 인증은 5번 틀리면 10분, 주문 비밀번호는 주문번호마다 5번 틀리면 30분 동안 조회를 막습니다.</p>" +
      seg + form + lookupMsg() + found;
  }

  function lookupMsg() {
    if (ui.lockUntil > Date.now()) {
      return '<p class="err-box" role="alert" id="lk-msg">5번 틀려 조회를 잠갔습니다. 남은 시간 <b id="lock-left">' + fmtLeft(ui.lockUntil - Date.now()) + "</b>. " + esc(QB.LOCK_NOTE) + "</p>";
    }
    return ui.lookupMsg ? '<p class="err-box" role="alert" id="lk-msg">' + esc(ui.lookupMsg) + "</p>" : "";
  }

  /* ---------- 그리기 ---------- */

  var lastRoute = "";
  var firstDone = false;

  function render() {
    var route = parseRoute();
    var info = academyInfo();
    var academy = info.status === "ok" ? info.academy : null;
    var needsAcademy = ["home", "course", "checkout", "pay"].indexOf(route.name) >= 0;
    var body;
    if (needsAcademy && !academy) body = viewClosed(info.status);
    else if (route.name === "home") body = viewHome(academy);
    else if (route.name === "course") body = viewCourse(academy, courseById(route.id));
    else if (route.name === "checkout") body = viewCheckout(academy, ui.formErrors);
    else if (route.name === "pay") body = viewPay(academy);
    else if (route.name === "done") body = viewDone(route.token);
    else if (route.name === "my") body = viewMy();
    else if (route.name === "order") body = viewOrder(route.token);
    else body = viewLookup();
    ui.pending = false;
    ui.shownSig = academy && (route.name === "checkout" || route.name === "pay") ? sigFor(academy) : null;
    var bar = academy && (route.name === "home" || route.name === "course") ? cartBar(academy) : "";
    app.innerHTML = A.band("order") + header(academy) +
      '<main id="main" class="o-main">' + body + "</main>" + A.bizFooter() + bar;
    app.classList.toggle("has-bar", Boolean(bar));
    var key = window.location.hash;
    if (key !== lastRoute) {
      lastRoute = key;
      var h1 = app.querySelector("main h1");
      if (h1 && firstDone) h1.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    if (route.name === "lookup") startOtpTimer();
    else stopOtpTimer();
    var note = A.takeBootNote();
    if (note) A.toast(note);
    firstDone = true;
  }

  function sigFor(academy) {
    var d = S.device.drafts[academy.id] || {};
    return QB.checkCart(S, academy.id, d.receive).signature;
  }

  function rerenderCart() {
    if (!A.sheet.isOpen()) return;
    var academy = academyInfo().academy;
    if (!academy) return;
    var parts = cartSheetBody(academy);
    A.sheet.open({ title: "장바구니", body: parts.body, foot: parts.foot, cls: "sheet-cart" });
  }

  function startOtpTimer() {
    if (ui.otpTimer || (!ui.issued && !ui.lockUntil)) return;
    ui.otpTimer = window.setInterval(function () {
      var el = document.getElementById("otp-left");
      if (el) { var left = otpLeft(); el.textContent = left ? fmtLeft(left) : "0:00 (다시 받아 주세요)"; }
      var lk = document.getElementById("lock-left");
      if (lk) lk.textContent = fmtLeft(Math.max(0, ui.lockUntil - Date.now()));
    }, 1000);
  }

  function stopOtpTimer() {
    if (ui.otpTimer) window.clearInterval(ui.otpTimer);
    ui.otpTimer = 0;
  }

  /* ---------- 입력 ---------- */

  function readCheckout(form) {
    var fd = new FormData(form);
    return {
      buyer: fd.get("buyer") || "", guardianName: fd.get("guardianName") || "", guardianPhone: fd.get("guardianPhone") || "",
      studentName: fd.get("studentName") || "", receive: fd.get("receive") || "pickup", address: fd.get("address") || "",
      pin: fd.get("pin") || "", agreePrivacy: fd.get("agreePrivacy") === "on", agreeTerms: fd.get("agreeTerms") === "on", agreeMinor: fd.get("agreeMinor") === "on",
    };
  }

  function saveDraft(academy, patch) {
    var drafts = Object.assign({}, S.device.drafts);
    drafts[academy.id] = Object.assign({}, drafts[academy.id] || {}, patch);
    persist(Object.assign({}, S, { device: Object.assign({}, S.device, { drafts: drafts }) }));
  }

  function setCarts(carts) {
    persist(Object.assign({}, S, { device: Object.assign({}, S.device, { carts: carts }) }));
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    var act = t.dataset.act;
    var academy = academyInfo().academy;
    if (act === "grade") { ui.grade = t.dataset.grade; render(); return; }
    if (act === "detail") { openDetail(t.dataset.book, t.dataset.course); return; }
    if (act === "cart") { openCart(); return; }
    if (act === "add" && academy) {
      var b = bookById(t.dataset.book);
      if (!QB.orderable(b)) { A.toast("품절된 교재는 담을 수 없습니다."); return; }
      setCarts(QB.addToCart(S.device.carts, academy.id, { bookId: b.id, courseId: t.dataset.course, qty: 1 }));
      if (t.dataset.close) A.sheet.close();
      render();
      A.toast(b.title + "을(를) 담았습니다.");
      return;
    }
    if (act === "add-required" && academy) {
      var r = QB.addRequired(S.device.carts, academy.id, courseById(t.dataset.course), S.books);
      setCarts(r.carts);
      render();
      A.toast(r.added.length ? "필수 교재 " + r.added.length + "권을 담았습니다." + (r.skipped.length ? " 품절 " + r.skipped.length + "권은 빠졌습니다." : "") : "필수 교재는 이미 다 담겨 있습니다.");
      return;
    }
    if ((act === "qty" || act === "remove") && academy) {
      var cur = QB.cartFor(S.device.carts, academy.id).find(function (x) { return x.bookId === t.dataset.book && x.courseId === t.dataset.course; });
      if (!cur) return;
      var q = act === "remove" ? 0 : cur.qty + Number(t.dataset.d);
      setCarts(QB.setCartQty(S.device.carts, academy.id, t.dataset.book, t.dataset.course, Math.max(0, q)));
      rerenderCart();
      render();
      return;
    }
    if (act === "drop-problems" && academy) {
      var carts = S.device.carts;
      QB.cartLines(S, academy.id, carts).filter(function (l) { return !l.available; }).forEach(function (l) { carts = QB.setCartQty(carts, academy.id, l.bookId, l.courseId, 0); });
      setCarts(carts);
      render();
      A.toast("주문할 수 없는 교재를 장바구니에서 뺐습니다. 금액을 다시 확인해 주세요.");
      return;
    }
    if (act === "to-checkout") { A.sheet.close(); ui.formErrors = null; window.location.hash = "#/checkout"; return; }
    if (act === "pay-ok" || act === "pay-fail") { pay(act === "pay-ok"); return; }
    if (act === "cancel-req") {
      var co = QB.findOrder(S, t.dataset.order);
      if (QB.cancelMode(co) === "return") { ui.returnFor = co.id; ui.returnFromCancel = true; ui.returnErr = ""; }
      else ui.cancelFor = co.id;
      render();
      var focusEl = document.querySelector("#return-form .warn, .confirm .confirm-h");
      if (focusEl) { focusEl.setAttribute("tabindex", "-1"); focusEl.focus(); }
      return;
    }
    if (act === "cancel-yes") {
      persist(QB.requestCancel(S, t.dataset.order, {}));
      ui.cancelFor = null;
      render();
      A.toast("주문을 취소했습니다.");
      return;
    }
    if (act === "cancel-no") { ui.cancelFor = null; render(); return; }
    if (act === "return-open") { ui.returnFor = t.dataset.order; ui.returnFromCancel = false; ui.returnErr = ""; render(); return; }
    if (act === "return-close") { ui.returnFor = null; ui.returnErr = ""; render(); return; }
    if (act === "lk-tab") { ui.lookupTab = t.dataset.tab; ui.lookupMsg = ""; ui.lockUntil = 0; render(); return; }
    if (act === "otp-send") {
      var input = document.getElementById("lk-ph");
      if (!QB.isPhone(input.value)) { ui.lookupMsg = "휴대폰 번호를 확인해 주세요."; render(); return; }
      ui.issued = { phone: input.value.trim(), at: Date.now() };
      ui.lookupMsg = "";
      stopOtpTimer();
      render();
      var otp = document.getElementById("lk-otp");
      if (otp) otp.focus();
    }
  });

  // 결제 직전에 장바구니가 바뀌었으면 주문서로 돌려보내 다시 확인받는다.
  function backToCheckout() {
    ui.changed = true;
    if (parseRoute().name === "checkout") render();
    else window.location.hash = "#/checkout";
  }

  function pay(success) {
    S = A.load();
    var academy = academyInfo().academy;
    if (!academy) { render(); return; }
    var checked = document.querySelector('input[name="payMethod"]:checked');
    var method = checked ? checked.value : "card";
    saveDraft(academy, { payMethod: method });
    if (!success) {
      ui.payError = "결제가 완료되지 않았습니다(시연: 결제 실패). 장바구니와 주문서 내용은 그대로 있습니다. 다시 시도해 주세요.";
      render();
      return;
    }
    var draft = S.device.drafts[academy.id];
    var cart = QB.checkCart(S, academy.id, draft.receive, ui.shownSig);
    if (!cart.ok) { backToCheckout(); return; }
    var r;
    try {
      r = QB.placeOrder(S, { academyId: academy.id, form: draft, payMethod: method, now: Date.now(), token: newToken(), expect: ui.shownSig });
    } catch (err) {
      if (err.reason) { backToCheckout(); return; }
      ui.payError = err.message;
      render();
      return;
    }
    persist(r.state);
    ui.payError = "";
    window.location.hash = "#/done/" + r.order.token;
  }

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.name === "buyer") {
      var u14 = t.value === "student13";
      document.getElementById("u14").hidden = !u14;
      document.getElementById("minor").hidden = t.value !== "student14";
      document.getElementById("go-pay").disabled = u14;
      if (document.getElementById("cart-problems")) document.getElementById("go-pay").disabled = true;
    }
    if (t.name === "receive" && t.type === "radio") {
      saveDraft(academyInfo().academy, readCheckout(document.getElementById("order-form")));
      render();
    }
    if (t.name === "stars") {
      var v = Number(t.value);
      document.querySelectorAll(".stars-in .star").forEach(function (lab, i) {
        var on = i < v;
        lab.classList.toggle("is-on", on);
        lab.querySelector(".star-g").textContent = on ? "★" : "☆";
      });
    }
  });

  document.addEventListener("submit", function (e) {
    var form = e.target;
    e.preventDefault();
    var academy = academyInfo().academy;
    if (form.id === "order-form" && academy) {
      var data = readCheckout(form);
      saveDraft(academy, data);
      var check = QB.validateOrderForm(data, academy);
      if (!check.ok) {
        ui.formErrors = check.errors;
        render();
        var sum = document.getElementById("err-sum");
        if (sum) sum.focus();
        return;
      }
      ui.formErrors = null;
      ui.payError = "";
      if (!QB.checkCart(S, academy.id, data.receive).ok) { render(); return; }
      ui.changed = false;
      window.location.hash = "#/pay";
      return;
    }
    if (form.id === "return-form") {
      var ids = Array.from(form.querySelectorAll('input[name="line"]:checked')).map(function (x) { return x.value; });
      var reason = form.querySelector('input[name="reason"]').value;
      try {
        persist(QB.requestReturn(S, form.dataset.order, ids, reason, {}));
      } catch (err) {
        ui.returnErr = err.message;
        render();
        return;
      }
      ui.returnFor = null;
      ui.returnErr = "";
      render();
      A.toast("반품 접수를 받았습니다.");
      return;
    }
    if (form.id === "fb-form") {
      var fd = new FormData(form);
      var stars = Number(fd.get("stars") || 0);
      if (!stars) { document.getElementById("fb-err").hidden = false; return; }
      var o = S.orders.find(function (x) { return x.id === form.dataset.order; });
      var fb = { id: "f" + (S.feedback.length + 1) + "-" + Date.now().toString(36), orderId: o.id, academyId: o.academyId, academyName: o.academyName, at: new Date().toISOString(), stars: stars, text: String(fd.get("text") || "").trim() };
      persist(Object.assign({}, S, { feedback: [fb].concat(S.feedback) }));
      render();
      return;
    }
    if (form.id === "lk-phone" || form.id === "lk-order") {
      var fd2 = new FormData(form);
      var req = form.id === "lk-phone" ? { phone: String(fd2.get("phone") || "").trim(), otp: String(fd2.get("otp") || "").trim() } : { orderNo: String(fd2.get("orderNo") || "").trim(), pin: String(fd2.get("pin") || "").trim() };
      if (form.id === "lk-phone" && ui.issued && req.phone) ui.issued = QB.normalizePhone(req.phone) === QB.normalizePhone(ui.issued.phone) ? ui.issued : null;
      var res = QB.verifyLookup(req, { orders: S.orders, locks: S.locks || {}, now: Date.now(), issued: ui.issued });
      persist(Object.assign({}, S, { locks: res.locks }));
      ui.lockUntil = res.reason === "locked" ? res.until : 0;
      if (res.ok) {
        res.orders.forEach(function (o2) { ui.unlocked[o2.token] = true; });
        ui.found = res.orders.map(function (o2) { return o2.token; });
        ui.lookupMsg = "";
      } else {
        ui.found = null;
        ui.lookupMsg = res.message;
      }
      render();
    }
  });

  window.addEventListener("hashchange", function () {
    if (A.sheet.isOpen()) A.sheet.close();
    ui.returnFor = null;
    ui.cancelFor = null;
    if (parseRoute().name !== "checkout") ui.changed = false;
    render();
  });

  // 주문서·결제 화면: 이 주문의 교재(지정·판매 상태·가격)가 바뀌었을 때만 다시 확인받는다. 입력한 값은 초안으로 남긴다.
  function cartChanged(route) {
    var info = academyInfo();
    if (info.status !== "ok") { render(); return; }
    if (sigFor(info.academy) === ui.shownSig) return;
    var form = document.getElementById("order-form");
    if (form) saveDraft(info.academy, readCheckout(form));
    backToCheckout();
  }

  // 관리자 탭에서 바꾼 내용을 바로 반영한다. 입력 중이거나 시트가 열려 있으면 미뤘다가 닫을 때 반영한다.
  A.onExternalChange(function (next) {
    S = next;
    var r = parseRoute().name;
    if (r === "checkout" || r === "pay") { cartChanged(r); return; }
    if (A.sheet.isOpen() && document.querySelector(".sheet-cart")) rerenderCart();
    if (r === "lookup" || ui.returnFor || ui.cancelFor || A.sheet.isOpen()) { ui.pending = true; return; }
    A.keepFocus(render);
  });

  document.addEventListener("qb:sheet-closed", function () { if (ui.pending) A.keepFocus(render); });

  render();
})();
