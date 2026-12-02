/* 총판 관리자 화면. admin.html#/<메뉴> */
(function () {
  "use strict";
  var QB = window.QB;
  var A = window.QBApp;
  var D = window.QB_DATA;
  var esc = A.esc;
  var won = A.won;
  var num = A.num;
  var app = document.getElementById("app");

  var S = A.load();
  var BY = "시연 관리자";
  var ui = {
    filter: { from: "", to: "", academyId: "", courseId: "", status: "all" },
    view: "book",
    reveal: {},
    shipFilter: "all",
    shipSel: {},
    trkDraft: {},
    sheetRefresh: null,
    bookSel: {},
    confirmReissue: false,
    confirmAll: null,
    attachQuery: {},
    copyFrom: "",
    distAcademy: "",
    acadErr: "",
  };
  var qrSeq = 0;
  var pendingExternal = false;

  // 시트 내용이 S 에 기대고 있으면 다른 탭 변경 때 다시 그릴 수 있게 열 때 함수를 남긴다.
  function openSheet(opts, refresh) {
    ui.sheetRefresh = refresh || null;
    A.sheet.open(Object.assign({}, opts, { onClose: function () { ui.sheetRefresh = null; } }));
  }

  var MENU = [
    ["orders", "주문 집계"], ["payments", "결제·환불"], ["shipping", "배송"],
    ["academies", "학원"], ["books", "교재"], ["feedback", "피드백"],
  ];

  function persist(next) { S = next; A.save(S); }
  function academyById(id) { return S.academies.find(function (a) { return a.id === id; }) || null; }
  function bookById(id) { return S.books.find(function (b) { return b.id === id; }) || null; }
  function isNew(o) { return Date.parse(o.createdAt) > Date.parse(S.adminSeenAt); }
  function orderUrl(code) { return new URL("order.html?a=" + encodeURIComponent(code), window.location.href).href; }
  function today() { return QB.localDay(Date.now()); }

  function parseRoute() {
    var h = window.location.hash.replace(/^#\/?/, "");
    var parts = h.split("/").filter(Boolean);
    var section = MENU.some(function (m) { return m[0] === parts[0]; }) ? parts[0] : "orders";
    return { section: section, id: parts[1] || null };
  }

  function qrSvg(text, label) {
    var q = window.qrcode(0, "M");
    q.addData(text);
    q.make();
    qrSeq += 1;
    return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true, title: { text: label, id: "qr-title-" + qrSeq } });
  }

  function ck(name, value, label, checked, disabled, extra) {
    return '<label class="ck"><input type="checkbox" name="' + name + '" value="' + esc(value) + '"' + (checked ? " checked" : "") + (disabled ? " disabled" : "") + (extra || "") + '><span class="vh">' + esc(label) + "</span></label>";
  }

  function head(title, actions) {
    return '<div class="page-head"><h1 tabindex="-1">' + title + "</h1>" + (actions ? '<div class="btn-row">' + actions + "</div>" : "") + "</div>";
  }

  function table(id, cols, rows, opts) {
    var o = opts || {};
    var th = cols.map(function (c) { return '<th scope="col"' + (c.num ? ' class="num"' : "") + ">" + c.label + "</th>"; }).join("");
    var body = rows.length ? rows.join("") : '<tr><td class="tbl-empty" colspan="' + cols.length + '">' + (o.empty || "조건에 맞는 내용이 없습니다.") + "</td></tr>";
    return '<div class="tbl-wrap"><table class="tbl" id="' + id + '"><thead><tr>' + th + "</tr></thead><tbody>" + body + "</tbody>" + (o.foot || "") + "</table></div>";
  }

  /* ---------- 주문 집계 ---------- */

  var STATUS_OPTS = [["all", "전체"], ["waiting", "입금 대기"], ["received", "배송 전"], ["preparing", "배송 준비"], ["shipping", "배송 중·학원 도착"], ["done", "수령 완료"], ["return", "반품 접수"], ["cancelled", "취소"], ["refund", "환불 있음"]];

  function opt(value, label, sel) { return '<option value="' + esc(value) + '"' + (value === sel ? " selected" : "") + ">" + esc(label) + "</option>"; }

  function filterForm() {
    var f = ui.filter;
    var courses = S.courses.filter(function (c) { return !f.academyId || c.academyId === f.academyId; });
    return '<form class="filters" id="filters" aria-label="주문 조건">' +
      '<div class="fld"><label for="ft-from">시작일</label><input type="date" id="ft-from" name="from" value="' + esc(f.from) + '"></div>' +
      '<div class="fld"><label for="ft-to">종료일</label><input type="date" id="ft-to" name="to" value="' + esc(f.to) + '"></div>' +
      '<div class="fld"><label for="ft-ac">학원</label><select id="ft-ac" name="academyId">' + opt("", "모든 학원", f.academyId) + S.academies.map(function (a) { return opt(a.id, a.name, f.academyId); }).join("") + "</select></div>" +
      '<div class="fld"><label for="ft-co">강좌</label><select id="ft-co" name="courseId">' + opt("", "모든 강좌", f.courseId) + courses.map(function (c) { return opt(c.id, (f.academyId ? "" : academyById(c.academyId).name + " · ") + c.name, f.courseId); }).join("") + "</select></div>" +
      '<div class="fld"><label for="ft-st">상태</label><select id="ft-st" name="status">' + STATUS_OPTS.map(function (s) { return opt(s[0], s[1], f.status); }).join("") + "</select></div>" +
      '<div class="fld fld-end"><button type="button" class="btn btn-line" data-act="ft-clear">조건 지우기</button></div></form>';
  }

  function viewOrders() {
    var rows = QB.rosterRows(S.orders, ui.filter);
    var ids = Array.from(new Set(rows.map(function (r) { return r.orderId; })));
    var orders = S.orders.filter(function (o) { return ids.indexOf(o.id) >= 0; });
    var agg = QB.aggregateByBook(S.orders, ui.filter);
    var paid = orders.filter(QB.isPaid).reduce(function (s, o) { return s + o.amount - QB.refundedTotal(o); }, 0);
    var waitShip = orders.filter(function (o) { return QB.shippable(o) && o.ship === "received"; }).length;
    var fresh = S.orders.filter(isNew);
    var kpis = '<div class="kpis cards">' +
      '<div class="kpi"><p class="kpi-l">주문</p><p class="kpi-v">' + num(orders.length) + "건</p></div>" +
      '<div class="kpi"><p class="kpi-l">결제 금액(환불 뺀)</p><p class="kpi-v">' + won(paid) + "</p></div>" +
      '<div class="kpi"><p class="kpi-l">발주할 교재</p><p class="kpi-v">' + num(agg.reduce(function (s, r) { return s + r.qty; }, 0)) + "권</p></div>" +
      '<div class="kpi"><p class="kpi-l">배송 전</p><p class="kpi-v">' + num(waitShip) + "건</p></div></div>";
    var newbar = fresh.length ? '<div class="newbar" role="status"><p>새 주문 <b data-new-count>' + fresh.length + "</b>건이 들어왔습니다. 명단 맨 위에 '새 주문'으로 표시했습니다.</p>" +
      '<button type="button" class="btn btn-line" data-act="seen">확인함</button></div>' : "";
    var tabs = '<div class="seg" role="group" aria-label="보기"><button type="button" data-act="view" data-view="book" aria-pressed="' + (ui.view === "book") + '">교재별 수량</button>' +
      '<button type="button" data-act="view" data-view="roster" aria-pressed="' + (ui.view === "roster") + '">수강생별 명단</button></div>';
    var body = ui.view === "book" ? bookPivot(agg) : rosterTable(rows);
    return head("주문 집계", '<button type="button" class="btn btn-line" data-act="csv">엑셀(CSV) 내려받기</button><button type="button" class="btn btn-line" data-act="dist-open">학원별 배분표 인쇄</button>') +
      newbar + kpis + filterForm() + tabs + body;
  }

  function bookPivot(agg) {
    var acads = S.academies.filter(function (a) { return agg.some(function (r) { return r.academyId === a.id; }); });
    var books = [];
    agg.forEach(function (r) { if (!books.some(function (b) { return b.bookId === r.bookId; })) books.push(r); });
    var cols = [{ label: "출판사" }, { label: "교재" }].concat(acads.map(function (a) { return { label: esc(a.name), num: true }; })).concat([{ label: "합계", num: true }]);
    var rows = books.map(function (b) {
      var cells = acads.map(function (a) {
        var r = agg.find(function (x) { return x.bookId === b.bookId && x.academyId === a.id; });
        return '<td class="num">' + (r ? num(r.qty) : "") + "</td>";
      }).join("");
      var total = agg.filter(function (x) { return x.bookId === b.bookId; }).reduce(function (s, x) { return s + x.qty; }, 0);
      return "<tr><td>" + esc(b.publisher) + "</td><td>" + esc(b.title) + "</td>" + cells + '<td class="num"><b>' + num(total) + "</b></td></tr>";
    });
    var foot = books.length ? '<tfoot><tr><th scope="row" colspan="2">학원별 합계</th>' + acads.map(function (a) {
      return '<td class="num">' + num(agg.filter(function (x) { return x.academyId === a.id; }).reduce(function (s, x) { return s + x.qty; }, 0)) + "</td>";
    }).join("") + '<td class="num"><b>' + num(agg.reduce(function (s, x) { return s + x.qty; }, 0)) + "</b></td></tr></tfoot>" : "";
    return '<p class="fine">결제가 끝난 주문만 셉니다. 입금 대기·취소·환불한 교재는 빠집니다. 출판사에 발주할 때 이 표를 씁니다.</p>' +
      table("tbl-books", cols, rows, { foot: foot, empty: "조건에 맞는 주문이 없습니다." });
  }

  function rosterTable(rows) {
    var cols = [{ label: "주문일" }, { label: "학원" }, { label: "강좌" }, { label: "수강생" }, { label: "보호자 연락처" }, { label: "교재" }, { label: "수량", num: true }, { label: "결제" }, { label: "배송" }];
    var byId = {};
    S.orders.forEach(function (o) { byId[o.id] = o; });
    var trs = rows.map(function (r) {
      var o = byId[r.orderId];
      var shown = ui.reveal[r.orderId];
      return '<tr data-order="' + r.orderId + '"' + (isNew(o) ? ' class="is-new"' : "") + ">" +
        "<td>" + (isNew(o) ? A.badge("navy", "새 주문") + " " : "") + A.fmtDate(r.createdAt).slice(5) + "</td>" +
        "<td>" + esc(r.academyName) + "</td><td>" + esc(r.courseName) + "</td>" +
        '<td class="student">' + esc(r.studentName) + "</td>" +
        '<td><button type="button" class="phone-btn" data-act="reveal" data-order="' + r.orderId + '" aria-pressed="' + Boolean(shown) + '" aria-label="' + (shown ? "연락처 가리기 " : "연락처 전체 보기 ") + esc(QB.maskPhone(r.guardianPhone)) + '">' + esc(shown ? r.guardianPhone : QB.maskPhone(r.guardianPhone)) + "</button></td>" +
        "<td>" + esc(r.title) + (r.refunded ? " " + A.badge("gray", "환불") : "") + '</td><td class="num">' + r.qty + "</td>" +
        "<td>" + A.payBadge(o) + "</td><td>" + A.shipBadge(o) + (QB.openReturns(o).length ? " " + A.badge("orange", "반품 접수") : "") + "</td></tr>";
    });
    return '<p class="fine">보호자 연락처는 가운데 네 자리를 가립니다. 번호를 눌러야 전체가 보이고, 내려받기 파일에도 가린 번호로 들어갑니다.</p>' +
      table("tbl-roster", cols, trs, { empty: "조건에 맞는 주문이 없습니다." });
  }

  function csvRows() {
    if (ui.view === "book") {
      return [["학원", "출판사", "교재", "수량", "금액"]].concat(QB.aggregateByBook(S.orders, ui.filter).map(function (r) { return [r.academyName, r.publisher, r.title, r.qty, r.amount]; }));
    }
    return [["주문번호", "주문일", "학원", "강좌", "수강생", "보호자 연락처", "교재", "수량", "환불", "결제 상태", "배송 상태"]].concat(QB.rosterRows(S.orders, ui.filter).map(function (r) {
      return [r.orderNo, r.day, r.academyName, r.courseName, r.studentName, QB.maskPhone(r.guardianPhone), r.title, r.qty, r.refunded ? "환불" : "", r.pay, r.ship];
    }));
  }

  function distHtml(academyId) {
    var a = academyById(academyId);
    var orders = S.orders.filter(function (o) { return o.academyId === academyId && QB.shippable(o) && o.ship !== "cancelled"; })
      .sort(function (x, y) { return x.studentName.localeCompare(y.studentName, "ko"); });
    var rows = orders.map(function (o, i) {
      var gone = new Set();
      o.refunds.forEach(function (r) { r.lineIds.forEach(function (id) { gone.add(id); }); });
      var lines = o.lines.filter(function (l) { return !gone.has(l.id); });
      var courses = Array.from(new Set(lines.map(function (l) { return l.courseName; })));
      return '<tr><td class="num">' + (i + 1) + "</td><td><b>" + esc(o.studentName) + "</b> " + esc(o.studentGrade) + "</td><td>" + esc(courses.join(", ")) + "</td><td>" +
        lines.map(function (l) { return esc(l.title) + " × " + l.qty; }).join("<br>") + "</td><td>" + esc(o.guardianPhone.slice(-4)) + '</td><td class="box-cell"></td></tr>';
    }).join("");
    return '<div class="paper dist"><p class="paper-k">교재 배분표 · ' + esc(D.DISTRIBUTOR) + "</p>" +
      '<h3 class="paper-h">' + esc(a ? a.name : "") + "</h3>" +
      '<p class="paper-s">' + A.fmtDate(new Date().toISOString()) + " 기준 · 결제 끝난 주문 · 봉투 " + orders.length + "개</p>" +
      '<table class="paper-tbl"><thead><tr><th class="num">봉투</th><th>수강생</th><th>강좌</th><th>교재</th><th>보호자 끝 4자리</th><th>확인</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6">배분할 주문이 없습니다.</td></tr>') + "</tbody></table></div>";
  }

  function openDist() {
    if (!ui.distAcademy) ui.distAcademy = ui.filter.academyId || S.academies[0].id;
    var body = '<div class="fld"><label for="dist-ac">학원</label><select id="dist-ac" data-change="dist-ac">' + S.academies.map(function (a) { return opt(a.id, a.name, ui.distAcademy); }).join("") + "</select></div>" +
      '<p class="fine">수강생마다 봉투 하나씩, 학원에서 나눠 줄 때 확인 칸에 표시합니다.</p>' + distHtml(ui.distAcademy);
    openSheet({ title: "학원별 배분표", body: body, foot: '<button type="button" class="btn btn-primary btn-block" data-act="dist-print">배분표 인쇄</button>', cls: "sheet-wide" }, openDist);
  }

  /* ---------- 결제·환불 ---------- */

  function needsAction(o) { return QB.openReturns(o).length > 0 || QB.refundPending(o); }

  function payBadges(o) {
    return A.payBadge(o) + (QB.openReturns(o).length ? " " + A.badge("orange", "반품 접수") : "") + (QB.refundPending(o) ? " " + A.badge("red", "취소 · 환불 대기") : "");
  }

  function viewPayments() {
    var list = S.orders.slice().sort(function (a, b) { return (needsAction(b) ? 1 : 0) - (needsAction(a) ? 1 : 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt); });
    var ret = S.orders.filter(function (o) { return QB.openReturns(o).length; }).length;
    var pend = S.orders.filter(QB.refundPending).length;
    var rows = list.map(function (o) {
      return '<tr data-order="' + o.id + '"' + (needsAction(o) ? ' class="is-attn"' : "") + '><td><a class="row-link" href="#/payments/' + o.id + '">' + esc(o.no) + "</a></td>" +
        "<td>" + esc(o.academyName) + " · " + esc(o.studentName) + "</td><td>" + QB.PAY_METHOD[o.payMethod] + '</td><td class="num">' + won(o.amount) + '</td><td class="num">' + (QB.refundedTotal(o) ? won(QB.refundedTotal(o)) : "") + "</td>" +
        "<td>" + (o.paidAt ? A.fmtDT(o.paidAt) : "입금 전") + "</td><td>" + payBadges(o) + "</td></tr>";
    });
    return head("결제·환불") +
      ((ret || pend) ? '<div class="newbar newbar-warn" role="status"><p>처리할 건: 반품 접수 <b data-return-count>' + ret + "</b>건 · 취소 후 환불 대기 <b>" + pend + "</b>건. 표 맨 위에 모았습니다.</p></div>" : "") +
      '<p class="muted">주문번호를 누르면 부분 환불·전체 환불을 할 수 있습니다. 가상계좌 입금 전 주문은 환불이 아니라 주문 취소로 처리합니다. ' + esc(QB.RETURN_NOTE) + "</p>" +
      table("tbl-pay", [{ label: "주문번호" }, { label: "학원 · 수강생" }, { label: "결제 수단" }, { label: "결제 금액", num: true }, { label: "환불", num: true }, { label: "결제 시각" }, { label: "상태" }], rows);
  }

  function viewPayment(id) {
    var o = QB.findOrder(S, id);
    if (!o) return '<a class="back" href="#/payments">결제 목록</a>' + head("주문을 찾지 못했습니다");
    var info = QB.refundable(o);
    var open = QB.openReturns(o);
    var kv = '<dl class="kv kv-grid">' +
      "<div><dt>학원</dt><dd>" + esc(o.academyName) + "</dd></div><div><dt>수강생</dt><dd>" + esc(o.studentName) + " · " + esc(o.studentGrade) + "</dd></div>" +
      "<div><dt>보호자</dt><dd>" + esc(o.guardianName) + " · " + esc(QB.maskPhone(o.guardianPhone)) + "</dd></div><div><dt>결제 수단</dt><dd>" + QB.PAY_METHOD[o.payMethod] + "</dd></div>" +
      "<div><dt>결제 금액</dt><dd>" + won(o.amount) + (o.fee ? " (배송비 " + won(o.fee) + ")" : "") + "</dd></div><div><dt>결제 시각</dt><dd>" + (o.paidAt ? A.fmtDT(o.paidAt) : "입금 전") + "</dd></div>" +
      "<div><dt>환불한 금액</dt><dd>" + won(info.refunded) + "</dd></div><div><dt>남은 결제 금액</dt><dd><b>" + won(info.paid - info.refunded) + "</b></dd></div></dl>";
    var notes = "";
    if (open.length) {
      notes += '<div class="box box-warn" id="return-note"><p class="box-h">반품 접수 ' + open.length + "건</p><ul>" + open.map(function (r) {
        return "<li>" + A.fmtDT(r.at) + " · " + esc(r.lineIds.map(function (lid) { var l = o.lines.find(function (x) { return x.id === lid; }); return l ? l.title : lid; }).join(", ")) + " · " + esc(r.reason) + "</li>";
      }).join("") + '</ul><p class="fine">반품 교재가 도착한 날부터 3영업일 안에 환불합니다. 접수한 교재를 아래 표에 미리 골라 두었습니다.</p></div>';
    }
    if (QB.refundPending(o)) notes += '<div class="box box-warn"><p class="box-h">출고 전 취소 · 환불 대기</p><p>주문자가 ' + A.fmtDT(o.cancelledAt || o.createdAt) + "에 취소했습니다. 취소를 접수한 날부터 3영업일 안에 전체 환불을 처리해 주세요.</p></div>";
    var action;
    if (info.mode === "cancel") {
      action = '<div class="box"><p class="warn">가상계좌 입금 전 주문입니다. 돈이 오가지 않았으므로 환불이 아니라 주문 취소로 처리합니다.</p><div class="btn-row"><button type="button" class="btn btn-danger" data-act="cancel-unpaid" data-order="' + o.id + '">주문 취소</button></div></div>';
    } else if (info.mode === "none") {
      action = '<p class="muted">더 환불할 금액이 없습니다.</p>';
    } else {
      var trs = info.lines.map(function (l) {
        var pre = l.returnRequested || (QB.refundPending(o) && !l.refunded);
        return "<tr><td>" + ck("line", l.id, l.title + " 환불", pre && !l.refunded, l.refunded) + "</td><td>" + esc(l.title) + '</td><td class="num">' + l.qty + '</td><td class="num">' + won(l.amount) + "</td><td>" +
          (l.refunded ? A.badge("gray", "환불됨") : l.returnRequested ? A.badge("orange", "반품 접수") : "") + "</td></tr>";
      });
      if (info.shipping) trs.push("<tr><td>" + ck("ship", "1", "배송비 환불", QB.refundPending(o), false) + '</td><td>배송비</td><td class="num"></td><td class="num">' + won(info.shipping) + "</td><td></td></tr>");
      var reason = open.length ? "반품: " + open[0].reason : QB.refundPending(o) ? "주문자 출고 전 취소" : "";
      var confirm = ui.confirmAll === o.id
        ? '<div class="box confirm" role="alert"><p class="confirm-h">남은 ' + won(info.paid - info.refunded) + "을 모두 환불합니다.</p><p>되돌릴 수 없습니다. 시연에서는 실제 돈이 오가지 않습니다.</p>" +
          '<div class="btn-row btn-row-2"><button type="button" class="btn btn-danger" data-act="refund-all-yes" data-order="' + o.id + '">전체 환불 확정</button><button type="button" class="btn btn-line" data-act="refund-all-no">그만두기</button></div></div>'
        : "";
      action = '<form id="refund-form" class="form" data-order="' + o.id + '" novalidate><h2 class="sec-h">환불할 교재 고르기</h2>' +
        table("tbl-refund", [{ label: "선택" }, { label: "교재" }, { label: "수량", num: true }, { label: "금액", num: true }, { label: "상태" }], trs) +
        '<div class="fld"><label for="rf-reason">환불 사유</label><input id="rf-reason" name="reason" maxlength="80" value="' + esc(reason) + '"></div>' +
        '<p class="refund-calc">환불 금액 <b id="refund-amt">0원</b> · 환불 뒤 남는 결제 금액 <b id="refund-left">' + won(info.paid - info.refunded) + "</b></p>" +
        '<p class="err-box" id="refund-err" role="alert" hidden></p>' +
        '<div class="btn-row btn-row-2"><button type="submit" class="btn btn-primary">부분 환불</button><button type="button" class="btn btn-danger" data-act="refund-all" data-order="' + o.id + '">전체 환불</button></div>' + confirm + "</form>";
    }
    var hist = o.refunds.length ? '<section class="panel"><h2 class="sec-h">환불 내역</h2><ul class="log">' + o.refunds.map(function (r) {
      var names = r.lineIds.map(function (lid) { var l = o.lines.find(function (x) { return x.id === lid; }); return l ? l.title : lid; });
      if (r.shipping) names.push("배송비");
      return "<li><b>" + won(r.amount) + "</b> · " + A.fmtDT(r.at) + " · " + esc(names.join(", ")) + (r.reason ? " · " + esc(r.reason) : "") + " · " + esc(r.by || BY) + "</li>";
    }).join("") + "</ul></section>" : "";
    return '<a class="back" href="#/payments">결제 목록</a>' + head(esc(o.no), "") + '<p class="badges-line">' + payBadges(o) + " " + A.shipBadge(o) + "</p>" + kv + notes + action + hist;
  }

  function updateRefundCalc() {
    var form = document.getElementById("refund-form");
    if (!form) return;
    var o = QB.findOrder(S, form.dataset.order);
    var ids = Array.from(form.querySelectorAll('input[name="line"]:checked')).map(function (x) { return x.value; });
    var ship = Boolean(form.querySelector('input[name="ship"]:checked'));
    var err = document.getElementById("refund-err");
    try {
      var r = QB.refundAmount(o, ids, ship);
      document.getElementById("refund-amt").textContent = won(r.amount);
      document.getElementById("refund-left").textContent = won(r.info.paid - r.info.refunded - r.amount);
      err.hidden = true;
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    }
  }

  /* ---------- 배송 ---------- */

  var SHIP_CHIPS = [["all", "전체"], ["received", "배송 전"], ["preparing", "배송 준비"], ["shipping", "배송 중·학원 도착"], ["done", "수령 완료"]];

  function shipList() {
    return S.orders.filter(function (o) { return QB.shippable(o) && o.ship !== "cancelled"; })
      .sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); });
  }

  // 지금 칩으로 보이는 주문. 일괄 변경은 이 목록과 선택의 교집합에만 한다.
  function visibleShip() {
    return shipList().filter(function (o) { return ui.shipFilter === "all" || o.ship === ui.shipFilter; });
  }

  function trkValue(o) { return ui.trkDraft[o.id] !== undefined ? ui.trkDraft[o.id] : o.tracking; }

  function viewShipping() {
    var all = shipList();
    var list = visibleShip();
    var chips = '<div class="chips" role="group" aria-label="배송 상태">' + SHIP_CHIPS.map(function (c) {
      var n = c[0] === "all" ? all.length : all.filter(function (o) { return o.ship === c[0]; }).length;
      return '<button type="button" data-act="ship-filter" data-f="' + c[0] + '" aria-pressed="' + (ui.shipFilter === c[0]) + '">' + c[1] + ' <span class="chip-n">' + n + "</span></button>";
    }).join("") + "</div>";
    var selCount = list.filter(function (o) { return ui.shipSel[o.id]; }).length;
    var rows = list.map(function (o) {
      var last = o.history[o.history.length - 1];
      return '<tr data-order="' + o.id + '"><td>' + ck("ship-sel", o.id, o.no + " 선택", ui.shipSel[o.id], false) + "</td><td>" + esc(o.no) + "</td><td>" + esc(o.academyName) + '</td><td class="student">' + esc(o.studentName) + "</td>" +
        "<td>" + QB.RECEIVE_LABEL[o.receive] + "</td><td>" + (o.receive === "parcel" ? '<input class="trk" id="trk-' + o.id + '" data-trk="' + o.id + '" value="' + esc(trkValue(o)) + '" placeholder="송장번호" aria-label="' + esc(o.no) + ' 송장번호" inputmode="numeric">' : '<span class="muted">학원으로 일괄</span>') + "</td>" +
        "<td>" + A.shipBadge(o) + (QB.openReturns(o).length ? " " + A.badge("orange", "반품 접수") : "") + "</td><td>" + (last ? A.fmtDT(last.at).slice(5) + " · " + esc(last.by) : "") + "</td></tr>";
    });
    var log = (S.shipLog || []).slice(0, 12).map(function (l) {
      return "<li>" + A.fmtDT(l.at) + " · " + esc(l.orderNo) + " · " + esc(QB.SHIP_LABEL[l.from] || "") + " → <b>" + esc(QB.SHIP_LABEL[l.to] || l.to) + "</b> · " + esc(l.by) + "</li>";
    }).join("");
    return head("배송") + chips +
      '<div class="bulk"><p>선택 <b id="ship-count">' + selCount + '</b>건</p><div class="btn-row">' +
      '<button type="button" class="btn btn-line" data-act="ship-to" data-to="preparing">배송 준비로</button>' +
      '<button type="button" class="btn btn-line" data-act="ship-to" data-to="shipping">배송 중(학원 도착)으로</button>' +
      '<button type="button" class="btn btn-line" data-act="ship-to" data-to="done">수령 완료로</button></div></div>' +
      '<p class="fine">취소된 주문과 입금 전 주문은 이 목록에 없습니다. 지난 단계로 되돌리는 변경은 건너뜁니다. 택배 건은 배송 중으로 바꿀 때 송장번호를 함께 저장합니다.</p>' +
      table("tbl-ship", [{ label: ck("ship-all", "1", "보이는 주문 모두 선택", list.length && selCount === list.length, false) }, { label: "주문번호" }, { label: "학원" }, { label: "수강생" }, { label: "수령" }, { label: "송장번호" }, { label: "상태" }, { label: "최근 변경" }], rows) +
      '<section class="panel"><h2 class="sec-h">상태 변경 기록</h2><ul class="log" id="ship-log">' + (log || "<li>기록이 없습니다.</li>") + "</ul></section>";
  }

  /* ---------- 학원 ---------- */

  function viewAcademies() {
    var rows = S.academies.map(function (a) {
      var st = QB.academyStats(S, a.id, D.SEMESTER_START);
      return '<tr data-academy="' + a.id + '"><td><a class="row-link" href="#/academies/' + a.id + '">' + esc(a.name) + "</a></td><td><code>" + esc(a.code) + "</code></td><td>" + (a.parcel ? "학원 수령 · 택배" : "학원 수령만") +
        '</td><td class="num">' + st.courses + '</td><td class="num">' + st.orders + '</td><td class="num">' + won(st.amount) + "</td><td>" + A.badge(a.active ? "green" : "gray", a.active ? "사용" : "중지") + "</td></tr>";
    });
    return head("학원", '<a class="btn btn-primary" href="#/academies/new">학원 등록</a>') +
      '<p class="muted">학원마다 코드와 주문 주소, QR이 하나씩 있습니다. 이번 학기는 11월 1일부터 셉니다.</p>' +
      table("tbl-acad", [{ label: "학원명" }, { label: "코드" }, { label: "수령 방법" }, { label: "강좌 수", num: true }, { label: "이번 학기 주문", num: true }, { label: "금액(환불 뺀)", num: true }, { label: "상태" }], rows);
  }

  function viewAcademyNew() {
    return '<a class="back" href="#/academies">학원 목록</a>' + head("학원 등록") +
      '<form id="acad-form" class="form narrow" novalidate>' +
      '<div class="fld"><label for="ac-name">학원 이름</label><input id="ac-name" name="name" maxlength="30" required></div>' +
      '<div class="fld"><label for="ac-mgr">담당자</label><input id="ac-mgr" name="manager" maxlength="20" placeholder="예: 원장, 실장"></div>' +
      '<div class="fld"><label for="ac-phone">연락처</label><input id="ac-phone" name="phone" inputmode="tel" placeholder="010-0000-0000"></div>' +
      '<fieldset class="fs"><legend>수령 방법</legend><div class="choices choices-2">' +
      '<label class="choice"><input type="radio" name="parcel" value="0" checked> <span>학원 수령만</span></label>' +
      '<label class="choice"><input type="radio" name="parcel" value="1"> <span>택배 허용</span><span class="choice-sub">배송비 ' + won(QB.PARCEL_FEE) + "</span></label></div></fieldset>" +
      '<p class="hint">저장하면 학원 코드·주문 주소·QR이 바로 만들어집니다. 코드는 헷갈리는 0·O·1·I·L을 쓰지 않습니다.</p>' +
      (ui.acadErr ? '<p class="err-box" role="alert">' + esc(ui.acadErr) + "</p>" : "") +
      '<div class="btn-row"><button type="submit" class="btn btn-primary">저장하고 QR 만들기</button></div></form>';
  }

  function courseBlock(c) {
    var items = c.items.map(function (it, i) {
      var b = bookById(it.bookId);
      if (!b) return "";
      var key = ' data-course="' + c.id + '" data-book="' + b.id + '"';
      return '<li class="item"><span class="item-n">' + (i + 1) + '</span><span class="item-t"><b>' + esc(b.title) + '</b><span class="muted">' + esc(b.publisher) + " · " + won(b.sale) + (b.stock !== "on" ? " · " + QB.STOCK_LABEL[b.stock] : "") + "</span></span>" +
        '<div class="item-acts"><div class="seg seg-sm" role="group" aria-label="' + esc(b.title) + ' 구분">' +
        '<button type="button" data-act="set-req" data-v="1"' + key + ' aria-pressed="' + it.required + '">필수</button>' +
        '<button type="button" data-act="set-req" data-v="0"' + key + ' aria-pressed="' + !it.required + '">선택</button></div>' +
        '<div class="btn-row btn-row-tight"><button type="button" class="btn btn-line btn-sm" data-act="move" data-d="-1"' + key + (i === 0 ? " disabled" : "") + ">위로</button>" +
        '<button type="button" class="btn btn-line btn-sm" data-act="move" data-d="1"' + key + (i === c.items.length - 1 ? " disabled" : "") + ">아래로</button>" +
        '<button type="button" class="btn btn-line btn-sm" data-act="detach"' + key + ">빼기</button></div></div></li>";
    }).join("");
    return '<article class="course-block" data-course="' + c.id + '"><h3 class="cb-h">' + esc(c.name) + ' <span class="muted">' + esc(c.grade) + "</span></h3>" +
      (items ? '<ol class="items">' + items + "</ol>" : '<p class="empty">아직 붙인 교재가 없습니다. 아래에서 찾아 붙이세요.</p>') +
      '<div class="attach"><label for="q-' + c.id + '">교재 검색해서 붙이기</label><input id="q-' + c.id + '" type="search" data-attach="' + c.id + '" value="' + esc(ui.attachQuery[c.id] || "") + '" placeholder="제목·출판사·과목·학년" autocomplete="off">' +
      '<ul class="attach-results" id="ar-' + c.id + '">' + attachResults(c) + "</ul></div></article>";
  }

  function attachResults(c) {
    var q = String(ui.attachQuery[c.id] || "").trim();
    if (!q) return "";
    var tokens = q.split(/\s+/);
    var have = c.items.map(function (it) { return it.bookId; });
    var hits = S.books.filter(function (b) {
      var hay = [b.title, b.publisher, b.subject, b.grade].join(" ");
      return have.indexOf(b.id) < 0 && tokens.every(function (t) { return hay.indexOf(t) >= 0; });
    }).slice(0, 6);
    if (!hits.length) return '<li class="muted">맞는 교재가 없습니다.</li>';
    return hits.map(function (b) {
      return '<li><span>' + esc(b.title) + ' <span class="muted">' + esc(b.publisher) + " · " + esc(b.grade) + " · " + won(b.sale) + '</span></span><button type="button" class="btn btn-line btn-sm" data-act="attach" data-course="' + c.id + '" data-book="' + b.id + '">붙이기</button></li>';
    }).join("");
  }

  function noticeHtml(a) {
    var url = orderUrl(a.code);
    return '<div class="notice"><p class="n-seller">판매·배송·환불: ' + esc(D.DISTRIBUTOR) + "</p>" +
      '<h3 class="n-title">' + esc(a.name) + " 교재 주문 안내</h3>" +
      '<p class="n-lead">학원이 정한 교재를 휴대폰으로 주문하세요. 교재 대금은 학원이 아니라 ' + esc(D.DISTRIBUTOR) + "이 받습니다.</p>" +
      '<div class="n-qr">' + qrSvg(url, a.name + " 교재 주문 QR") + "</div>" +
      '<p class="n-url">' + esc(url) + "</p>" +
      '<ol class="n-steps"><li><b>1</b><span>휴대폰 카메라로 QR을 비추거나 위 주소를 엽니다.</span></li><li><b>2</b><span>학년을 고르고 다니는 강좌를 누릅니다.</span></li><li><b>3</b><span>지정 교재를 담아 주문합니다. 학원 수령이면 학원에서 나눠 줍니다.</span></li></ol>' +
      '<p class="n-foot">주문 조회와 취소·반품은 같은 주소의 \'내 주문\'에서 합니다. 문의: ' + esc(a.name) + (a.phone ? " " + esc(a.phone) : "") + "</p></div>";
  }

  function viewAcademy(id) {
    var a = academyById(id);
    if (!a) return '<a class="back" href="#/academies">학원 목록</a>' + head("학원을 찾지 못했습니다");
    var url = orderUrl(a.code);
    var st = QB.academyStats(S, a.id, D.SEMESTER_START);
    var courses = S.courses.filter(function (c) { return c.academyId === a.id; });
    var others = S.academies.filter(function (x) { return x.id !== a.id && S.courses.some(function (c) { return c.academyId === x.id; }); });
    var fromCourses = ui.copyFrom ? S.courses.filter(function (c) { return c.academyId === ui.copyFrom; }) : [];
    var reissue = ui.confirmReissue
      ? '<div class="box confirm" role="alert"><p class="confirm-h">지금 주소(' + esc(a.code) + ")는 바로 막힙니다.</p><p>예전 QR을 연 사람에게는 '주소가 바뀌었습니다' 화면이 뜹니다. 이미 나눠 준 안내문도 다시 뽑아야 합니다.</p>" +
        '<div class="btn-row btn-row-2"><button type="button" class="btn btn-danger" data-act="reissue-yes">새로 발급</button><button type="button" class="btn btn-line" data-act="reissue-no">그만두기</button></div></div>'
      : "";
    return '<a class="back" href="#/academies">학원 목록</a>' +
      head(esc(a.name) + " " + A.badge(a.active ? "green" : "gray", a.active ? "사용" : "중지"), '<button type="button" class="btn btn-line" data-act="acad-toggle">' + (a.active ? "사용 중지" : "다시 사용") + "</button>") +
      (a.active ? "" : '<p class="warn">사용 중지한 학원입니다. 주문 주소를 열면 \'주문 기간이 아니거나 주소가 바뀌었습니다\' 화면이 뜹니다.</p>') +
      '<section class="panel"><h2 class="sec-h">주문 주소와 QR</h2><div class="qr-row">' +
      '<div class="qr" data-qr-for="' + esc(url) + '">' + qrSvg(url, a.name + " 주문 주소 QR") + "</div>" +
      '<div class="qr-info"><p class="code-line">학원 코드 <b data-code>' + esc(a.code) + "</b></p>" +
      '<div class="fld"><label for="ac-url">주문 주소</label><div class="fld-row"><input id="ac-url" readonly value="' + esc(url) + '"><button type="button" class="btn btn-line" data-act="copy-url">주소 복사</button></div></div>' +
      '<div class="btn-row"><button type="button" class="btn btn-line" data-act="qr-big">QR 크게 보기</button><button type="button" class="btn btn-line" data-act="notice">인쇄용 안내문</button><button type="button" class="btn btn-line" data-act="reissue">주소 새로 발급</button></div>' +
      reissue + ((a.oldCodes || []).length ? '<p class="fine">예전 코드: ' + a.oldCodes.map(esc).join(", ") + " (열면 '주소가 바뀌었습니다' 안내)</p>" : "") + "</div></div></section>" +
      '<section class="panel"><h2 class="sec-h">학원 정보</h2><dl class="kv kv-grid"><div><dt>담당자</dt><dd>' + esc(a.manager || "-") + "</dd></div><div><dt>연락처</dt><dd>" + esc(a.phone || "-") + "</dd></div>" +
      "<div><dt>수령 방법</dt><dd>" + (a.parcel ? "학원 수령 · 택배 허용" : "학원 수령만") + "</dd></div><div><dt>이번 학기 주문</dt><dd>" + st.orders + "건 · " + won(st.amount) + "</dd></div></dl></section>" +
      '<section class="panel" id="courses"><h2 class="sec-h">강좌·지정 교재</h2>' +
      (courses.length ? courses.map(courseBlock).join("") : '<p class="empty">아직 강좌가 없습니다. 강좌를 추가하거나 다른 학원 강좌를 복사하세요.</p>') +
      '<form id="course-add" class="inline-form" novalidate><h3 class="cb-h">강좌 추가</h3><div class="if-row">' +
      '<div class="fld"><label for="cn-name">강좌 이름</label><input id="cn-name" name="name" maxlength="30" placeholder="예: 중2 내신반"></div>' +
      '<div class="fld"><label for="cn-grade">학년</label><select id="cn-grade" name="grade">' + QB.GRADES.map(function (g) { return opt(g, g, "중2"); }).join("") + "</select></div>" +
      '<div class="fld fld-end"><button type="submit" class="btn btn-primary">강좌 추가</button></div></div><p class="err-box" id="course-err" role="alert" hidden></p></form>' +
      '<div class="copy-box"><h3 class="cb-h">다른 학원 강좌 복사</h3>' +
      '<div class="fld"><label for="cp-from">가져올 학원</label><select id="cp-from" data-change="copy-from">' + opt("", "학원을 고르세요", ui.copyFrom) + others.map(function (x) { return opt(x.id, x.name, ui.copyFrom); }).join("") + "</select></div>" +
      (fromCourses.length ? '<ul class="ck-list">' + fromCourses.map(function (c) {
        return '<li><label class="check"><input type="checkbox" name="cp" value="' + c.id + '" checked> <span>' + esc(c.name) + ' <span class="muted">' + esc(c.grade) + " · 교재 " + c.items.length + "권</span></span></label></li>";
      }).join("") + '</ul><div class="btn-row"><button type="button" class="btn btn-line" data-act="copy-do">고른 강좌 복사</button></div>' : "") +
      '<p class="fine">학원이 100곳이 되어도 비슷한 강좌는 여기서 한 번에 가져옵니다. 교재 목록과 필수·선택 표시까지 복사하고, 같은 이름의 강좌는 건너뜁니다.</p></div></section>';
  }

  /* ---------- 교재 ---------- */

  function viewBooks() {
    var selCount = S.books.filter(function (b) { return ui.bookSel[b.id]; }).length;
    var rows = S.books.map(function (b) {
      var r = QB.priceCheck(b.list, b.sale);
      return '<tr data-book="' + b.id + '"><td>' + ck("book-sel", b.id, b.title + " 선택", ui.bookSel[b.id], false) + "</td><td>" + esc(b.publisher) + '</td><td><a class="row-link" href="#/books/' + b.id + '">' + esc(b.title) + "</a></td><td>" + esc(b.subject) + "</td><td>" + esc(b.grade) +
        '</td><td class="num">' + num(b.list) + '</td><td class="num">' + num(b.sale) + '</td><td class="num">' + (r.discountRate ? r.discountRate + "%" : "") + "</td><td>" +
        A.badge(b.stock === "on" ? "green" : b.stock === "out" ? "red" : "orange", QB.STOCK_LABEL[b.stock]) + '</td><td class="num">' + QB.usageCount(S, b.id) + "</td></tr>";
    });
    return head("교재", '<a class="btn btn-primary" href="#/books/new">교재 등록</a>') +
      '<p class="muted">도서정가제에 따라 판매가가 정가의 90%보다 낮으면 저장되지 않습니다. ' + esc(QB.PRICE_NOTE) + "</p>" +
      '<div class="bulk"><p>선택 <b id="book-count">' + selCount + '</b>권</p><div class="btn-row">' +
      '<button type="button" class="btn btn-line" data-act="stock" data-v="out">품절로</button><button type="button" class="btn btn-line" data-act="stock" data-v="on">판매 중으로</button><button type="button" class="btn btn-line" data-act="stock" data-v="soon">입고 예정으로</button></div></div>' +
      table("tbl-bookmaster", [{ label: ck("book-all", "1", "교재 모두 선택", selCount === S.books.length, false) }, { label: "출판사" }, { label: "제목" }, { label: "과목" }, { label: "학년" }, { label: "정가", num: true }, { label: "판매가", num: true }, { label: "할인율", num: true }, { label: "재고" }, { label: "쓰는 학원", num: true }], rows);
  }

  function viewBook(id) {
    var isNewBook = id === "new";
    var b = isNewBook ? { id: "", title: "", publisher: "", subject: "", grade: "중1", isbn: "979-11-00000-", list: "", sale: "", stock: "on", composition: "" } : bookById(id);
    if (!b) return '<a class="back" href="#/books">교재 목록</a>' + head("교재를 찾지 못했습니다");
    var pubs = Array.from(new Set(S.books.map(function (x) { return x.publisher; })));
    var check = b.list ? QB.priceCheck(b.list, b.sale) : null;
    return '<a class="back" href="#/books">교재 목록</a>' + head(isNewBook ? "교재 등록" : "교재 수정") +
      '<form id="book-form" class="form narrow" novalidate data-id="' + esc(b.id) + '">' +
      '<div class="fld"><label for="bk-title">제목</label><input id="bk-title" name="title" value="' + esc(b.title) + '"></div>' +
      '<div class="fld"><label for="bk-pub">출판사</label><input id="bk-pub" name="publisher" list="pub-list" value="' + esc(b.publisher) + '"><datalist id="pub-list">' + pubs.map(function (p) { return '<option value="' + esc(p) + '">'; }).join("") + "</datalist></div>" +
      '<div class="form-2"><div class="fld"><label for="bk-sub">과목</label><input id="bk-sub" name="subject" value="' + esc(b.subject) + '"></div>' +
      '<div class="fld"><label for="bk-grade">학년</label><select id="bk-grade" name="grade">' + QB.GRADES.map(function (g) { return opt(g, g, b.grade); }).join("") + "</select></div></div>" +
      '<div class="fld"><label for="bk-isbn">ISBN</label><input id="bk-isbn" name="isbn" value="' + esc(b.isbn) + '"></div>' +
      '<div class="fld"><label for="bk-comp">구성</label><input id="bk-comp" name="composition" value="' + esc(b.composition) + '" placeholder="예: 본책 + 해설집"></div>' +
      '<div class="form-2"><div class="fld"><label for="bk-list">정가(원)</label><input id="bk-list" name="list" inputmode="numeric" value="' + esc(b.list) + '"></div>' +
      '<div class="fld"><label for="bk-sale">판매가(원)</label><input id="bk-sale" name="sale" inputmode="numeric" value="' + esc(b.sale) + '"></div></div>' +
      '<p class="price-out' + (check && !check.ok ? " is-bad" : "") + '" id="price-out" aria-live="polite">' + (check ? priceText(check) : "정가와 판매가를 넣으면 할인율을 계산합니다.") + "</p>" +
      '<p class="hint">' + esc(QB.PRICE_NOTE) + "</p>" +
      '<div class="fld"><label for="bk-stock">재고 상태</label><select id="bk-stock" name="stock">' + Object.keys(QB.STOCK_LABEL).map(function (k) { return opt(k, QB.STOCK_LABEL[k], b.stock); }).join("") + "</select></div>" +
      '<p class="err-box" id="book-err" role="alert" hidden></p>' +
      '<div class="btn-row"><button type="submit" class="btn btn-primary">저장</button><a class="btn btn-line" href="#/books">목록으로</a></div></form>';
  }

  function priceText(r) {
    if (r.ok) return "할인율 " + r.discountRate + "% · 도서정가제 범위 안";
    return r.message + (r.discountRate !== null ? " 지금 할인율 " + r.discountRate + "%." : "");
  }

  /* ---------- 피드백 ---------- */

  function viewFeedback() {
    var list = S.feedback.slice().sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); });
    var avg = list.length ? Math.round((list.reduce(function (s, f) { return s + f.stars; }, 0) / list.length) * 10) / 10 : 0;
    var rows = list.map(function (f) {
      return "<tr><td>" + esc(f.academyName) + "</td><td>" + A.fmtDate(f.at) + "</td><td>" + A.stars(f.stars) + "</td><td>" + (f.text ? esc(f.text) : '<span class="muted">(별점만)</span>') + "</td></tr>";
    });
    return head("피드백") +
      '<div class="kpis kpis-2 cards"><div class="kpi"><p class="kpi-l">별점 평균</p><p class="kpi-v">' + avg.toFixed(1) + " / 5</p></div>" +
      '<div class="kpi"><p class="kpi-l">의견 수</p><p class="kpi-v">' + list.length + "건</p></div></div>" +
      table("tbl-fb", [{ label: "학원" }, { label: "날짜" }, { label: "별점" }, { label: "한 줄" }], rows, { empty: "아직 의견이 없습니다." });
  }

  /* ---------- 그리기 ---------- */

  var lastKey = "";
  var firstDone = false;

  function render() {
    pendingExternal = false;
    var r = parseRoute();
    var view;
    if (r.section === "orders") view = viewOrders();
    else if (r.section === "payments") view = r.id ? viewPayment(r.id) : viewPayments();
    else if (r.section === "shipping") view = viewShipping();
    else if (r.section === "academies") view = r.id === "new" ? viewAcademyNew() : r.id ? viewAcademy(r.id) : viewAcademies();
    else if (r.section === "books") view = r.id ? viewBook(r.id) : viewBooks();
    else view = viewFeedback();
    var nav = '<nav class="adm-nav" aria-label="관리 메뉴">' + MENU.map(function (m) {
      return '<a href="#/' + m[0] + '"' + (m[0] === r.section ? ' aria-current="page"' : "") + ">" + m[1] + "</a>";
    }).join("") + "</nav>";
    app.innerHTML = A.band("admin") +
      '<div class="adm"><header class="adm-top"><div class="adm-top-in"><p class="adm-brand">' + esc(D.DISTRIBUTOR) + ' <span>관리자</span></p>' +
      '<p class="adm-login">시연에서는 로그인 없이 열립니다 · 실제는 총판 직원 계정과 권한</p></div></header>' +
      '<div class="adm-body">' + nav + '<main id="main" class="adm-main">' + view + "</main></div></div>";
    if (r.section === "payments" && r.id) updateRefundCalc();
    var key = window.location.hash;
    if (key !== lastKey) {
      lastKey = key;
      var h1 = app.querySelector("main h1");
      if (h1 && firstDone) h1.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    var note = A.takeBootNote();
    if (note) A.toast(note);
    firstDone = true;
  }

  /* ---------- 입력 ---------- */

  function act(name, t) {
    var r = parseRoute();
    if (name === "view") { ui.view = t.dataset.view; render(); return; }
    if (name === "seen") { persist(Object.assign({}, S, { adminSeenAt: new Date().toISOString() })); render(); A.toast("새 주문을 확인했습니다."); return; }
    if (name === "reveal") { ui.reveal[t.dataset.order] = !ui.reveal[t.dataset.order]; render(); return; }
    if (name === "ft-clear") { ui.filter = { from: "", to: "", academyId: "", courseId: "", status: "all" }; render(); return; }
    if (name === "csv") {
      A.download("주문집계-" + (ui.view === "book" ? "교재별" : "명단") + "-" + today().replace(/-/g, "") + ".csv", QB.csvFile(csvRows()), "text/csv;charset=utf-8");
      A.toast("CSV 파일을 내려받았습니다.");
      return;
    }
    if (name === "dist-open") { openDist(); return; }
    if (name === "dist-print") { A.printHtml(distHtml(ui.distAcademy)); return; }
    if (name === "refund-all") { ui.confirmAll = t.dataset.order; render(); return; }
    if (name === "refund-all-no") { ui.confirmAll = null; render(); return; }
    if (name === "refund-all-yes") {
      var o = QB.findOrder(S, t.dataset.order);
      var info = QB.refundable(o);
      var reason = (document.getElementById("rf-reason") || {}).value || "전체 환불";
      doRefund(o, QB.fullRefundIds(o), info.shipping > 0, reason);
      ui.confirmAll = null;
      return;
    }
    if (name === "cancel-unpaid") {
      var ou = QB.findOrder(S, t.dataset.order);
      persist(QB.replaceOrder(S, QB.cancelUnpaid(ou, { by: BY })));
      render();
      A.toast("입금 전 주문을 취소했습니다.");
      return;
    }
    if (name === "ship-filter") { ui.shipFilter = t.dataset.f; ui.shipSel = {}; render(); return; }
    if (name === "ship-to") {
      var ids = visibleShip().filter(function (o2) { return ui.shipSel[o2.id]; }).map(function (o2) { return o2.id; });
      if (!ids.length) { A.toast("바꿀 주문을 먼저 골라 주세요."); return; }
      var tracking = {};
      ids.forEach(function (id) { if (ui.trkDraft[id] !== undefined) tracking[id] = ui.trkDraft[id]; });
      var res = QB.changeShip(S, ids, t.dataset.to, { by: BY, tracking: tracking });
      persist(res.state);
      res.changed.forEach(function (id) { delete ui.shipSel[id]; delete ui.trkDraft[id]; });
      render();
      A.toast(res.changed.length + "건을 '" + QB.SHIP_LABEL[t.dataset.to] + "'(으)로 바꿨습니다." + (res.skipped.length ? " " + res.skipped.length + "건은 그대로 두었습니다(" + Array.from(new Set(res.skipped.map(function (k) { return k.reason; }))).join(", ") + ")." : ""));
      return;
    }
    if (name === "acad-toggle" || name === "reissue" || name === "reissue-yes" || name === "reissue-no" || name === "copy-url" || name === "qr-big" || name === "notice" || name === "copy-do") { academyAct(name, r.id); return; }
    if (name === "set-req" || name === "move" || name === "detach" || name === "attach") { courseAct(name, t); return; }
    if (name === "notice-print") { A.printHtml(noticeHtml(academyById(r.id))); return; }
    if (name === "stock") {
      var bids = S.books.filter(function (b) { return ui.bookSel[b.id]; }).map(function (b) { return b.id; });
      if (!bids.length) { A.toast("바꿀 교재를 먼저 골라 주세요."); return; }
      persist(QB.setStock(S, bids, t.dataset.v));
      ui.bookSel = {};
      render();
      A.toast(bids.length + "권을 '" + QB.STOCK_LABEL[t.dataset.v] + "'(으)로 바꿨습니다.");
    }
  }

  function academyAct(name, id) {
    var a = academyById(id);
    if (!a) return;
    if (name === "acad-toggle") { persist(QB.setAcademyActive(S, id, !a.active)); render(); A.toast(a.active ? "사용을 멈췄습니다. 주문 주소가 바로 닫힙니다." : "다시 주문을 받습니다."); return; }
    if (name === "reissue") { ui.confirmReissue = true; render(); var c = document.querySelector(".confirm .confirm-h"); if (c) { c.setAttribute("tabindex", "-1"); c.focus(); } return; }
    if (name === "reissue-no") { ui.confirmReissue = false; render(); return; }
    if (name === "reissue-yes") { persist(QB.reissueCode(S, id)); ui.confirmReissue = false; render(); A.toast("새 주소를 발급했습니다. 예전 주소는 바로 막혔습니다."); return; }
    if (name === "copy-url") {
      var input = document.getElementById("ac-url");
      var fallback = function () { input.focus(); input.select(); A.toast("주소를 골라 두었습니다. 길게 누르거나 Ctrl+C로 복사해 주세요."); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(input.value).then(function () { A.toast("주소를 복사했습니다."); }, fallback);
      else fallback();
      return;
    }
    if (name === "qr-big") {
      var url = orderUrl(a.code);
      openSheet({ title: a.name + " QR", body: '<div class="qr qr-big">' + qrSvg(url, a.name + " 주문 주소 QR") + '</div><p class="n-url">' + esc(url) + '</p><p class="fine">휴대폰 카메라로 비추면 바로 주문 화면이 열립니다.</p>' }, function () { academyAct("qr-big", id); });
      return;
    }
    if (name === "notice") {
      openSheet({ title: "인쇄용 안내문", body: '<p class="fine">A4 한 장으로 인쇄됩니다. 학원 게시판이나 가정통신문에 붙이세요.</p><div class="paper a4">' + noticeHtml(a) + "</div>", foot: '<button type="button" class="btn btn-primary btn-block" data-act="notice-print">안내문 인쇄</button>', cls: "sheet-wide" }, function () { academyAct("notice", id); });
      return;
    }
    if (name === "copy-do") {
      var ids = Array.from(document.querySelectorAll('input[name="cp"]:checked')).map(function (x) { return x.value; });
      var res = QB.copyCourses(S, ui.copyFrom, id, ids);
      persist(res.state);
      render();
      A.toast(res.copied.length ? "강좌 " + res.copied.length + "개를 복사했습니다." : "복사할 새 강좌가 없습니다(같은 이름은 건너뜀).");
    }
  }

  function courseAct(name, t) {
    var cid = t.dataset.course;
    var bid = t.dataset.book;
    if (name === "set-req") persist(QB.setRequired(S, cid, bid, t.dataset.v === "1"));
    if (name === "move") persist(QB.moveItem(S, cid, bid, Number(t.dataset.d)));
    if (name === "detach") persist(QB.detachBook(S, cid, bid));
    if (name === "attach") persist(QB.attachBook(S, cid, bid, true));
    render();
    if (name === "attach") A.toast("교재를 붙였습니다(필수). 선택으로 바꾸려면 '선택'을 누르세요.");
  }

  function doRefund(o, ids, ship, reason) {
    var next;
    try {
      next = QB.applyRefund(o, ids, ship, { reason: reason, by: BY });
    } catch (e) {
      var err = document.getElementById("refund-err");
      if (err) { err.textContent = e.message; err.hidden = false; err.setAttribute("tabindex", "-1"); err.focus(); }
      return false;
    }
    var amount = next.refunds[next.refunds.length - 1].amount;
    persist(QB.replaceOrder(S, next));
    render();
    A.toast(won(amount) + "을 환불했습니다.");
    return true;
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t || t.disabled) return;
    if (t.dataset.act === "reset" || t.dataset.act === "sheet-close") return;
    act(t.dataset.act, t);
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.closest("#filters")) {
      ui.filter = Object.assign({}, ui.filter, (function () { var o = {}; o[t.name] = t.value; return o; })());
      if (t.name === "academyId") ui.filter.courseId = "";
      render();
      var again = document.getElementById(t.id);
      if (again) again.focus();
      return;
    }
    if (t.name === "ship-sel") { ui.shipSel[t.value] = t.checked; syncCount("ship-sel", "ship-count"); return; }
    if (t.name === "ship-all") {
      visibleShip().forEach(function (o) { ui.shipSel[o.id] = t.checked; });
      render();
      return;
    }
    if (t.name === "book-sel") { ui.bookSel[t.value] = t.checked; syncCount("book-sel", "book-count"); return; }
    if (t.name === "book-all") { S.books.forEach(function (b) { ui.bookSel[b.id] = t.checked; }); render(); return; }
    if (t.closest("#refund-form")) { updateRefundCalc(); return; }
    if (t.dataset.change === "dist-ac") { ui.distAcademy = t.value; openDist(); return; }
    if (t.dataset.change === "copy-from") { ui.copyFrom = t.value; render(); var cp = document.getElementById("cp-from"); if (cp) cp.focus(); }
  });

  function syncCount(name, outId) {
    var n = document.querySelectorAll('input[name="' + name + '"]:checked').length;
    var out = document.getElementById(outId);
    if (out) out.textContent = n;
  }

  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.dataset.trk) { ui.trkDraft[t.dataset.trk] = t.value; return; }
    if (t.dataset.attach) {
      ui.attachQuery[t.dataset.attach] = t.value;
      var c = S.courses.find(function (x) { return x.id === t.dataset.attach; });
      var ul = document.getElementById("ar-" + c.id);
      if (ul) ul.innerHTML = attachResults(c);
      return;
    }
    if (t.closest("#book-form") && (t.name === "list" || t.name === "sale")) {
      var form = t.form;
      var r = QB.priceCheck(Number(form.list.value), Number(form.sale.value));
      var out = document.getElementById("price-out");
      out.textContent = priceText(r);
      out.className = "price-out" + (r.ok ? "" : " is-bad");
    }
  });

  document.addEventListener("submit", function (e) {
    var form = e.target;
    e.preventDefault();
    var r = parseRoute();
    if (form.id === "acad-form") {
      var fd = new FormData(form);
      try {
        var res = QB.createAcademy(S, { name: fd.get("name"), manager: fd.get("manager"), phone: fd.get("phone"), parcel: fd.get("parcel") === "1" });
        persist(res.state);
        ui.acadErr = "";
        ui.confirmReissue = false;
        window.location.hash = "#/academies/" + res.academy.id;
        A.toast("학원을 등록했습니다. 코드 " + res.academy.code + "와 QR이 만들어졌습니다.");
      } catch (err) {
        ui.acadErr = err.message;
        render();
      }
      return;
    }
    if (form.id === "course-add") {
      var fd2 = new FormData(form);
      try {
        persist(QB.addCourse(S, r.id, { name: fd2.get("name"), grade: fd2.get("grade") }).state);
        render();
        A.toast("강좌를 추가했습니다. 교재를 검색해서 붙이세요.");
      } catch (err2) {
        var ce = document.getElementById("course-err");
        ce.textContent = err2.message;
        ce.hidden = false;
      }
      return;
    }
    if (form.id === "refund-form") {
      var o = QB.findOrder(S, form.dataset.order);
      var ids = Array.from(form.querySelectorAll('input[name="line"]:checked')).map(function (x) { return x.value; });
      var ship = Boolean(form.querySelector('input[name="ship"]:checked'));
      doRefund(o, ids, ship, form.reason.value);
      return;
    }
    if (form.id === "book-form") {
      var fd3 = new FormData(form);
      var input = { id: form.dataset.id || undefined, title: fd3.get("title"), publisher: fd3.get("publisher"), subject: fd3.get("subject"), grade: fd3.get("grade"), isbn: fd3.get("isbn"), composition: fd3.get("composition"), list: Number(fd3.get("list")), sale: Number(fd3.get("sale")), stock: fd3.get("stock") };
      var saved = QB.saveBook(S, input);
      if (!saved.ok) {
        var be = document.getElementById("book-err");
        be.textContent = saved.message;
        be.hidden = false;
        var f = form.querySelector('[name="' + saved.field + '"]');
        if (f) { f.setAttribute("aria-invalid", "true"); f.focus(); }
        return;
      }
      persist(saved.state);
      window.location.hash = "#/books";
      A.toast("'" + saved.book.title + "'을(를) 저장했습니다. " + saved.message);
    }
  });

  window.addEventListener("hashchange", function () {
    if (A.sheet.isOpen()) A.sheet.close();
    ui.confirmReissue = false;
    ui.confirmAll = null;
    ui.acadErr = "";
    render();
  });

  // 쓰고 있는 폼이 있거나 시트가 열려 있으면 다른 탭 변경을 미뤘다가 편집이 끝날 때 반영한다.
  function isBusy() {
    return Boolean(document.querySelector("#book-form, #acad-form, #refund-form, #course-add input:focus, #course-add select:focus")) || A.sheet.isOpen();
  }

  function flushPending() {
    if (pendingExternal && !isBusy()) A.keepFocus(render);
  }

  // 다른 탭(주문 화면)에서 들어온 주문을 새로 고침 없이 반영한다. 송장번호처럼 입력 중인 칸은 초안과 포커스를 지킨다.
  A.onExternalChange(function (next) {
    S = next;
    if (ui.sheetRefresh && A.sheet.isOpen()) ui.sheetRefresh();
    if (isBusy()) { pendingExternal = true; return; }
    A.keepFocus(render);
  });

  document.addEventListener("qb:sheet-closed", flushPending);
  document.addEventListener("focusout", function (e) {
    if (!pendingExternal) return;
    var form = e.target.closest ? e.target.closest("form") : null;
    if (form && e.relatedTarget && form.contains(e.relatedTarget)) return;
    window.setTimeout(flushPending, 0);
  });

  render();
})();
