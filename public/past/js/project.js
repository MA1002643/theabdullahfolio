/* The archive's project pages (issue #224): the old Project.js scroll
   behaviour, rebuilt dependency-free. Two jobs only — fade the articles
   in as they enter the viewport (the old .animation/.active pattern,
   now one IntersectionObserver instead of five scroll listeners), and
   drive the gradient #progressBar that stands in for the hidden native
   scrollbar. Same promises as past.js: the js class gates every hidden
   initial state, reduced motion is honoured live, and nothing leaves
   this origin. */
(function () {
  'use strict';

  document.documentElement.classList.add('js');

  // Framed preview mode — same contract as past.js: inside /my-past's
  // tabindex="-1" laptop iframe nothing may stay focusable (WCAG 2.1.1,
  // axe frame-focusable-content). A visitor can click from the framed
  // index into a project page, so these pages honour it too.
  if (window.self !== window.top) {
    Array.prototype.forEach.call(
      document.querySelectorAll(
        'a[href], button, input, select, textarea, [tabindex]',
      ),
      function (el) {
        el.setAttribute('tabindex', '-1');
      },
    );
  }

  var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var targets = Array.prototype.slice.call(
    document.querySelectorAll('[data-reveal]'),
  );
  var observer = null;

  function revealAll() {
    targets.forEach(function (el) {
      el.classList.add('active');
    });
  }

  function setupReveals() {
    if (motion.matches || !('IntersectionObserver' in window)) {
      revealAll();
      return;
    }
    observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('active');
            observer.unobserve(entry.target);
          }
        });
      },
      // A low threshold with a bottom margin: tall articles still cross
      // it on a short phone viewport, and the fade starts just before
      // the element's top edge arrives — the old `screenPosition >
      // position` trigger, in observer form.
      { threshold: 0.05, rootMargin: '0px 0px -10% 0px' },
    );
    targets.forEach(function (el) {
      observer.observe(el);
    });
  }

  setupReveals();

  // A mid-visit settings change is honoured: switching reduced motion ON
  // shows everything at once (the CSS gate also stops hiding, this keeps
  // the class state truthful); switching it OFF simply leaves the page
  // fully revealed — no content ever disappears retroactively.
  motion.addEventListener('change', function () {
    if (motion.matches) {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      revealAll();
    }
  });

  // ── The #progressBar — for every visitor, reduced motion included:
  //    the native scrollbar is hidden, so this is the scroll indicator.
  var progressBar = document.getElementById('progressBar');
  var progressRail = document.getElementById('progressBarContainer');

  function paintProgress() {
    var max =
      document.documentElement.scrollHeight -
      document.documentElement.clientHeight;
    var progress = max > 0 ? Math.min(1, window.scrollY / max) : 0;
    progressBar.style.transform = 'scale(1,' + progress + ')';
    progressBar.style.opacity = progress;
  }

  window.addEventListener('scroll', paintProgress, { passive: true });
  window.addEventListener('resize', paintProgress);
  paintProgress();

  // A click on the channel jumps the page to that point, as the archive's
  // own rail does.
  progressRail.addEventListener('click', function (event) {
    var max =
      document.documentElement.scrollHeight -
      document.documentElement.clientHeight;
    var ratio = event.clientY / document.documentElement.clientHeight;
    window.scrollTo({
      top: max * ratio,
      behavior: motion.matches ? 'auto' : 'smooth',
    });
  });
})();
