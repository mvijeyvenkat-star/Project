/**
 * Sortiify White & Lavender Cat Guide Assistant (Isolated, No AI / No Chatbot)
 * Explains Sortiify features via short predefined speech bubbles.
 * Zero external API calls, zero chat input, zero voice/microphone logic.
 */
(function () {
  'use strict';

  if (window.__sortiifyCatGuideMounted) return;
  window.__sortiifyCatGuideMounted = true;

  var WELCOME_MESSAGE =
    "Meow! Welcome to Sortiify. Click any feature and I'll guide you through it!";

  // Predefined feature explanations matched by visible navigation/breadcrumb labels
  var FEATURE_MESSAGES = {
    overview:
      'Welcome to your Overview! Here you can see your scanned files, duplicates, and storage summary.',
    'smart organizer':
      'Meow! This feature helps you automatically organize your files into suitable folders.',
    'duplicate finder':
      'Here you can identify duplicate files and review them before deleting.',
    'smart classification':
      'Sortiify classifies files automatically using local rules for extensions, names, metadata, and content.',
    'smart cleanup':
      'Here you can identify unnecessary files and free up storage space.',
    'bulk renamer':
      'Use this feature to rename multiple files quickly with custom naming patterns.',
    'file explorer':
      'Browse folders, open real files, and filter or sort by name, type, size, or date.',
    'semantic bookmarks':
      'Save important files and folders with tags, descriptions, and categories, then search them locally.',
    'storage analytics':
      'Here you can view your storage usage, duplicate space, and file statistics.',
    'activity history':
      'Smart Recovery helps you restore files that were previously moved or deleted through Sortiify.',
    'smart recovery':
      'Smart Recovery helps you restore files that were previously moved or deleted through Sortiify.',
  };

  var AUTO_HIDE_MS = 7200;

  var currentFeatureKey = null;
  var currentMessage = WELCOME_MESSAGE;
  var hideTimer = null;
  var lastAnnouncedKey = null;

  function buildCatSvgMarkup() {
    return (
      '<svg id="sortiify-cat-svg" class="scg-idle" viewBox="0 0 140 140" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<defs>' +
      '  <linearGradient id="gwLavBody" x1="36" y1="54" x2="100" y2="128" gradientUnits="userSpaceOnUse">' +
      '    <stop offset="0%" stop-color="#C8BCE4" />' +
      '    <stop offset="50%" stop-color="#A896D1" />' +
      '    <stop offset="100%" stop-color="#806CB4" />' +
      '  </linearGradient>' +
      '  <linearGradient id="gwLavHead" x1="40" y1="22" x2="96" y2="74" gradientUnits="userSpaceOnUse">' +
      '    <stop offset="0%" stop-color="#D2C7EA" />' +
      '    <stop offset="52%" stop-color="#AE9CD6" />' +
      '    <stop offset="100%" stop-color="#8470B8" />' +
      '  </linearGradient>' +
      '  <linearGradient id="gwLavHaunch" x1="68" y1="74" x2="105" y2="126" gradientUnits="userSpaceOnUse">' +
      '    <stop offset="0%" stop-color="#AE9CD6" />' +
      '    <stop offset="65%" stop-color="#8A76BD" />' +
      '    <stop offset="100%" stop-color="#6B579D" />' +
      '  </linearGradient>' +
      '  <linearGradient id="gwWhiteFur" x1="56" y1="56" x2="70" y2="126" gradientUnits="userSpaceOnUse">' +
      '    <stop offset="0%" stop-color="#FFFFFF" />' +
      '    <stop offset="58%" stop-color="#F6F4FB" />' +
      '    <stop offset="100%" stop-color="#E4DFF2" />' +
      '  </linearGradient>' +
      '  <linearGradient id="gwEarInner" x1="0" y1="0" x2="0" y2="1">' +
      '    <stop offset="0%" stop-color="#DFC0D2" />' +
      '    <stop offset="100%" stop-color="#AC8AA2" />' +
      '  </linearGradient>' +
      '  <linearGradient id="gwTailGrad" x1="94" y1="120" x2="128" y2="66" gradientUnits="userSpaceOnUse">' +
      '    <stop offset="0%" stop-color="#7F6AB3" />' +
      '    <stop offset="48%" stop-color="#AB99D4" />' +
      '    <stop offset="100%" stop-color="#7661AA" />' +
      '  </linearGradient>' +
      '  <radialGradient id="gwIrisGrad" cx="45%" cy="40%" r="58%">' +
      '    <stop offset="0%" stop-color="#D6E096" />' +
      '    <stop offset="48%" stop-color="#89AD76" />' +
      '    <stop offset="85%" stop-color="#4C6F51" />' +
      '    <stop offset="100%" stop-color="#2A3E2E" />' +
      '  </radialGradient>' +
      '  <radialGradient id="gwNoseGrad" cx="45%" cy="35%" r="60%">' +
      '    <stop offset="0%" stop-color="#E3B6C8" />' +
      '    <stop offset="68%" stop-color="#C08AA2" />' +
      '    <stop offset="100%" stop-color="#8F5F76" />' +
      '  </radialGradient>' +
      '</defs>' +

      // Ground contact shadow
      '<ellipse cx="68" cy="129" rx="34" ry="5" fill="#251C3D" fill-opacity="0.2" />' +

      // Graceful white & lavender tail
      '<g class="scg-tail">' +
      '  <path d="M90 116 C108 118, 126 108, 126 90 C126 78, 118 70, 111 72 C106 73.5, 107 80, 112 83 C117 86, 117 97, 108 104 C101 109, 93 108, 88 107 Z" fill="url(#gwTailGrad)" />' +
      '  <path d="M101 109.5 Q102 114.5 100.5 117.5" stroke="#5F4C8E" stroke-width="2.6" stroke-linecap="round" opacity="0.58" />' +
      '  <path d="M111.5 103 Q115.5 108 116.5 112" stroke="#5F4C8E" stroke-width="2.6" stroke-linecap="round" opacity="0.6" />' +
      '  <path d="M117 92 Q123 93 125.5 95" stroke="#5F4C8E" stroke-width="2.6" stroke-linecap="round" opacity="0.58" />' +
      '  <ellipse cx="111.5" cy="74.5" rx="4.5" ry="3.3" transform="rotate(-18 111.5 74.5)" fill="#F9F8FC" opacity="0.96" />' +
      '</g>' +

      // Sitting breathing body
      '<g class="scg-breathe">' +
      // Hind haunch
      '  <path d="M68 78 C86 78, 98 92, 98 112 C98 122, 91 126, 78 126 L62 126 Z" fill="url(#gwLavHaunch)" />' +
      '  <path d="M84 89 Q92 92 95 97" stroke="#5D4A8B" stroke-width="2.2" stroke-linecap="round" opacity="0.42" />' +
      '  <path d="M82 99 Q91 101 96 107" stroke="#5D4A8B" stroke-width="2.4" stroke-linecap="round" opacity="0.42" />' +
      // Main torso (soft lavender coat)
      '  <path d="M44 106 C42 84, 48 64, 65 60 C82 64, 88 84, 85 112 C84 123, 76 127, 63 127 C50 127, 45 120, 44 106 Z" fill="url(#gwLavBody)" />' +
      // Subtle lavender fur markings on shoulders
      '  <path d="M46 79 Q52 82 55 86" stroke="#624E91" stroke-width="2" stroke-linecap="round" opacity="0.38" />' +
      '  <path d="M80 79 Q75 82 72 86" stroke="#624E91" stroke-width="2" stroke-linecap="round" opacity="0.38" />' +
      // Crisp white chest bib
      '  <path d="M51 66 C48 78, 52 100, 63 108 C74 100, 78 78, 75 66 C69 63, 57 63, 51 66 Z" fill="url(#gwWhiteFur)" />' +
      // Soft directional fur texture strokes on chest
      '  <path d="M58 76 L59.5 85 M63 77 L63 87 M68 76 L66.5 85 M56 89 L59 96 M70 89 L67 96" stroke="#D8D1E8" stroke-width="1.2" stroke-linecap="round" opacity="0.85" />' +
      // Planted right front leg (lavender upper, white sock/paw)
      '  <path d="M66 92 C66 102, 68 113, 68 122 L78 122 C79 112, 78 100, 76 90 Z" fill="url(#gwLavBody)" />' +
      '  <path d="M67.5 111 C71 112.5, 74.5 112.5, 78 111 L78 122 L68 122 Z" fill="url(#gwWhiteFur)" />' +
      '  <ellipse cx="73" cy="124.5" rx="7.2" ry="4.2" fill="#F9F8FC" />' +
      '  <path d="M69.5 123.5 V127 M73 123.5 V127.5 M76.5 123.5 V127" stroke="#C1B7D8" stroke-width="1" stroke-linecap="round" />' +
      // Left front leg with small paw movement on cursor proximity
      '  <g class="scg-paw">' +
      '    <path d="M50 92 C49 102, 49 113, 49 122 L59 122 C60 112, 61 100, 60 90 Z" fill="url(#gwLavBody)" />' +
      '    <path d="M49 111 C52.5 112.5, 56 112.5, 59.5 111 L59 122 L49 122 Z" fill="url(#gwWhiteFur)" />' +
      '    <ellipse cx="53.5" cy="124.5" rx="7.2" ry="4.2" fill="#F9F8FC" />' +
      '    <path d="M50 123.5 V127 M53.5 123.5 V127.5 M57 123.5 V127" stroke="#C1B7D8" stroke-width="1" stroke-linecap="round" />' +
      '  </g>' +
      // Tucked white hind paw peek
      '  <ellipse cx="87.5" cy="125" rx="6.2" ry="3.4" fill="#F3F0FA" />' +
      '</g>' +

      // Head group (tracks cursor smoothly)
      '<g id="sortiify-cat-head" class="scg-head">' +
      // Left ear
      '  <g class="scg-ear-left">' +
      '    <path d="M42 40 L37 16.5 Q37.5 12.5 41.5 14.5 L55.5 27.5 Z" fill="#A592CF" />' +
      '    <path d="M43.5 36.5 L40.2 19.5 L52 29.2 Z" fill="url(#gwEarInner)" />' +
      '    <path d="M42 32 L46 30 M41 28 L45 27.5 M42.5 35.5 L48 33" stroke="#FAF8FD" stroke-width="1.3" stroke-linecap="round" opacity="0.94" />' +
      '  </g>' +
      // Right ear
      '  <g class="scg-ear-right">' +
      '    <path d="M84 40 L89 16.5 Q88.5 12.5 84.5 14.5 L70.5 27.5 Z" fill="#9784C4" />' +
      '    <path d="M82.5 36.5 L85.8 19.5 L74 29.2 Z" fill="url(#gwEarInner)" />' +
      '    <path d="M84 32 L80 30 M85 28 L81 27.5 M83.5 35.5 L78 33" stroke="#FAF8FD" stroke-width="1.3" stroke-linecap="round" opacity="0.94" />' +
      '  </g>' +
      // Sculpted realistic feline head (lavender coat)
      '  <path d="M36 47 C36 33, 47 25, 63 25 C79 25, 90 33, 90 47 C90 54, 87 60, 82 64 C77 68, 70 70, 63 70 C56 70, 49 68, 44 64 C39 60, 36 54, 36 47 Z" fill="url(#gwLavHead)" />' +
      // Soft cheek fur silhouette
      '  <path d="M36.5 49 L33.5 52.5 L38 54.5 L36.5 57.5 L42 60" fill="#BFB2DF" opacity="0.9" />' +
      '  <path d="M89.5 49 L92.5 52.5 L88 54.5 L89.5 57.5 L84 60" fill="#9C8AC9" opacity="0.9" />' +
      // Subtle deeper-lavender forehead markings
      '  <path d="M55 29.5 L57.5 36.2 L60.5 30 L63 35.2 L65.5 30 L68.5 36.2 L71 29.5" stroke="#645094" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" opacity="0.52" />' +
      // Natural white bi-color facial blaze + muzzle + chin
      '  <path d="M63 38 C60 44, 54 48, 49.5 54.5 C46 59.5, 51 67.5, 63 67.5 C75 67.5, 80 59.5, 76.5 54.5 C72 48, 66 44, 63 38 Z" fill="url(#gwWhiteFur)" />' +
      // Subtle cheek markings
      '  <path d="M40 42 Q44 43 47 45" stroke="#624F91" stroke-width="1.6" stroke-linecap="round" opacity="0.42" />' +
      '  <path d="M86 42 Q82 43 79 45" stroke="#624F91" stroke-width="1.6" stroke-linecap="round" opacity="0.42" />' +
      // Soft whisker pad contour
      '  <ellipse cx="57.5" cy="58.6" rx="5.2" ry="4" fill="#ECE7F6" opacity="0.7" />' +
      '  <ellipse cx="68.5" cy="58.6" rx="5.2" ry="4" fill="#ECE7F6" opacity="0.7" />' +
      // Expressive almond eyes with cursor-tracking vertical slit pupils
      '  <g class="scg-blink">' +
      '    <path d="M44.5 46.5 Q51 40.5 57.5 46.8 Q51 52.8 44.5 46.5 Z" fill="url(#gwIrisGrad)" stroke="#241D35" stroke-width="1.25" />' +
      '    <ellipse id="sortiify-pupil-l" cx="51" cy="46.6" rx="1.5" ry="3.9" fill="#120E1A" />' +
      '    <circle id="sortiify-glint-l" cx="49.3" cy="44.6" r="1.3" fill="#FFFFFF" opacity="0.95" />' +
      '    <circle cx="52.6" cy="48.6" r="0.6" fill="#FFFFFF" opacity="0.65" />' +
      '    <path d="M68.5 46.8 Q75 40.5 81.5 46.5 Q75 52.8 68.5 46.8 Z" fill="url(#gwIrisGrad)" stroke="#241D35" stroke-width="1.25" />' +
      '    <ellipse id="sortiify-pupil-r" cx="75" cy="46.6" rx="1.5" ry="3.9" fill="#120E1A" />' +
      '    <circle id="sortiify-glint-r" cx="73.3" cy="44.6" r="1.3" fill="#FFFFFF" opacity="0.95" />' +
      '    <circle cx="76.6" cy="48.6" r="0.6" fill="#FFFFFF" opacity="0.65" />' +
      '  </g>' +
      // Soft rose-pink realistic cat nose
      '  <path d="M59.5 54 Q63 53.3 66.5 54 Q65.2 57.6 63 58.3 Q60.8 57.6 59.5 54 Z" fill="url(#gwNoseGrad)" />' +
      '  <ellipse cx="62.2" cy="54.8" rx="1.2" ry="0.6" fill="#FAF0F5" opacity="0.78" />' +
      // Gentle mouth & philtrum
      '  <path d="M63 58.2 V60.6" stroke="#63516B" stroke-width="1.1" stroke-linecap="round" />' +
      '  <path d="M58 60.4 Q60.6 63 63 60.6 Q65.4 63 68 60.4" stroke="#4D3E59" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />' +
      // Whisker dots
      '  <g fill="#B3A7CD" opacity="0.78">' +
      '    <circle cx="55.5" cy="57.2" r="0.65" />' +
      '    <circle cx="54" cy="59" r="0.65" />' +
      '    <circle cx="56" cy="60.4" r="0.65" />' +
      '    <circle cx="70.5" cy="57.2" r="0.65" />' +
      '    <circle cx="72" cy="59" r="0.65" />' +
      '    <circle cx="70" cy="60.4" r="0.65" />' +
      '  </g>' +
      // Fine natural white whiskers
      '  <g stroke="#FAF9FC" stroke-width="0.95" stroke-linecap="round" opacity="0.94">' +
      '    <path d="M54 57.2 Q38 54.5 23 55" />' +
      '    <path d="M53.5 59.2 Q38 58.5 21 60.8" />' +
      '    <path d="M55 61 Q40 62.5 25 66" />' +
      '    <path d="M72 57.2 Q88 54.5 103 55" />' +
      '    <path d="M72.5 59.2 Q88 58.5 105 60.8" />' +
      '    <path d="M71 61 Q86 62.5 101 66" />' +
      '  </g>' +
      '</g>' +
      '</svg>'
    );
  }

  function mount() {
    if (document.getElementById('sortiify-cat-guide')) return;

    var root = document.createElement('div');
    root.id = 'sortiify-cat-guide';
    root.setAttribute('aria-live', 'polite');

    var bubble = document.createElement('div');
    bubble.id = 'sortiify-cat-bubble';
    bubble.setAttribute('role', 'status');

    var msgEl = document.createElement('p');
    msgEl.id = 'sortiify-cat-message';

    var closeBtn = document.createElement('button');
    closeBtn.id = 'sortiify-cat-close';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close guide message');
    closeBtn.textContent = '×';

    bubble.appendChild(msgEl);
    bubble.appendChild(closeBtn);

    var catBtn = document.createElement('button');
    catBtn.id = 'sortiify-cat-button';
    catBtn.type = 'button';
    catBtn.setAttribute('aria-label', 'Drag to move cat or click for a Sortiify feature tip');
    catBtn.title = 'Drag to move me anywhere • Click for a tip';
    catBtn.innerHTML = buildCatSvgMarkup();

    root.appendChild(bubble);
    root.appendChild(catBtn);
    document.body.appendChild(root);

    var headEl = document.getElementById('sortiify-cat-head');
    var pupilL = document.getElementById('sortiify-pupil-l');
    var pupilR = document.getElementById('sortiify-pupil-r');
    var glintL = document.getElementById('sortiify-glint-l');
    var glintR = document.getElementById('sortiify-glint-r');

    function hideBubble() {
      if (hideTimer) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      bubble.classList.remove('is-visible');
    }

    function showBubble(text) {
      if (!text) return;
      currentMessage = text;
      msgEl.textContent = text;
      bubble.classList.add('is-visible');

      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(hideBubble, AUTO_HIDE_MS);
    }

    function announceFeature(rawLabel) {
      var key = String(rawLabel || '')
        .trim()
        .toLowerCase();
      if (!key || !FEATURE_MESSAGES[key]) return;
      if (lastAnnouncedKey === key) return;
      lastAnnouncedKey = key;
      currentFeatureKey = key;
      showBubble(FEATURE_MESSAGES[key]);
    }

    var POS_STORAGE_KEY = 'sortiify-cat-pos';
    var EDGE_MARGIN = 8;
    var DRAG_THRESHOLD = 5;

    function updateBubbleOrientation() {
      var rect = root.getBoundingClientRect();
      root.classList.toggle('align-left', rect.left < 220);
      root.classList.toggle('bubble-below', rect.top < 120);
    }

    function applyPosition(left, top, persist) {
      var w = root.offsetWidth || 100;
      var h = root.offsetHeight || 100;
      var maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - w - EDGE_MARGIN);
      var maxTop = Math.max(EDGE_MARGIN, window.innerHeight - h - EDGE_MARGIN);
      var clampedLeft = Math.max(EDGE_MARGIN, Math.min(maxLeft, left));
      var clampedTop = Math.max(EDGE_MARGIN, Math.min(maxTop, top));

      root.style.left = clampedLeft + 'px';
      root.style.top = clampedTop + 'px';
      root.style.right = 'auto';
      root.style.bottom = 'auto';
      updateBubbleOrientation();

      if (persist) {
        try {
          window.localStorage.setItem(
            POS_STORAGE_KEY,
            JSON.stringify({ left: Math.round(clampedLeft), top: Math.round(clampedTop) })
          );
        } catch (_err) {
          // Ignore storage errors in restricted browsing modes
        }
      }
    }

    function restoreSavedPosition() {
      try {
        var raw = window.localStorage.getItem(POS_STORAGE_KEY);
        if (!raw) {
          updateBubbleOrientation();
          return;
        }
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.left === 'number' && typeof parsed.top === 'number') {
          applyPosition(parsed.left, parsed.top, false);
        }
      } catch (_err) {
        updateBubbleOrientation();
      }
    }

    restoreSavedPosition();

    // Pointer-based drag-and-drop (mouse, trackpad & touch)
    var pointerActive = false;
    var didDrag = false;
    var activePointerId = null;
    var startPointerX = 0;
    var startPointerY = 0;
    var startRootLeft = 0;
    var startRootTop = 0;

    catBtn.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      var rect = root.getBoundingClientRect();
      pointerActive = true;
      didDrag = false;
      activePointerId = ev.pointerId;
      startPointerX = ev.clientX;
      startPointerY = ev.clientY;
      startRootLeft = rect.left;
      startRootTop = rect.top;
      if (typeof catBtn.setPointerCapture === 'function') {
        try {
          catBtn.setPointerCapture(ev.pointerId);
        } catch (_err) {}
      }
    });

    catBtn.addEventListener('pointermove', function (ev) {
      if (!pointerActive || ev.pointerId !== activePointerId) return;
      var dx = ev.clientX - startPointerX;
      var dy = ev.clientY - startPointerY;
      if (!didDrag && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        didDrag = true;
        root.classList.add('is-dragging');
      }
      if (didDrag) {
        ev.preventDefault();
        applyPosition(startRootLeft + dx, startRootTop + dy, false);
      }
    });

    function endDrag(ev) {
      if (!pointerActive || (activePointerId !== null && ev.pointerId !== activePointerId)) return;
      pointerActive = false;
      activePointerId = null;
      if (didDrag) {
        root.classList.remove('is-dragging');
        var rect = root.getBoundingClientRect();
        applyPosition(rect.left, rect.top, true);
      }
    }

    catBtn.addEventListener('pointerup', endDrag);
    catBtn.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', function () {
      if (root.style.left && root.style.top) {
        applyPosition(parseFloat(root.style.left), parseFloat(root.style.top), false);
      } else {
        updateBubbleOrientation();
      }
    });

    closeBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      hideBubble();
    });

    catBtn.addEventListener('click', function () {
      if (didDrag) {
        didDrag = false;
        return;
      }
      var msg =
        (currentFeatureKey && FEATURE_MESSAGES[currentFeatureKey]) ||
        currentMessage ||
        WELCOME_MESSAGE;
      showBubble(msg);
    });

    // Cursor tracking + gentle proximity reaction
    window.addEventListener(
      'mousemove',
      function (ev) {
        var rect = catBtn.getBoundingClientRect();
        var cx = rect.left + rect.width / 2;
        var cy = rect.top + rect.height / 2;
        var dx = ev.clientX - cx;
        var dy = ev.clientY - cy;
        var dist = Math.hypot(dx, dy);

        var near = dist < 170;
        root.classList.toggle('is-near', near);

        var ox = Math.max(-2.1, Math.min(2.1, (dx / 260) * 2.1));
        var oy = Math.max(-1.2, Math.min(1.2, (dy / 260) * 1.2));

        if (pupilL && pupilR) {
          pupilL.setAttribute('cx', (51 + ox).toFixed(2));
          pupilL.setAttribute('cy', (46.6 + oy * 0.5).toFixed(2));
          pupilL.setAttribute('rx', near ? '2.05' : '1.45');
          pupilR.setAttribute('cx', (75 + ox).toFixed(2));
          pupilR.setAttribute('cy', (46.6 + oy * 0.5).toFixed(2));
          pupilR.setAttribute('rx', near ? '2.05' : '1.45');
        }
        if (glintL && glintR) {
          glintL.setAttribute('cx', (49.3 + ox * 0.55).toFixed(2));
          glintL.setAttribute('cy', (44.6 + oy * 0.35).toFixed(2));
          glintR.setAttribute('cx', (73.3 + ox * 0.55).toFixed(2));
          glintR.setAttribute('cy', (44.6 + oy * 0.35).toFixed(2));
        }

        if (headEl) {
          var tilt = Math.max(-4.5, Math.min(4.5, (dx / 380) * 4.5));
          var lift = near ? -1.4 : 0;
          headEl.style.transform =
            'rotate(' + tilt.toFixed(2) + 'deg) translateY(' + lift + 'px)';
        }
      },
      { passive: true }
    );

    // Detect feature changes from existing navigation buttons cleanly without touching app code
    document.addEventListener(
      'click',
      function (ev) {
        var target = ev.target;
        if (!target || typeof target.closest !== 'function') return;
        var btn = target.closest('button, a');
        if (!btn || btn.closest('#sortiify-cat-guide')) return;

        var label = (btn.textContent || '').trim().toLowerCase();
        if (FEATURE_MESSAGES[label]) {
          // Force showing the tip whenever the user actively clicks a feature nav button
          lastAnnouncedKey = null;
          window.setTimeout(function () {
            announceFeature(label);
          }, 90);
        } else if (label === 'get started' || label === 'open dashboard') {
          lastAnnouncedKey = null;
          window.setTimeout(function () {
            announceFeature('overview');
          }, 220);
        }
      },
      true
    );

    // Also observe the active workspace breadcrumb label in case navigation happens programmatically
    var observer = new MutationObserver(function () {
      var headerSpan = document.querySelector('header span.font-semibold');
      if (!headerSpan) return;
      var text = (headerSpan.textContent || '').trim().toLowerCase();
      if (text && FEATURE_MESSAGES[text] && text !== lastAnnouncedKey) {
        announceFeature(text);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Show welcome message once when the application first opens
    window.setTimeout(function () {
      showBubble(WELCOME_MESSAGE);
    }, 650);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
