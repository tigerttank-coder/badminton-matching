/* =====================================================================
   v79.23 — 승리 점수 선택기(드럼롤) — 메인 보드 승리 확인 창(index.html)과
   승리 리모컨(remote.html)이 함께 쓰는 공용 스크립트.

   쓰는 법:
     var picker = WinScorePicker.mount(rootEl, {
       target: 25,              // 메인 보드의 한게임점수(25·21) — 열리면 target : target 으로 시작
       winSide: 'A',            // 'A' = 1팀(파랑) · 'B' = 2팀(초록)
       winNames: ['임성기','김학영'],
       loseNames: ['임남도','홍성대']
     });
     picker.getLoser();           // 지금 진 팀 점수 (0 ~ target)
     picker.setLoser(19);         // 값 지정(드럼도 따라 움직임)
     picker.onChange(function(loser, equal){ ... });   // equal === (loser >= target) → 확인 비활성
     picker.destroy();
   ===================================================================== */
(function(){
  'use strict';
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); }
  function clampInt(v, a, b){ v = parseInt(v, 10); if (isNaN(v)) v = a; return Math.max(a, Math.min(b, v)); }

  function mount(root, opt){
    if (!root) return null;
    opt = opt || {};
    var target = (parseInt(opt.target, 10) === 21) ? 21 : 25;
    var side = opt.winSide === 'B' ? 'B' : 'A';
    var cls = side === 'A' ? 'wa' : 'wb';
    var winTag = side === 'A' ? '1팀' : '2팀';
    var loseTag = side === 'A' ? '2팀' : '1팀';
    var winNames = (opt.winNames || []).join(' · ');
    var itemsHtml = '';
    for (var v = target; v >= 0; v--){
      var d = v === target ? 'cur' : (v === target - 1 ? 'mid' : 'dim');
      itemsHtml += '<div class="wsp-item ' + d + '" data-v="' + v + '">' + v + '</div>';
    }
    root.innerHTML =
      '<div class="wsp ' + cls + '" data-wsp>' +
        '<div class="wsp-hint">처음엔 <b>' + target + ' : ' + target + '</b>로 열려요 → 진 팀 점수를 <b>▼ ▲</b>로 내리거나 <b>드럼을 굴려서</b> 반영!</div>' +
        '<div class="wsp-grid">' +
          '<div class="wsp-col win">' +
            '<span class="wsp-badge win">' + winTag + ' · 🏆 승리</span>' +
            '<div class="wsp-names">' + esc(winNames) + '</div>' +
            '<div class="wsp-drum locked" aria-label="이긴 팀 점수 ' + target + '점 고정">' +
              '<span class="wsp-band"></span>' +
              '<span class="wsp-locknum">' + target + '</span>' +
            '</div>' +
            '<div class="wsp-lock">🔒 기준 점수 고정 (' + target + '점)</div>' +
          '</div>' +
          '<div class="wsp-colon" aria-hidden="true">:</div>' +
          '<div class="wsp-col lose">' +
            '<span class="wsp-badge lose">' + loseTag + ' · 패배</span>' +
            '<div class="wsp-names wsp-opp">상대팀</div>' +   /* v79.21 — 패배자 이름은 다시 보여 주지 않음(승리자 이름만) */
            '<div class="wsp-drum" data-wsp-drum tabindex="0" role="listbox" aria-label="진 팀 점수 — 위아래로 굴려서 선택">' +
              '<span class="wsp-band"></span>' + itemsHtml +
            '</div>' +
            '<div class="wsp-qbtns">' +
              /* v79.22 — −5 / −1 / +1 글자 버튼 대신 ▼ ▲ 화살표로 한 점씩(꾹 누르면 연속) */
              '<button type="button" class="wsp-qb" data-q="-1" aria-label="진 팀 점수 1점 내리기">▼</button>' +
              '<button type="button" class="wsp-qb" data-q="1" aria-label="진 팀 점수 1점 올리기">▲</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="wsp-err" data-wsp-err hidden>진 팀 점수를 내려 주세요</div>' +
      '</div>';

    var wrap = root.querySelector('[data-wsp]');
    var drum = root.querySelector('[data-wsp-drum]');
    var err = root.querySelector('[data-wsp-err]');
    var itemEls = Array.prototype.slice.call(drum.querySelectorAll('.wsp-item'));
    var loser = target;
    var listeners = [];
    var scrollTimer = null;

    function itemH(){
      var h = itemEls.length ? itemEls[0].getBoundingClientRect().height : 0;
      return h || 56;
    }
    function paintClasses(){
      var idx = target - loser;
      for (var i = 0; i < itemEls.length; i++){
        var d = Math.abs(i - idx);
        itemEls[i].className = 'wsp-item ' + (d === 0 ? 'cur' : (d === 1 ? 'mid' : 'dim'));
      }
    }
    function emit(){
      var equal = loser >= target;
      if (err) err.hidden = !equal;   /* v79.23 — hidden 이어도 자리는 차지(창 높이 고정) */
      for (var i = 0; i < listeners.length; i++){ try { listeners[i](loser, equal); } catch(e){} }
    }
    function syncScroll(){
      var top = (target - loser) * itemH();
      if (Math.abs(drum.scrollTop - top) > 1) drum.scrollTop = top;
    }
    function setLoser(v, o){
      o = o || {};
      v = clampInt(v, 0, target);
      var changed = (v !== loser);
      loser = v;
      paintClasses();
      if (o.scroll !== false) syncScroll();
      if (changed || o.force) emit();
    }

    /* 스크롤(드럼롤) — 가운데에 멈춘 숫자를 고릅니다 */
    drum.addEventListener('scroll', function(){
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function(){
        var ih = itemH();
        var idx = clampInt(Math.round(drum.scrollTop / ih), 0, target);
        var v = target - idx;
        if (v !== loser){
          loser = v;
          paintClasses();
          emit();
        }
      }, 70);
    }, { passive: true });

    /* 숫자를 직접 누르면 그 값으로 */
    itemEls.forEach(function(el){
      el.addEventListener('click', function(){
        setLoser(parseInt(el.getAttribute('data-v'), 10));
      });
    });

    /* v79.22 — ▼ / ▲ 화살표로 한 점씩 · 꾹 누르면(0.42초 뒤) 연속으로 */
    var stopHolds = [];
    Array.prototype.slice.call(wrap.querySelectorAll('.wsp-qb')).forEach(function(b){
      var q = parseInt(b.getAttribute('data-q'), 10);
      if (isNaN(q)) return;
      var holdT = null, repT = null, didRepeat = false;
      function stopHold(){
        if (holdT){ clearTimeout(holdT); holdT = null; }
        if (repT){ clearInterval(repT); repT = null; }
      }
      function step(){ setLoser(loser + q); }
      b.addEventListener('pointerdown', function(e){
        if (e.button != null && e.button !== 0) return;
        stopHold(); didRepeat = false;
        holdT = setTimeout(function(){
          holdT = null; didRepeat = true;
          repT = setInterval(step, 110);
        }, 420);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(ev){ b.addEventListener(ev, stopHold); });
      b.addEventListener('click', function(){
        stopHold();
        if (didRepeat){ didRepeat = false; return; }   /* 꾹 눌렀으면 손 뗄 때 한 번 더 더하지 않음 */
        step();
      });
      stopHolds.push(stopHold);
    });

    /* 키보드 ↑ ↓ */
    drum.addEventListener('keydown', function(e){
      if (e.key === 'ArrowDown'){ e.preventDefault(); setLoser(loser - 1); }
      else if (e.key === 'ArrowUp'){ e.preventDefault(); setLoser(loser + 1); }
    });

    var onResize = function(){ syncScroll(); paintClasses(); };
    window.addEventListener('resize', onResize);

    /* 처음엔 target : target — 화면에 붙은 뒤 한 번 더 자리를 맞춥니다 */
    paintClasses();
    syncScroll();
    emit();
    setTimeout(function(){ try { syncScroll(); } catch(e){} }, 40);

    return {
      target: target,
      getLoser: function(){ return loser; },
      setLoser: function(v){ setLoser(v, { force: true }); },
      isEqual: function(){ return loser >= target; },
      onChange: function(fn){ if (typeof fn === 'function'){ listeners.push(fn); fn(loser, loser >= target); } },
      destroy: function(){ window.removeEventListener('resize', onResize); clearTimeout(scrollTimer); try { stopHolds.forEach(function(f){ f(); }); } catch(e){} try { root.innerHTML = ''; } catch(e){} }
    };
  }

  window.WinScorePicker = { mount: mount };
})();
