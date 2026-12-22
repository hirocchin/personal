(function () {
  'use strict';
  try {
    if (window.AxieAndroid && typeof window.AxieAndroid.getSessionToken === 'function') {
      var tok = String(window.AxieAndroid.getSessionToken() || '').trim();
      if (tok && tok.length >= 32 && !localStorage.getItem('dash.session')) {
        localStorage.setItem('dash.session', tok);
      }
    }
  } catch (e) {}
})();
