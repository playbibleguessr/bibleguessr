// 两种语言写在同一页里：按玩家在游戏里选的语言（clack-language）只显示一种，顶上两个键可以切换。
(function () {
  var root = document.documentElement;
  var pick = 'en';
  try {
    var l = localStorage.getItem('clack-language');
    if (l === 'zh' || (l !== 'en' && /^(zh|yue|cmn)(?![a-z])/i.test(navigator.language || ''))) pick = 'zh';
  } catch (e) {}
  function show(k) {
    root.setAttribute('data-show', k);
    root.lang = k === 'zh' ? 'zh-Hans' : 'en';
    var keys = document.querySelectorAll('.langs button');
    for (var i = 0; i < keys.length; i++) keys[i].setAttribute('aria-pressed', String(keys[i].getAttribute('data-k') === k));
    var title = document.querySelector('[data-lang="' + k + '"] h1');
    if (title) document.title = title.textContent + ' · BibleGuessr';
  }
  root.classList.add('one');
  show(pick);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.langs button');
    if (!b) return;
    var k = b.getAttribute('data-k');
    try { localStorage.setItem('clack-language', k); } catch (err) {}
    show(k);
  });
})();
