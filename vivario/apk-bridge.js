(function () {
  'use strict';
  // Só dentro do app Android: entra com o token do aparelho e, se ele venceu, abre caminho para o app pedir outro.
  var KEY = 'dash.session';
  var REJECTED = 'axie.token.vencido';
  try {
    var app = window.AxieAndroid;
    if (!app || typeof app.getSessionToken !== 'function') return;
    var fromApp = String(app.getSessionToken() || '').trim();
    var current = localStorage.getItem(KEY) || '';
    if (!current && fromApp.length >= 32 && fromApp !== localStorage.getItem(REJECTED)) {
      current = fromApp;
      localStorage.setItem(KEY, current);
    }
    if (!current) return; // sem token na página, o app busca um novo sozinho e recarrega
    // O servidor recusou o token (a página o apagou). Anota qual era e recarrega uma vez, para não reinserir o mesmo.
    var timer = setInterval(function () {
      var now = localStorage.getItem(KEY) || '';
      if (now === current) return;
      clearInterval(timer);
      if (now) return;
      localStorage.setItem(REJECTED, current);
      location.reload();
    }, 700);
  } catch (e) {}
})();
