// Synchronous stage fit & frame-1 loading-card preview: sizes .stage-box and scales #stage
// before first paint, and populates #stage-loader with a random already-loaded card from cache.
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

  function renderLoaderCard() {
    var slot = document.querySelector('#stage-loader .stage-loader-preview');
    if (!slot || slot.dataset.populated) return;
    slot.dataset.populated = '1';
    var card = null;
    try {
      var raw = localStorage.getItem('dm-classic.loaded-cards.v1');
      var list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list) && list.length) {
        var lastId = sessionStorage.getItem('dm-classic.loader-last-card') || '';
        var pool = list.length > 1 && lastId ? list.filter(function (c) { return c && c.id !== lastId; }) : list;
        card = pool[Math.floor(Math.random() * pool.length)] || list[0];
        if (card && card.id) sessionStorage.setItem('dm-classic.loader-last-card', card.id);
      }
    } catch (e) { /* private browsing */ }

    var fallback = '<div class="stage-loader-back"><i><b>DM</b></i></div>';
    if (!card || !card.src) {
      slot.innerHTML = fallback;
      return;
    }
    var frame = document.createElement('div');
    frame.className = 'stage-loader-scan';
    var img = document.createElement('img');
    img.alt = card.name || 'Card';
    img.src = card.src;
    img.onerror = function () { slot.innerHTML = fallback; };
    frame.appendChild(img);
    slot.appendChild(frame);
    if (card.name) {
      var cap = document.createElement('div');
      cap.className = 'stage-loader-caption';
      cap.textContent = card.name;
      slot.appendChild(cap);
    }
  }

  window.__dmFitStage = fitStage;
  window.__dmRenderLoaderCard = renderLoaderCard;
  fitStage();
  renderLoaderCard();
  window.addEventListener('resize', fitStage);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitStage);
})();
