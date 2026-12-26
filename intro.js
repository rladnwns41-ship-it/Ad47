// 인트로 로고 안전장치: 애니메이션이 어떤 이유로든 안 돌거나 멈춰도 3.4초 뒤엔 반드시 치움
(function () {
  var el = document.getElementById('intro-logo');
  if (!el) return;
  var done = false;
  function gone() { if (done) return; done = true; if (el.parentNode) el.parentNode.removeChild(el); }
  el.addEventListener('animationend', function (e) { if (e.target === el) gone(); });
  setTimeout(gone, 3400);
})();
