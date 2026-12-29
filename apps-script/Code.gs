/* =====================================================================
   배드민턴 게임 매칭 게임보드 — 공유 저장소 (v79.21 · 승리 리모컨 접수 큐 추가)
   ---------------------------------------------------------------------
   쓰는 법 (처음 한 번, 약 3분)
     1) script.google.com → 새 프로젝트
     2) 이 파일 내용을 전부 붙여넣고 저장(💾)
     3) 배포 → 새 배포 → 유형 [웹 앱]
        · 설명: 배드민턴 게임 매칭 현황
        · 다음 사용자로 실행: 나
        · 액세스 권한이 있는 사용자: 모든 사용자      ← 이게 '모든 사용자'여야 회원 폰에서 열립니다
     4) 나온 웹 앱 주소(…/exec)를 태블릿 게임보드의
        [⋯ → 📡 현황 동기화] 칸에 붙여넣고 [저장하고 연결 확인]
     5) 코드를 고친 뒤에는 배포 → 배포 관리 → ✏️ 수정 → 버전 [새 버전] → 배포
        ★ v79.21은 이 파일을 한 번 새로 붙여넣고 [새 버전]으로 다시 배포해야
          '승리 리모컨(remote.html)'의 원격 승리 접수가 실제로 쌓입니다.
          (배포 전에도 기존 보드·현황 화면은 이전과 똑같이 동작합니다.)

   동작 (v79.21)
     · doGet  : 회원 폰이 5초마다 읽어 갑니다. callback=… 이 붙으면 JSONP(script 태그)로 응답
     · doGet?type=winq : 승리 리모컨·보드가 보는 '승리 접수 대기 큐'만 JSON으로 응답
                          {"ok":true,"winq":true,"items":[…],"updatedAt":…}
                          (이 기능 전 코드는 type을 무시하고 전체 현황을 돌려주므로, 보드·리모컨이
                           winq:true 가 없으면 '서버 업데이트 필요'로 조용히 안내합니다)
     · doPost : action 이 없는 기존 본문(v·courts·players 가 있는 전체 현황 JSON)은 그대로 저장
                · action:'winq_add'   — 승리 리모컨이 보낸 승리 접수 1건을 대기 큐에 추가/교체
                · action:'winq_ack'   — 중앙 보드가 확인·반영(또는 반려)한 id들을 대기 큐에서 제거
                · action:'winq_clear' — 대기 큐 비우기 (전체 초기화 때)
   저장소
     · PROP_KEY = 'matching_state_v1'  — 전체 현황(기존 그대로 · 9KB 넘으면 Drive 파일)
     · WINQ_KEY = 'matching_winq_v1'   — 승리 접수 대기 큐(최대 20건 · ScriptProperties만 · Drive 안 씀)
     · 큐를 바꾸는 쓰기는 LockService.getScriptLock() 으로 감싸 왼쪽·오른쪽 리모컨이 동시에 눌러도
       서로 덮어쓰지 않게 했습니다(최대 5초 대기 → finally 에서 해제).
   개인정보: 이름·급수·성별·게임 수만 저장합니다(전화번호·뒤 4자리는 보내지 않음)
   ===================================================================== */

var PROP_KEY = 'matching_state_v1';
var BIG_FILE = 'badminton-matching-state.json';   // 9KB를 넘을 때만 쓰는 Drive 파일

var WINQ_KEY = 'matching_winq_v1';                // v79.21 — 승리 접수 대기 큐(최대 20건)
var WINQ_MAX = 20;

function doGet(e) {
  var cb = (e && e.parameter && e.parameter.callback) || '';
  var wantWinq = !!(e && e.parameter && e.parameter.type === 'winq');
  var raw;
  if (wantWinq) {
    var q = readWinq_();
    raw = JSON.stringify({ ok: true, winq: true, items: q.items, updatedAt: q.t });
  } else {
    raw = readState();
  }
  if (cb && /^[A-Za-z0-9_$.]{1,64}$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + raw + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(raw)
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var body = (e && e.postData && e.postData.contents) || '';
  var data = null;
  try { data = JSON.parse(body); } catch (err) { data = null; }
  if (!data || typeof data !== 'object') {
    return json_('{"ok":false,"error":"bad_body"}');
  }

  /* ===== v79.21 — 승리 리모컨 원격 접수 큐 ===== */
  var action = data.action || '';
  if (action === 'winq_add') return winqAdd_(data.item);
  if (action === 'winq_ack') return winqAck_(data.ids, data.id);
  if (action === 'winq_clear') return winqClear_();

  /* ===== 기존 그대로 — 전체 현황(회원 폰 status.html) 저장 ===== */
  if (!data.v || !data.courts || !data.players) {
    return json_('{"ok":false,"error":"bad_body"}');
  }
  var text = JSON.stringify(data);
  writeState(text);
  return json_('{"ok":true,"bytes":' + text.length + '}');
}

/* ------------------------------ 전체 현황(기존 그대로) ------------------------------ */
function readState() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(PROP_KEY);
  if (raw === BIG_FILE) {
    try {
      var files = DriveApp.getFilesByName(BIG_FILE);
      if (files.hasNext()) return files.next().getBlob().getDataAsString('UTF-8');
    } catch (err) {}
  }
  return raw || '{"v":1,"empty":true}';
}

