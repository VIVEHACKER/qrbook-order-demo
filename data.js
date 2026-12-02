/* 시연용 가상 데이터와 처음 상태. 상호·출판사·사람 이름은 모두 지어낸 것이다. */
(function (root, factory) {
  var data = factory();
  if (typeof module === "object" && module.exports) module.exports = data;
  if (root) root.QB_DATA = data;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  var STORE_KEY = "qrbook-demo-v1";
  var SCHEMA = 1;
  var DEMO_OTP = "482913";
  var DISTRIBUTOR = "예시교재 총판";
  var SEMESTER_START = "2026-11-01";
  var PARCEL_FEE = 3000;

  var ACADEMIES = [
    { id: "a1", code: "K7Q2MD", name: "예시수학학원", levels: "초·중", manager: "담당 실장(가상)", phone: "010-0000-2101", parcel: false },
    { id: "a2", code: "HW3NXP", name: "예시영어학원", levels: "중·고", manager: "원장(가상)", phone: "010-0000-2102", parcel: false },
    { id: "a3", code: "R5TB8C", name: "예시국어논술", levels: "초", manager: "원장(가상)", phone: "010-0000-2103", parcel: false },
    { id: "a4", code: "M9VA4E", name: "예시종합학원", levels: "중·고", manager: "담당 실장(가상)", phone: "010-0000-2104", parcel: true },
  ];

  var PUB = { A: "예시출판", B: "가온북스(가상)", C: "나래교육(가상)", D: "솔빛교재(가상)", E: "다올학습(가상)" };

  // [id, 제목, 출판사, 과목, 학년, 정가, 판매가, 재고, 구성]
  var BOOK_ROWS = [
    ["b1", "핵심개념 수학 초5-2", "A", "수학", "초5", 13000, 11700, "on", "본책 + 해설집"],
    ["b2", "연산 다지기 초6", "B", "수학", "초6", 9000, 9000, "on", "본책(따로 떼는 연습장 포함)"],
    ["b3", "핵심개념 수학 중2-1", "A", "수학", "중2", 16000, 14400, "on", "본책 + 해설집 + 단원 평가지"],
    ["b4", "유형 마스터 중2-1", "C", "수학", "중2", 18000, 16200, "on", "본책 + 정답과 풀이"],
    ["b5", "서술형 집중 중2", "D", "수학", "중2", 12000, 12000, "on", "본책 + 채점 기준표"],
    ["b6", "핵심개념 수학 중3-1", "A", "수학", "중3", 16000, 14400, "on", "본책 + 해설집"],
    ["b7", "수학(상) 기본서", "E", "수학", "고1", 22000, 19800, "on", "본책 + 정답과 풀이"],
    ["b8", "중학 영문법 정리 2", "B", "영어", "중2", 15000, 13500, "on", "본책 + 워크북"],
    ["b9", "중등 영어 듣기 20회", "C", "영어", "중3", 11000, 10500, "on", "본책 + 듣기 대본(음원은 출판사 누리집)"],
    ["b10", "고등 영어 독해 기본", "D", "영어", "고1", 17000, 15300, "on", "본책 + 해석집"],
    ["b11", "고교 영단어 1800", "E", "영어", "고2", 14000, 12600, "out", "본책 + 미니 단어장"],
    ["b12", "초등 독해 사다리 4단계", "A", "국어", "초4", 12000, 10800, "on", "본책 + 정답"],
    ["b13", "초등 어휘 노트 5", "B", "국어", "초5", 9500, 9500, "soon", "본책"],
    ["b14", "논술 첫걸음 초5·6", "C", "국어", "초6", 13500, 12150, "on", "본책 + 첨삭 노트"],
    ["b15", "중등 국어 문법 한 권", "D", "국어", "중2", 15500, 13950, "on", "본책 + 정답과 풀이"],
    ["b16", "중등 과학 개념 3-1", "E", "과학", "중3", 16500, 14850, "on", "본책 + 실험 정리 노트"],
    ["b17", "고등 통합과학 기본", "A", "과학", "고1", 24000, 21600, "on", "본책 + 해설집"],
    ["b18", "고등 한국사 요점", "B", "사회", "고1", 13000, 12350, "on", "본책 + 연표 카드"],
  ];

  // [id, 학원, 강좌 이름, 학년, [[교재, 필수 여부, 학원 메모]]]
  var COURSE_ROWS = [
    ["c1", "a1", "초5 개념반", "초5", [["b1", true, "2학기 전 단원을 씁니다."], ["b2", false, "연산이 약한 학생만 사 주세요."]]],
    ["c2", "a1", "중2 내신반", "중2", [["b3", true, "1학기 중간고사 범위까지 씁니다."], ["b4", true, "숙제용입니다."], ["b5", false, "서술형 대비가 필요한 학생만."]]],
    ["c3", "a1", "중3 선행반", "중3", [["b6", true, "겨울방학 8주 과정 교재입니다."]]],
    ["c4", "a2", "중2 문법반", "중2", [["b8", true, "워크북까지 매주 씁니다."], ["b9", false, "듣기 평가 대비용."]]],
    ["c5", "a2", "고1 독해반", "고1", [["b10", true, ""], ["b11", false, "어휘가 부족한 학생에게 권합니다."]]],
    ["c6", "a3", "초4 독해반", "초4", [["b12", true, "수업 시간에 같이 풉니다."]]],
    ["c7", "a3", "초5·6 논술반", "초5", [["b13", true, "입고되면 학원으로 바로 보냅니다."], ["b14", false, ""]]],
    ["c8", "a4", "중2 국어·수학반", "중2", [["b15", true, ""], ["b3", true, ""]]],
    ["c9", "a4", "중3 과학반", "중3", [["b16", true, "실험 노트는 수업 때 걷습니다."], ["b6", false, ""]]],
    ["c10", "a4", "고1 통합반", "고1", [["b17", true, ""], ["b18", true, ""], ["b7", false, "수학 보충이 필요한 학생만."]]],
  ];

  // [순번, 학원, 일시, 수강생, 학년, 보호자, 휴대폰 끝, 결제 수단, 수령, [[교재, 강좌, 수량]], 배송 상태, 결제 상태, 환불할 줄 번호, 반품 접수]
  var ORDER_ROWS = [
    [1, "a1", "2026-11-20T10:12:00+09:00", "김하늘", "중2", "김가람", "3101", "card", "pickup", [["b3", "c2", 1], ["b4", "c2", 1]], "done", "paid", null],
    [2, "a2", "2026-11-21T19:40:00+09:00", "이도윤", "중2", "이수진", "3102", "easy", "pickup", [["b8", "c4", 1]], "done", "paid", null, ["2026-11-30T09:20:00+09:00", 1, "학교에서 같은 교재를 받았습니다"]],
    [3, "a4", "2026-11-22T09:05:00+09:00", "박서연", "고1", "박지훈", "3103", "card", "parcel", [["b17", "c10", 1], ["b18", "c10", 1]], "shipping", "paid", null],
    [4, "a3", "2026-11-23T14:30:00+09:00", "최지호", "초4", "최은정", "3104", "bank", "pickup", [["b12", "c6", 1]], "shipping", "paid", null],
    [5, "a1", "2026-11-24T20:16:00+09:00", "정하린", "초5", "정민호", "3105", "card", "pickup", [["b1", "c1", 1], ["b2", "c1", 1]], "preparing", "paid", null],
    [6, "a4", "2026-11-25T11:48:00+09:00", "강민준", "중2", "강소영", "3106", "card", "pickup", [["b15", "c8", 1], ["b3", "c8", 1]], "preparing", "partial", [1]],
    [7, "a2", "2026-11-26T16:22:00+09:00", "윤채원", "고1", "윤태경", "3107", "card", "pickup", [["b10", "c5", 1]], "cancelled", "refunded", [1]],
    [8, "a1", "2026-11-27T08:55:00+09:00", "임시우", "중3", "임혜원", "3108", "vbank", "pickup", [["b6", "c3", 1]], "received", "waiting", null],
    [9, "a3", "2026-11-28T21:03:00+09:00", "한지안", "초5", "한상우", "3109", "easy", "pickup", [["b13", "c7", 1], ["b14", "c7", 1]], "received", "paid", null],
    [10, "a1", "2026-11-29T13:37:00+09:00", "오예린", "중2", "오나경", "3110", "card", "pickup", [["b3", "c2", 1], ["b4", "c2", 1], ["b5", "c2", 1]], "received", "paid", null],
    [11, "a4", "2026-11-30T17:20:00+09:00", "서준우", "중3", "서윤희", "3111", "bank", "parcel", [["b16", "c9", 1]], "preparing", "paid", null],
    [12, "a2", "2026-12-01T10:09:00+09:00", "신다인", "중2", "신동현", "3112", "card", "pickup", [["b8", "c4", 1], ["b9", "c4", 1]], "received", "paid", null],
  ];

  var FEEDBACK_ROWS = [
    ["f1", "a1", "2026-11-20T10:20:00+09:00", 5, "학원에서 준 QR로 바로 주문해서 편했어요."],
    ["f2", "a2", "2026-11-21T19:45:00+09:00", 4, "교재가 한 화면에 모여 있어 헷갈리지 않았습니다."],
    ["f3", "a4", "2026-11-22T09:10:00+09:00", 4, "택배로 받을 수 있어 좋았어요."],
    ["f4", "a3", "2026-11-28T21:10:00+09:00", 3, "입고 예정 교재는 언제 오는지 날짜가 있으면 좋겠어요."],
  ];

  var SHIP_STEPS = { received: [], preparing: ["preparing"], shipping: ["preparing", "shipping"], done: ["preparing", "shipping", "done"], cancelled: [] };

  function pad(n, w) { var s = String(n); while (s.length < w) s = "0" + s; return s; }

  function seed() {
    var books = BOOK_ROWS.map(function (r) {
      var n = Number(r[0].slice(1));
      return {
        id: r[0], title: r[1], publisher: PUB[r[2]], subject: r[3], grade: r[4],
        isbn: "979-11-00000-" + pad(n, 2) + "-" + ((n * 7) % 10),
        list: r[5], sale: r[6], stock: r[7], composition: r[8],
      };
    });
    var bookById = {};
    books.forEach(function (b) { bookById[b.id] = b; });
    var academies = ACADEMIES.map(function (a) {
      return { id: a.id, code: a.code, oldCodes: [], name: a.name, levels: a.levels, manager: a.manager, phone: a.phone, parcel: a.parcel, active: true, createdAt: "2026-11-01T09:00:00+09:00" };
    });
    var academyById = {};
    academies.forEach(function (a) { academyById[a.id] = a; });
    var courses = COURSE_ROWS.map(function (r) {
      return { id: r[0], academyId: r[1], name: r[2], grade: r[3], items: r[4].map(function (it) { return { bookId: it[0], required: it[1], memo: it[2] }; }) };
    });
    var courseById = {};
    courses.forEach(function (c) { courseById[c.id] = c; });
    var log = [];
    var orders = ORDER_ROWS.map(function (r) {
      var seq = r[0];
      var at = r[2];
      var day = at.slice(0, 10);
      var academy = academyById[r[1]];
      var lines = r[9].map(function (l, i) {
        var b = bookById[l[0]];
        var c = courseById[l[1]];
        return { id: "l" + (i + 1), bookId: b.id, title: b.title, publisher: b.publisher, courseId: c.id, courseName: c.name, qty: l[2], unit: b.sale, list: b.list };
      });
      var fee = r[8] === "parcel" ? PARCEL_FEE : 0;
      var amount = lines.reduce(function (s, l) { return s + l.unit * l.qty; }, 0) + fee;
      var order = {
        id: "o" + seq, no: "QB-" + day.replace(/-/g, "") + "-" + pad(seq, 4), token: "seed" + pad(seq, 4) + "x7",
        academyId: academy.id, academyName: academy.name, createdAt: at, day: day,
        buyer: "guardian", guardianName: r[5], guardianPhone: "010-0000-" + r[6], studentName: r[3], studentGrade: r[4],
        receive: r[8], address: r[8] === "parcel" ? "가상시 예시구 샘플로 " + (10 + seq) + ", 10" + seq + "호" : "", fee: fee, pin: "123456",
        lines: lines, amount: amount, payMethod: r[7], payStatus: "paid", paidAt: r[7] === "vbank" ? null : at,
        ship: "received", tracking: "", refunds: [], returns: [], history: [{ at: at, from: null, to: "received", by: "주문" }],
      };
      var steps = SHIP_STEPS[r[10]] || [];
      steps.forEach(function (to, i) {
        var when = day + "T1" + (5 + i) + ":00:00+09:00";
        var from = order.ship;
        order.ship = to;
        if (to === "shipping" && r[8] === "parcel") order.tracking = "5120" + pad(seq, 4) + "8800";
        order.history.push({ at: when, from: from, to: to, by: "시연 관리자" });
        log.push({ at: when, orderId: order.id, orderNo: order.no, from: from, to: to, by: "시연 관리자" });
      });
      if (r[11] === "waiting") order.payStatus = "waiting";
      if (r[13]) order.returns.push({ id: "rt1", at: r[13][0], lineIds: ["l" + r[13][1]], reason: r[13][2], status: "requested" });
      if (r[12]) {
        var ids = r[12].map(function (n) { return "l" + n; });
        var refundAmount = lines.filter(function (l) { return ids.indexOf(l.id) >= 0; }).reduce(function (s, l) { return s + l.unit * l.qty; }, 0);
        var whenR = day + "T18:30:00+09:00";
        order.refunds.push({ id: "r1", at: whenR, lineIds: ids, shipping: false, amount: refundAmount, reason: r[11] === "refunded" ? "수강 취소" : "같은 교재를 이미 가지고 있음", by: "시연 관리자" });
        order.payStatus = r[11];
        if (r[10] === "cancelled") {
          order.history.push({ at: whenR, from: "received", to: "cancelled", by: "시연 관리자" });
          order.ship = "cancelled";
        }
      }
      return order;
    });
    var feedback = FEEDBACK_ROWS.map(function (f) {
      return { id: f[0], academyId: f[1], academyName: academyById[f[1]].name, at: f[2], stars: f[3], text: f[4] };
    });
    orders.reverse();
    return {
      schema: SCHEMA,
      seq: ORDER_ROWS.length,
      academies: academies,
      books: books,
      courses: courses,
      orders: orders,
      feedback: feedback,
      shipLog: log.sort(function (a, b) { return a.at < b.at ? 1 : -1; }),
      locks: {},
      adminSeenAt: "2026-12-01T23:59:59+09:00",
      device: { carts: {}, drafts: {}, myOrders: [] },
    };
  }

  return {
    STORE_KEY: STORE_KEY,
    SCHEMA: SCHEMA,
    DEMO_OTP: DEMO_OTP,
    DISTRIBUTOR: DISTRIBUTOR,
    SEMESTER_START: SEMESTER_START,
    PARCEL_FEE: PARCEL_FEE,
    seed: seed,
  };
});
