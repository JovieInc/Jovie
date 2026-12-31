(function () {
  var PREFIX = 'jovie:stale-script-reload:';
  var PATTERNS = [
    'loading chunk',
    'failed to load chunk',
    'chunkloaderror',
    'loading css chunk',
    "couldn't find required dependency",
    'failed to fetch dynamically imported module',
    'importing a module script failed',
  ];
  var pending = false;

  function textOf(error) {
    if (!error) return '';
    if (typeof error === 'string') return error;
    return String(error.name || '') + ' ' + String(error.message || '');
  }

  function isStaleScript(error) {
    var text = textOf(error).toLowerCase();
    if (!text) return false;
    for (var i = 0; i < PATTERNS.length; i++) {
      if (text.indexOf(PATTERNS[i]) !== -1) return true;
    }
    return false;
  }

  function hasUnsavedInput() {
    if (document.querySelector('[data-unsaved="true"]')) return true;
    var fields = document.querySelectorAll('input, textarea, select');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var tag = field.tagName;
      if (tag === 'INPUT') {
        var type = field.type;
        if (type === 'checkbox' || type === 'radio') {
          if (field.checked !== field.defaultChecked) return true;
          continue;
        }
        if (
          type === 'hidden' ||
          type === 'button' ||
          type === 'submit' ||
          type === 'reset'
        ) {
          continue;
        }
        if (field.value !== field.defaultValue) return true;
        continue;
      }
      if (tag === 'TEXTAREA' && field.value !== field.defaultValue) return true;
      if (tag === 'SELECT') {
        for (var j = 0; j < field.options.length; j++) {
          var option = field.options[j];
          if (option.selected !== option.defaultSelected) return true;
        }
      }
    }
    var editables = document.querySelectorAll('[contenteditable="true"]');
    for (var k = 0; k < editables.length; k++) {
      var node = editables[k];
      var text = (node.textContent || '').trim();
      var initial = (node.getAttribute('data-initial') || '').trim();
      if (text !== '' && text !== initial) return true;
    }
    return false;
  }

  function claim(buildId) {
    if (!buildId || buildId === 'unknown') return false;
    var key = PREFIX + buildId;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, '1');
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }

  function reloadOnce(error) {
    if (pending || !isStaleScript(error) || hasUnsavedInput()) return;
    pending = true;
    fetch('/api/health/build-info', { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) return null;
        return response.json();
      })
      .then(function (info) {
        pending = false;
        var buildId = info && info.buildId;
        if (!claim(buildId)) return;
        globalThis.location.reload();
      })
      .catch(function () {
        pending = false;
      });
  }

  globalThis.addEventListener(
    'error',
    function (event) {
      var target = event.target;
      if (target && target.tagName === 'SCRIPT') {
        reloadOnce(
          new Error('Failed to load chunk ' + (target.src || 'script'))
        );
        return;
      }
      if (event.error) reloadOnce(event.error);
      else if (event.message) reloadOnce(event.message);
    },
    true
  );

  globalThis.addEventListener('unhandledrejection', function (event) {
    reloadOnce(event.reason);
  });
})();