function writeState(text) {
  var props = PropertiesService.getScriptProperties();
  if (text.length < 8500) {
    props.setProperty(PROP_KEY, text);
    return;
  }
  // 속성 값은 9KB까지 — 넘으면 Drive 파일에 두고 표시만 남긴다
  var files = DriveApp.getFilesByName(BIG_FILE);
  if (files.hasNext()) {
    files.next().setContent(text);
  } else {
    DriveApp.createFile(BIG_FILE, text, MimeType.PLAIN_TEXT);
  }
  props.setProperty(PROP_KEY, BIG_FILE);
}

/* ------------------------------ v79.21 승리 접수 대기 큐 ------------------------------ */
function readWinq_() {
  var raw = PropertiesService.getScriptProperties().getProperty(WINQ_KEY);
  if (!raw) return { t: 0, items: [] };
  try {
    var o = JSON.parse(raw);
    if (o && typeof o === 'object' && o.items && o.items.length !== undefined) {
      return { t: parseInt(o.t, 10) || 0, items: Array.prototype.slice.call(o.items, 0, WINQ_MAX) };
    }
  } catch (err) {}
  return { t: 0, items: [] };
}

function writeWinq_(q) {
  PropertiesService.getScriptProperties().setProperty(WINQ_KEY, JSON.stringify({ t: q.t || 0, items: q.items || [] }));
}

function cleanWinqItem_(it) {
  if (!it || typeof it !== 'object') return null;
  var id = String(it.id == null ? '' : it.id).slice(0, 80);
  var court = parseInt(it.court, 10);
  var startedAt = parseInt(it.startedAt, 10);
  var winner = (it.winner === 'A' || it.winner === 'B') ? it.winner : '';
  if (!id || !(court >= 1 && court <= 12) || !(startedAt > 0) || !winner) return null;
  var out = { id: id, court: court, startedAt: startedAt, winner: winner };
  var ts = parseInt(it.targetScore, 10);
  if (ts === 21 || ts === 25) out.targetScore = ts;
  var ws = parseInt(it.winScore, 10), ls = parseInt(it.loseScore, 10);
  out.scoreProvided = !!it.scoreProvided && isFinite(ws) && isFinite(ls) && ws >= 0 && ls >= 0;
  out.winScore = out.scoreProvided ? ws : null;
  out.loseScore = out.scoreProvided ? ls : null;
  var names = function (a) {
    var o = [];
    if (a && a.length !== undefined) {
      for (var i = 0; i < a.length && o.length < 4; i++) {
        var s = String(a[i] == null ? '' : a[i]).slice(0, 30);
        if (s) o.push(s);
      }
    }
    return o;
  };
  out.winNames = names(it.winNames);
  out.loseNames = names(it.loseNames);
  out.event = String(it.event == null ? '' : it.event).slice(0, 20);
  out.source = String(it.source == null ? '' : it.source).slice(0, 20) || 'remote';
  out.at = parseInt(it.at, 10) || (new Date()).getTime();
  return out;
}

function winqAdd_(item) {
  var it = cleanWinqItem_(item);
  if (!it) return json_('{"ok":false,"error":"bad_item"}');
  var lock = LockService.getScriptLock();
  var got = false;
  try {
    got = lock.tryLock(5000);
    if (!got) return json_('{"ok":false,"error":"busy"}');
    var q = readWinq_();
    var items = q.items.slice();
    var kept = [];
    for (var i = 0; i < items.length; i++) {
      var x = items[i];
      /* 같은 id 이거나 같은 코트·같은 경기(startedAt)면 이전 접수를 새 접수로 교체 */
      if (x && (x.id === it.id || (parseInt(x.court, 10) === it.court && parseInt(x.startedAt, 10) === it.startedAt))) continue;
      kept.push(x);
    }
    kept.push(it);
    if (kept.length > WINQ_MAX) kept = kept.slice(kept.length - WINQ_MAX);
    writeWinq_({ t: (new Date()).getTime(), items: kept });
    return json_('{"ok":true,"winq":true,"count":' + kept.length + ',"id":' + JSON.stringify(String(it.id)) + '}');
  } finally {
    if (got) { try { lock.releaseLock(); } catch (err) {} }
  }
}

function winqAck_(ids, singleId) {
  var list = [];
  if (ids && ids.length !== undefined) list = Array.prototype.slice.call(ids);
  else if (singleId) list = [singleId];
  var drop = {};
  for (var i = 0; i < list.length; i++) drop[String(list[i])] = 1;
  var lock = LockService.getScriptLock();
  var got = false;
  try {
    got = lock.tryLock(5000);
    if (!got) return json_('{"ok":false,"error":"busy"}');
    var q = readWinq_();
    var kept = [], removed = 0;
    for (var j = 0; j < q.items.length; j++) {
      var x = q.items[j];
      if (x && drop[String(x.id)]) { removed++; continue; }
      kept.push(x);
    }
    writeWinq_({ t: (new Date()).getTime(), items: kept });
    return json_('{"ok":true,"removed":' + removed + ',"count":' + kept.length + '}');
  } finally {
    if (got) { try { lock.releaseLock(); } catch (err) {} }
  }
}

function winqClear_() {
  var lock = LockService.getScriptLock();
  var got = false;
  try {
    got = lock.tryLock(5000);
    if (!got) return json_('{"ok":false,"error":"busy"}');
    writeWinq_({ t: (new Date()).getTime(), items: [] });
    return json_('{"ok":true,"count":0}');
  } finally {
    if (got) { try { lock.releaseLock(); } catch (err) {} }
  }
}

function json_(s) {
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}
