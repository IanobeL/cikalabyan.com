// Synchronous stage fit: sizes .stage-box and scales #stage before first paint so the
// 540x960 stage never flashes tucked in the bottom-right while modules and JSON boot.
(function () {
  function fitStage() {
    var stage = document.getElementById('stage');
    if (!stage || !stage.parentElement) return;
    var vv = window.visualViewport;
    var vw = vv ? vv.width : window.innerWidth;
    var vh = vv ? vv.height : window.innerHeight;
    if (!vw || !vh) return;
    var k = Math.min(vw / 540, vh / 960);
    var box = stage.parentElement;
    box.style.width = (540 * k) + 'px';
    box.style.height = (960 * k) + 'px';
    stage.style.transform = 'scale(' + k + ')';
    window.__dmStageScale = k;
  }
  window.__dmFitStage = fitStage;
  fitStage();
  window.addEventListener('resize', fitStage);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitStage);
})();
