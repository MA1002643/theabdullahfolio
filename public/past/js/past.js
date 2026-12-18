/* My Past — the archive. Vanilla JavaScript orchestrating the restored
   2019–2024 portfolio: the typed roles, the counting stat boxes, the skills
   accordions and their bars, the education/experience tabs, the certificate
   gallery, the projects carousel and the mailto contact form — plus the
   vendor stack: GSAP + ScrollTrigger build a scroll scene per section,
   SplitText sets the typographic reveals, Lenis drives inertial scrolling.

   Degradation ladder, top to bottom:
   1. GSAP present + motion allowed → full choreography (gsap.matchMedia
      tears everything down if the visitor flips the OS setting mid-visit).
   2. GSAP missing (a vendor file failed) → the IntersectionObserver reveal.
   3. Reduced motion, or no IntersectionObserver → everything visible, still;
      the typed line holds its first role, counters land instantly.
   4. No JavaScript at all → the page never hides content (the CSS gates the
      hidden state on the html.js class added below); accordions beyond the
      first and the Experience tab need JS, but the first group, the
      Education timeline and every other element read fully.
   The interactive controls (accordions, tabs, filters, gallery buttons,
   the form) work in every mode — they are not motion. */

(function () {
  'use strict';

  // The CSS only hides [data-reveal] content under `html.js`, so a visitor
  // whose JavaScript never runs sees the whole page.
  document.documentElement.classList.add('js');

  // ── Framed preview mode ──────────────────────────────────────────
  // /my-past embeds this page in a laptop-frame <iframe tabindex="-1">:
  // a pointer/scroll PREVIEW whose keyboard route is that page's own
  // "Enter the archive" link (see src/components/my-past/PastLaptop.jsx).
  // tabindex="-1" takes the frame out of the Tab order, but WCAG 2.1.1
  // (axe: frame-focusable-content) also requires that nothing INSIDE such
  // a frame is focusable — focus that lands in the frame another way
  // could never leave it sequentially. So when framed, every focusable
  // element steps out of the Tab order too; pointer clicks still work,
  // and the full-page /past keeps its natural focus order.
  if (window.self !== window.top) {
    // html.framed also stands the era displays down from user scrolling
    // (past.css): a scrollable region nothing can focus is its own axe
    // violation (scrollable-region-focusable), and inside this frame
    // nothing may be focusable.
    document.documentElement.classList.add('framed');
    Array.prototype.forEach.call(
      document.querySelectorAll(
        'a[href], button, input, select, textarea, [tabindex]',
      ),
      function (el) {
        el.setAttribute('tabindex', '-1');
      },
    );
  }

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // The Lenis instance while inertial scrolling is on duty (set and
  // cleared by the GSAP matchMedia block below). The scroll bar's
  // click-to-jump must ride it: a native smooth scroll would fight
  // Lenis's own per-frame writes.
  var activeLenis = null;

  var targets = Array.prototype.slice.call(
    document.querySelectorAll('[data-reveal]'),
  );

  function revealAll() {
    targets.forEach(function (el) {
      el.classList.add('is-revealed');
    });
  }

  // Layout changes (an accordion opening, a tab switch, a filter) move every
  // ScrollTrigger start position; refresh when GSAP is on duty.
  function refreshTriggers() {
    if (window.ScrollTrigger) {
      window.ScrollTrigger.refresh();
    }
  }

  /* ════════════════════ Interactive controls ════════════════════
     Everything in this half works identically with or without GSAP,
     and with or without motion. */

  // ── Skills accordions: one group open at a time ─────────────────
  var groups = Array.prototype.slice.call(
    document.querySelectorAll('.skill-group'),
  );

  function setGroup(group, open) {
    var head = group.querySelector('.skill-head');
    var list = group.querySelector('.skill-list');
    group.classList.toggle('is-open', open);
    head.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      list.removeAttribute('hidden');
      fillBars(list);
    } else {
      list.setAttribute('hidden', '');
    }
  }

  groups.forEach(function (group) {
    var head = group.querySelector('.skill-head');
    head.addEventListener('click', function () {
      var isOpen = group.classList.contains('is-open');
      groups.forEach(function (other) {
        setGroup(other, other === group ? !isOpen : false);
      });
      refreshTriggers();
    });
  });

  // The percentage bars draw when their list becomes visible (CSS animates
  // the width only under html.js + no-preference; otherwise this class is
  // inert and the bars are simply full).
  function fillBars(scope) {
    Array.prototype.forEach.call(
      scope.querySelectorAll('.skill-bar'),
      function (bar) {
        // Next frame, so the open happens first and the transition runs.
        requestAnimationFrame(function () {
          bar.classList.add('is-filled');
        });
      },
    );
  }

  var openList = document.querySelector('.skill-group.is-open .skill-list');
  if (openList) {
    if ('IntersectionObserver' in window) {
      var barWatch = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              fillBars(entry.target);
              barWatch.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.3 },
      );
      barWatch.observe(openList);
    } else {
      fillBars(openList);
    }
  }

  // ── Education / Experience tabs ─────────────────────────────────
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.era-tab'));
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (other) {
        var selected = other === tab;
        other.setAttribute('aria-selected', selected ? 'true' : 'false');
        var panel = document.getElementById(
          other.getAttribute('aria-controls'),
        );
        if (panel) {
          if (selected) {
            panel.removeAttribute('hidden');
          } else {
            panel.setAttribute('hidden', '');
          }
        }
      });
      refreshTriggers();
    });
  });

  // ── Timeline dots ink as entries become visible ─────────────────
  var entries = Array.prototype.slice.call(
    document.querySelectorAll('.timeline > li'),
  );
  if ('IntersectionObserver' in window) {
    var inker = new IntersectionObserver(
      function (observed) {
        observed.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-inked');
            inker.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.3 },
    );
    entries.forEach(function (li) {
      inker.observe(li);
    });
  } else {
    entries.forEach(function (li) {
      li.classList.add('is-inked');
    });
  }

  // ── Certificate gallery: prev/next page the scroll-snap track ───
  var track = document.querySelector('.cert-track');
  function pageTrack(direction) {
    if (!track) return;
    track.scrollBy({
      left: direction * track.clientWidth * 0.85,
      behavior: reduceMotion.matches ? 'auto' : 'smooth',
    });
  }
  var prevBtn = document.querySelector('.cert-prev');
  var nextBtn = document.querySelector('.cert-next');
  if (prevBtn) {
    prevBtn.addEventListener('click', function () {
      pageTrack(-1);
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener('click', function () {
      pageTrack(1);
    });
  }

  // ── Certificate category filters: the main site's qualifications
  //    tree (Education > School / College / University, Employment >
  //    Security / Tech) over the archive's bare-word filter bar. A
  //    parent tab reveals its sub-row; a sub narrows further. ───────
  var certItems = Array.prototype.slice.call(
    document.querySelectorAll('.cert'),
  );
  var certCats = Array.prototype.slice.call(
    document.querySelectorAll('.cert-filter'),
  );
  var certSubBars = Array.prototype.slice.call(
    document.querySelectorAll('.cert-subs'),
  );
  function applyCertFilter(cat, sub) {
    certItems.forEach(function (item) {
      var show =
        (cat === 'all' || item.getAttribute('data-cat') === cat) &&
        (sub === 'all' || item.getAttribute('data-sub') === sub);
      if (show) {
        item.removeAttribute('hidden');
      } else {
        item.setAttribute('hidden', '');
      }
    });
    if (track) {
      track.scrollTo({ left: 0, behavior: 'auto' });
      // The coverflow repaints from the track's scroll events; a filter
      // reflows the slides without one, so nudge the paint by hand.
      track.dispatchEvent(new Event('scroll'));
    }
    refreshTriggers();
  }
  certCats.forEach(function (button) {
    button.addEventListener('click', function () {
      var cat = button.getAttribute('data-cat');
      certCats.forEach(function (other) {
        other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
      });
      certSubBars.forEach(function (bar) {
        if (bar.getAttribute('data-subs-for') === cat) {
          bar.removeAttribute('hidden');
        } else {
          bar.setAttribute('hidden', '');
        }
        // A fresh parent starts back at "All …".
        Array.prototype.slice
          .call(bar.querySelectorAll('.cert-sub'))
          .forEach(function (subBtn) {
            subBtn.setAttribute(
              'aria-pressed',
              subBtn.getAttribute('data-sub') === 'all' ? 'true' : 'false',
            );
          });
      });
      applyCertFilter(cat, 'all');
    });
  });
  certSubBars.forEach(function (bar) {
    var barCat = bar.getAttribute('data-subs-for');
    var subButtons = Array.prototype.slice.call(
      bar.querySelectorAll('.cert-sub'),
    );
    subButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        subButtons.forEach(function (other) {
          other.setAttribute(
            'aria-pressed',
            other === button ? 'true' : 'false',
          );
        });
        applyCertFilter(barCat, button.getAttribute('data-sub'));
      });
    });
  });

  // ── Projects carousel: prev/next page the cards' scroll-snap track,
  //    exactly as the certificate gallery's buttons page its own. ───
  var projectTrack = document.querySelector('.flip-track');
  function pageProjects(direction) {
    if (!projectTrack) return;
    projectTrack.scrollBy({
      left: direction * projectTrack.clientWidth * 0.85,
      behavior: reduceMotion.matches ? 'auto' : 'smooth',
    });
  }
  var projectPrev = document.querySelector('.project-prev');
  var projectNext = document.querySelector('.project-next');
  if (projectPrev) {
    projectPrev.addEventListener('click', function () {
      pageProjects(-1);
    });
  }
  if (projectNext) {
    projectNext.addEventListener('click', function () {
      pageProjects(1);
    });
  }

  var flipCards = Array.prototype.slice.call(
    document.querySelectorAll('.flip-card'),
  );

  // ── Project category filters: the main site's categories over the
  //    carousel. (Scoped to #projects: the certificate bars wear the
  //    same .filter class for the look, but drive the gallery.) ─────
  var projectFilters = Array.prototype.slice.call(
    document.querySelectorAll('#projects .filter'),
  );
  projectFilters.forEach(function (button) {
    button.addEventListener('click', function () {
      var value = button.getAttribute('data-filter');
      projectFilters.forEach(function (other) {
        other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
      });
      flipCards.forEach(function (card) {
        var show =
          value === 'all' || card.getAttribute('data-category') === value;
        if (show) {
          card.removeAttribute('hidden');
        } else {
          card.setAttribute('hidden', '');
          card.classList.remove('is-flipped');
        }
      });
      if (projectTrack) {
        projectTrack.scrollTo({ left: 0, behavior: 'auto' });
      }
      refreshTriggers();
    });
  });

  // ── Flip cards: tap flips where hover cannot ────────────────────
  // (Hover and keyboard focus-within flip in CSS; a tap on the front face
  // toggles the class so touch visitors reach the back too.)
  flipCards.forEach(function (card) {
    card.addEventListener('click', function (event) {
      if (event.target.closest('a, button')) return;
      card.classList.toggle('is-flipped');
    });
  });

  // ── Contact form: Send composes the message in the visitor's own
  //    mail app — this page never talks to a server. ────────────────
  var form = document.getElementById('message-form');
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!form.reportValidity()) return;
      var get = function (name) {
        return (form.elements[name] && form.elements[name].value) || '';
      };
      var subject = '[ma.codes/past] ' + get('subject');
      var body =
        get('message') +
        '\n\n— ' +
        get('name') +
        (get('email') ? ' <' + get('email') + '>' : '');
      window.location.href =
        'mailto:muhammad.abdullah33176444@gmail.com?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(body);
    });
  }

  // ── The scroll bar (the old scrollbar.js, restored) ──────────────
  // The native scrollbar is hidden (css); #progressBar is the scroll
  // indicator, exactly as the old site drew it: the fill scales with
  // scroll progress (`scale(1, p)` squashing its gradient, gold always
  // at the growing edge) and fades in with it (opacity = p), and a
  // click on the channel jumps the page to that point. It lives in this
  // half, not the choreography, because it is not motion: it only
  // mirrors the visitor's own scrolling, 1:1 — and gating it on
  // no-preference would leave reduced-motion visitors with no scroll
  // indicator at all. One departure from the original: the page height
  // is read fresh on every paint instead of cached on resize, because
  // ~50 lazy images re-shape the page long after load (the same
  // staleness that bit ScrollTrigger's trigger map).
  var progressBar = document.getElementById('progressBar');
  var progressRail = document.getElementById('progressBarContainer');
  if (progressBar && progressRail) {
    var paintProgress = function () {
      var total = document.documentElement.scrollHeight - window.innerHeight;
      var progress = total > 0 ? window.pageYOffset / total : 0;
      progressBar.style.transform = 'scale(1,' + progress + ')';
      progressBar.style.opacity = String(progress);
    };
    window.addEventListener('scroll', paintProgress, { passive: true });
    window.addEventListener('resize', paintProgress);
    paintProgress();

    progressRail.addEventListener('click', function (event) {
      var total = document.documentElement.scrollHeight - window.innerHeight;
      var top = (event.clientY / progressRail.offsetHeight) * total;
      if (activeLenis) {
        activeLenis.scrollTo(top);
      } else {
        window.scrollTo({
          top: top,
          behavior: reduceMotion.matches ? 'auto' : 'smooth',
        });
      }
    });
  }

  // ── The typed roles (the old typed.js, hand-rolled) ─────────────
  // Types each role, holds, deletes, loops. Under reduced motion the span
  // keeps its static server-rendered first role; a mid-visit flip of the
  // OS setting stops the loop and restores that text.
  var typedTimers = [];
  var typedEls = Array.prototype.slice.call(
    document.querySelectorAll('.typed'),
  );

  function stopTyped() {
    typedTimers.forEach(clearTimeout);
    typedTimers = [];
    typedEls.forEach(function (el) {
      var strings = parseStrings(el);
      el.textContent = strings[0] || el.textContent;
    });
  }

  function parseStrings(el) {
    try {
      return JSON.parse(el.getAttribute('data-strings')) || [];
    } catch (error) {
      return [];
    }
  }

  function startTyped() {
    typedEls.forEach(function (el) {
      var strings = parseStrings(el);
      if (strings.length < 2) return;
      var index = 0;
      var length = strings[0].length;
      var deleting = false;

      function tick() {
        var current = strings[index];
        if (!deleting && length === current.length) {
          deleting = true;
          typedTimers.push(setTimeout(tick, 1600)); // hold the full role
          return;
        }
        if (deleting && length === 0) {
          deleting = false;
          index = (index + 1) % strings.length;
          typedTimers.push(setTimeout(tick, 350));
          return;
        }
        length += deleting ? -1 : 1;
        el.textContent = strings[index].slice(0, length);
        typedTimers.push(setTimeout(tick, deleting ? 55 : 95));
      }

      typedTimers.push(setTimeout(tick, 900));
    });
  }

  if (!reduceMotion.matches) {
    startTyped();
  }

  // ── The counting stat boxes ─────────────────────────────────────
  // Count up over ~1.2s EVERY time the stats scroll into view (owner
  // call, 2026-12-13): a counter that leaves the viewport resets to 0
  // and replays on re-entry. Under reduced motion or without
  // IntersectionObserver the figures land instantly and stay put.
  var counters = Array.prototype.slice.call(
    document.querySelectorAll('.count[data-count]'),
  );

  // Each element holds a token so a newer animation (or an instant land)
  // cancels the one in flight — the live retarget below can arrive while
  // the entrance count is still running, and two rAF loops writing the
  // same textContent would fight.
  function cancelCount(el) {
    el._countToken = (el._countToken || 0) + 1;
    return el._countToken;
  }

  function landCounter(el) {
    cancelCount(el);
    el.textContent = el.getAttribute('data-count');
    el._countShown = true;
  }

  function animateCount(el, from, duration) {
    var token = cancelCount(el);
    var target = parseInt(el.getAttribute('data-count'), 10) || 0;
    var start = null;
    function step(now) {
      if (el._countToken !== token) return;
      if (start === null) start = now;
      var t = Math.min((now - start) / duration, 1);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(from + (target - from) * eased));
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
    el._countShown = true;
  }

  function runCounter(el) {
    animateCount(el, 0, 1200);
  }

  if (counters.length) {
    if (reduceMotion.matches || !('IntersectionObserver' in window)) {
      counters.forEach(landCounter);
    } else {
      var counting = new IntersectionObserver(
        function (observed) {
          observed.forEach(function (entry) {
            if (entry.isIntersecting) {
              if (reduceMotion.matches) {
                landCounter(entry.target);
              } else {
                runCounter(entry.target);
              }
            } else if (!reduceMotion.matches && entry.target._countShown) {
              // Out of view: cancel any run in flight and rewind to 0 so
              // the next entry replays the count. Under reduced motion
              // the landed figure stays (a visible reset would itself be
              // motion). _countShown stays true — the live retarget's
              // "animate now vs wait for the entrance" choice is about
              // the FIRST reveal, which has already happened.
              cancelCount(entry.target);
              entry.target.textContent = '0';
            }
          });
        },
        { threshold: 0.4 },
      );
      counters.forEach(function (el) {
        counting.observe(el);
      });
    }
  }

  // A visitor can flip the OS motion setting mid-visit: the typed loop
  // stops and every counter lands. (GSAP's own teardown is handled by
  // gsap.matchMedia below; the CSS stands its animations down itself.)
  var onMotionChange = function (event) {
    if (event.matches) {
      stopTyped();
      counters.forEach(landCounter);
    } else {
      startTyped();
    }
  };
  if (typeof reduceMotion.addEventListener === 'function') {
    reduceMotion.addEventListener('change', onMotionChange);
  }

  // ── Live GitHub figures ─────────────────────────────────────────
  // The four hero stats are seeded with the era's own hard-coded numbers
  // (the data-count attributes), which remain the no-JS / offline / API-
  // failure fallback. When the page is served from ma.codes, the main
  // site's own SAME-ORIGIN endpoints retarget them to today's values —
  // no token in the browser, no third-party request from this page; the
  // GitHub exchange happens server-side exactly as it already does for
  // the live /about cards.
  //
  //   years        → /api/experience-summary total.months (the same figure
  //                  the /about years card counts to), floored to years.
  //   projects     → /api/experience-summary personalProjects.repos —
  //                  owned, non-fork repositories; only when the list is
  //                  marked complete (a truncated page would undercount).
  //   technologies → /api/github-skills — every renderable tile in the
  //                  live /about "Skills & Technologies" grid (languages +
  //                  frameworks + libraries + tools + software), counted by
  //                  the same rule as the site's flattenCategories, so this
  //                  number always matches the one shown on ma.codes.
  //   commits      → /api/github-stats stats.commits — commit
  //                  contributions over the last 12 months (the figure the
  //                  live GitHub Stats card shows).
  //
  // A counter that has not run yet simply gets a new data-count and the
  // entrance animation counts to it; one already on screen eases from the
  // number it shows to the live one (or snaps under reduced motion).
  (function liveStats() {
    if (typeof window.fetch !== 'function') return;
    var liveEls = {};
    counters.forEach(function (el) {
      var key = el.getAttribute('data-live');
      if (key) liveEls[key] = el;
    });

    function retarget(el, value) {
      if (!el || typeof value !== 'number' || !isFinite(value) || value <= 0) {
        return;
      }
      value = Math.round(value);
      el.setAttribute('data-count', String(value));
      if (!el._countShown) return; // the entrance animation will use it
      if (reduceMotion.matches) {
        landCounter(el);
      } else {
        animateCount(el, parseInt(el.textContent, 10) || 0, 700);
      }
    }

    function getJSON(url) {
      return fetch(url, { headers: { Accept: 'application/json' } }).then(
        function (res) {
          return res.ok ? res.json() : null;
        },
      );
    }

    // Both endpoints are pinned to the site owner's account and reject any
    // other value, so the username here is the public handle, not a secret.
    var GH_USER = 'MA1002643';

    // ── Live skill bars ──────────────────────────────────────────────
    // The two language accordions re-target to today's GitHub byte shares
    // from the same /api/github-stats payload the commits counter uses
    // (languages[], biggest first — the figures the live /about card
    // shows). The static rows in the HTML are the no-JS / offline /
    // API-failure fallback. Rows update IN PLACE: the bars are plain CSS
    // widths driven by --level, so a changed value simply re-transitions
    // when (or once) the row is .is-filled; rows are cloned or dropped
    // only when the language list itself changed length, so the list
    // tracks GitHub without any markup edit.
    function retargetSkills(languages) {
      if (!Array.isArray(languages) || languages.length === 0) return;
      var lists = document.querySelectorAll('[data-live-languages]');
      Array.prototype.forEach.call(lists, function (list) {
        var page = parseInt(list.getAttribute('data-live-languages'), 10) || 0;
        var slice = languages.slice(page * 5, page * 5 + 5);
        var template = list.querySelector('.skill-bar');
        if (slice.length === 0 || !template) return;
        var filled = list.querySelector('.skill-bar.is-filled') !== null;
        var rows = list.querySelectorAll('.skill-bar');
        var i;
        for (i = rows.length - 1; i >= slice.length; i -= 1) {
          list.removeChild(rows[i]);
        }
        for (i = rows.length; i < slice.length; i += 1) {
          list.appendChild(template.cloneNode(true));
        }
        rows = list.querySelectorAll('.skill-bar');
        Array.prototype.forEach.call(rows, function (row, index) {
          var lang = slice[index];
          var share = parseFloat(lang && lang.percentage);
          if (!lang || typeof lang.language !== 'string' || !isFinite(share)) {
            return;
          }
          // One decimal, floored at 0.1 so a present language never reads
          // as a flat 0.0% — the old page's own honesty bug.
          var pct = Math.max(0.1, Math.round(share * 10) / 10);
          row.style.setProperty('--level', pct + '%');
          row.querySelector('.skill-name').textContent = lang.language;
          row.querySelector('.skill-num').textContent = pct.toFixed(1) + '%';
          if (filled) row.classList.add('is-filled');
        });
      });
    }

    getJSON('/api/github-stats?username=' + GH_USER)
      .then(function (payload) {
        if (!payload) return;
        var stats = payload.stats && payload.stats.stats;
        if (stats) retarget(liveEls.commits, stats.commits);
        retargetSkills(payload.languages);
      })
      .catch(function () {});

    getJSON('/api/github-skills?username=' + GH_USER)
      .then(function (payload) {
        var cats = payload && payload.categories;
        if (!cats || typeof cats !== 'object') return;
        // Mirror the site's flattenCategories/isRenderableSkill rule: an
        // entry counts when it is an object with a non-empty slug — exactly
        // the tiles the /about grid draws, so the two numbers agree.
        var order = [
          'languages',
          'frameworks',
          'libraries',
          'tools',
          'software',
        ];
        var total = 0;
        order.forEach(function (category) {
          var items = cats[category];
          if (!Array.isArray(items)) return;
          items.forEach(function (item) {
            if (
              item &&
              typeof item === 'object' &&
              typeof item.slug === 'string' &&
              item.slug.length > 0
            ) {
              total += 1;
            }
          });
        });
        retarget(liveEls.technologies, total);
      })
      .catch(function () {});

    getJSON('/api/experience-summary?username=' + GH_USER)
      .then(function (payload) {
        if (!payload) return;
        if (payload.total && typeof payload.total.months === 'number') {
          retarget(liveEls.years, Math.floor(payload.total.months / 12));
        }
        var personal = payload.personalProjects;
        if (
          personal &&
          personal.complete === true &&
          Array.isArray(personal.repos)
        ) {
          retarget(liveEls.projects, personal.repos.length);
        }
      })
      .catch(function () {});
  })();

  /* ════════════════════ Reveals & choreography ═══════════════════ */

  if (window.gsap && window.ScrollTrigger) {
    initScenes();
  } else if (reduceMotion.matches || !('IntersectionObserver' in window)) {
    // Reduced motion (or a very old browser): everything visible, no animation.
    revealAll();
  } else {
    // ── Fallback reveals (no GSAP): reveal once, on entry ───────────
    var revealer = new IntersectionObserver(
      function (observed) {
        observed.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            revealer.unobserve(entry.target);
          }
        });
      },
      // 'some' visibility with a small bottom margin, so tall blocks still
      // reveal on short phone viewports.
      { rootMargin: '0px 0px -10% 0px', threshold: 0.05 },
    );
    targets.forEach(function (el) {
      revealer.observe(el);
    });

    var onChange = function (event) {
      if (event.matches) {
        revealer.disconnect();
        revealAll();
      }
    };
    if (typeof reduceMotion.addEventListener === 'function') {
      reduceMotion.addEventListener('change', onChange);
    }
  }

  // ── GSAP choreography ───────────────────────────────────────────
  function initScenes() {
    var gsap = window.gsap;
    var ScrollTrigger = window.ScrollTrigger;
    gsap.registerPlugin(ScrollTrigger);
    if (window.SplitText) {
      gsap.registerPlugin(window.SplitText);
    }

    // SplitText (chars behind per-word clip masks), when it loaded.
    function split(el) {
      if (!window.SplitText || !el) return null;
      try {
        return window.SplitText.create(el, {
          type: 'words,chars',
          mask: 'words',
        });
      } catch (error) {
        return null;
      }
    }

    // gsap.matchMedia builds everything only while motion is allowed, and
    // reverts every tween, trigger and split if the preference flips.
    var mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', function () {
      var cleanups = [];
      var handled = [];

      // ── Lenis: inertial scrolling, fed into ScrollTrigger ─────────
      if (window.Lenis) {
        var lenis = new window.Lenis();
        activeLenis = lenis;
        document.documentElement.classList.add('has-lenis');
        lenis.on('scroll', ScrollTrigger.update);
        var tick = function (time) {
          lenis.raf(time * 1000);
        };
        gsap.ticker.add(tick);
        gsap.ticker.lagSmoothing(0);

        // Anchors ride the same inertial scroll; focus still moves for
        // keyboard visitors. The skip link keeps its native instant jump.
        var onAnchorClick = function (event) {
          var link =
            event.target && event.target.closest
              ? event.target.closest('a[href^="#"]')
              : null;
          if (!link || link.classList.contains('skip-link')) return;
          var section = document.querySelector(link.getAttribute('href'));
          if (!section) return;
          event.preventDefault();
          lenis.scrollTo(section, { offset: -64 });
          section.setAttribute('tabindex', '-1');
          section.focus({ preventScroll: true });
        };
        document.addEventListener('click', onAnchorClick);

        cleanups.push(function () {
          document.removeEventListener('click', onAnchorClick);
          gsap.ticker.remove(tick);
          lenis.destroy();
          activeLenis = null;
          document.documentElement.classList.remove('has-lenis');
        });
      }

      // ── Hero: the name sets itself, then recedes into the past ────
      var h1 = document.querySelector('.hero h1');
      gsap.set(h1, { autoAlpha: 0 }); // no flash before the font-gated entrance
      var runHero = function () {
        gsap.set(h1, { autoAlpha: 1 });
        var sp = split(h1);
        var tl = gsap.timeline({ defaults: { ease: 'power4.out' } });
        if (sp) {
          tl.from(
            sp.chars,
            { yPercent: 115, duration: 0.9, stagger: 0.03 },
            0.1,
          );
        } else {
          tl.from(h1, { y: 40, autoAlpha: 0, duration: 0.9 }, 0.1);
        }
        // Scrubbed recede: the variable font thins toward 300 (where the
        // display face is variable), tracking opens, the name ghosts.
        // Reverses on the way back up. Created HERE, after the autoAlpha:1
        // set above: a scrub tween captures its start values on its first
        // render, and one built before fonts.ready resolved could catch
        // the h1 still hidden — a visitor who scrolled early then never
        // saw the name at all (opacity scrubbing 0 → 0.2).
        gsap.to(h1, {
          fontWeight: 300,
          letterSpacing: '0.06em',
          autoAlpha: 0.2,
          y: -36,
          ease: 'none',
          immediateRender: false,
          scrollTrigger: {
            trigger: '.hero',
            start: 'top top',
            end: 'bottom 40%',
            scrub: true,
          },
        });
      };
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(runHero);
      } else {
        runHero();
      }

      // ── Hero: the supporting cast, replaying on every return ──────
      // (owner call, 2026-12-13). The name above plays once, font-gated;
      // everything else re-choreographs each time the hero re-enters
      // (toggleActions restart), matching the replaying counters. Each
      // element gets its own voice: the greeting wipes on like ink, the
      // lede slides in off the start edge, the CV pill rises and the
      // social squares spin-pop, then the magenta tubes flicker alight.
      var statsEl = document.querySelector('.hero .stats');
      if (statsEl) {
        handled.push(statsEl); // its boxes animate; not the generic rise
        gsap.set(statsEl, { autoAlpha: 1, y: 0 });
      }
      var litBtns = gsap.utils.toArray('.hero-actions .btn');
      var onFlickEnd = function (event) {
        event.target.classList.remove('is-lit');
      };
      litBtns.forEach(function (btn) {
        btn.addEventListener('animationend', onFlickEnd);
      });
      cleanups.push(function () {
        litBtns.forEach(function (btn) {
          btn.removeEventListener('animationend', onFlickEnd);
          btn.classList.remove('is-lit');
        });
      });

      var intro = gsap.timeline({
        defaults: { ease: 'power3.out' },
        scrollTrigger: {
          trigger: '.hero',
          start: 'top 70%',
          end: 'bottom 30%',
          toggleActions: 'restart none restart none',
        },
        onStart: function () {
          // A restart mid-flicker must not leave a stale class behind.
          litBtns.forEach(function (btn) {
            btn.classList.remove('is-lit');
          });
        },
      });
      intro
        .from(
          '.hero .eyebrow',
          {
            clipPath: 'inset(0 100% 0 0)',
            duration: 0.55,
            ease: 'power2.inOut',
          },
          0.1,
        )
        .from('.hero .typed-line', { y: 24, autoAlpha: 0, duration: 0.6 }, 0.35)
        .from('.hero .lede', { x: -48, autoAlpha: 0, duration: 0.7 }, '-=0.35')
        .from(
          '.hero-actions > .btn',
          { y: 26, autoAlpha: 0, duration: 0.55 },
          '-=0.4',
        )
        .from(
          '.square-btn',
          {
            scale: 0,
            rotation: -90,
            autoAlpha: 0,
            duration: 0.5,
            ease: 'back.out(2.2)',
            stagger: 0.09,
          },
          '-=0.4',
        )
        .call(function () {
          litBtns.forEach(function (btn) {
            btn.classList.add('is-lit');
          });
        })
        .from(
          '.stat-box',
          {
            y: 34,
            autoAlpha: 0,
            scale: 0.9,
            duration: 0.55,
            ease: 'back.out(1.8)',
            stagger: 0.1,
          },
          '-=0.3',
        )
        .from('.scroll-hint', { autoAlpha: 0, duration: 0.5 }, '-=0.2');

      // ── Hero backdrop: scrubbed parallax ──────────────────────────
      // The image drifts down at ~15% of scroll speed, reading as a
      // plane behind the copy. It rides --hero-parallax into a
      // composited transform on .hero::before (no repaint per frame);
      // .hero clips the overhang.
      gsap.fromTo(
        '.hero',
        { '--hero-parallax': 0 },
        {
          '--hero-parallax': 120,
          ease: 'none',
          scrollTrigger: {
            trigger: '.hero',
            start: 'top top',
            end: 'bottom top',
            scrub: true,
          },
        },
      );

      // ── Section heads: the number stamps down, the title is inked ─
      Array.prototype.forEach.call(
        document.querySelectorAll('.section-head'),
        function (head) {
          handled.push(head);
          gsap.set(head, { autoAlpha: 1, y: 0 }); // children animate instead
          var tl = gsap.timeline({
            scrollTrigger: {
              trigger: head,
              start: 'top 82%',
              toggleActions: 'play none none reverse',
            },
          });
          var no = head.querySelector('.section-no');
          if (no) {
            tl.from(
              no,
              {
                autoAlpha: 0,
                scale: 2.2,
                rotation: -18,
                duration: 0.5,
                ease: 'back.out(2.5)',
              },
              0,
            );
          }
          var h2 = head.querySelector('h2');
          var sp = split(h2);
          if (sp) {
            tl.from(
              sp.chars,
              {
                yPercent: 115,
                duration: 0.7,
                stagger: 0.02,
                ease: 'power4.out',
              },
              0.1,
            );
          } else if (h2) {
            tl.from(h2, { autoAlpha: 0, y: 24, duration: 0.7 }, 0.1);
          }
        },
      );

      // ── About: the portrait slides in, the copy settles ───────────
      var photo = document.querySelector('.about-photo');
      if (photo) {
        handled.push(photo);
        gsap.set(photo, { autoAlpha: 1, y: 0 });
        gsap.from(photo, {
          autoAlpha: 0,
          x: -36,
          duration: 0.8,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: photo,
            start: 'top 85%',
            toggleActions: 'play none none reverse',
          },
        });
      }
      var aboutCopy = document.querySelector('.about-copy');
      if (aboutCopy) {
        handled.push(aboutCopy);
        gsap.set(aboutCopy, { autoAlpha: 1, y: 0 });
        gsap.from(aboutCopy.children, {
          autoAlpha: 0,
          y: 32,
          duration: 0.8,
          stagger: 0.12,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: aboutCopy,
            start: 'top 85%',
            toggleActions: 'play none none reverse',
          },
        });
      }

      // ── Projects: the flip cards deal onto the table ──────────────
      var cards = document.querySelectorAll('.flip-card');
      if (cards.length) {
        gsap.set(cards, { autoAlpha: 0, y: 48, scale: 0.96 });
        ScrollTrigger.batch(cards, {
          start: 'top 90%',
          onEnter: function (batch) {
            gsap.to(batch, {
              autoAlpha: 1,
              y: 0,
              scale: 1,
              duration: 0.8,
              stagger: 0.1,
              ease: 'power3.out',
              overwrite: true,
            });
          },
          onLeaveBack: function (batch) {
            gsap.to(batch, {
              autoAlpha: 0,
              y: 48,
              scale: 0.96,
              duration: 0.4,
              overwrite: true,
            });
          },
        });
      }

      // ── Certificates: the old Swiper coverflow (rotate 20, depth 200,
      //    modifier 1, slideShadows), re-derived from the track's own
      //    scroll so drag, wheel and the buttons all steer it. Per
      //    Swiper's math the offset d is measured in slide widths from
      //    the centre: rotateY(-20° · d) translateZ(-200px · |d|) under
      //    the track's single 1200px perspective, with the shadow
      //    overlay on the receding edge at opacity min(|d|, 1).
      //
      //    Two rules keep the loop stable. d comes from layout
      //    (offsetLeft against scrollLeft), never from
      //    getBoundingClientRect: the rect is post-transform, so the
      //    previous frame's tilt would contaminate the next frame's
      //    input. And the tilt lands on the slide's CHILDREN, never on
      //    .cert itself: the li is the scroll-snap child, and a snap
      //    area is the TRANSFORMED border box, so tilting the li moves
      //    the very snap point `x mandatory` is honouring — the snap
      //    chases the tilt (snap → scroll event → repaint → snap…) and
      //    deep in the track the whole wall spins without end. ───────
      if (track) {
        var slides = Array.prototype.slice.call(track.children);
        var raf = null;
        var paint = function () {
          raf = null;
          var centre = track.scrollLeft + track.clientWidth / 2;
          slides.forEach(function (slide) {
            // A slide the category filter hid has no size — dividing
            // by its zero width would write NaN transforms; skip it.
            if (!slide.offsetWidth) return;
            // d > 0: the slide sits left of centre. Swiper rotates it
            // +20°·d — splayed outward, its inner edge receding.
            var d =
              (centre - (slide.offsetLeft + slide.offsetWidth / 2)) /
              slide.offsetWidth;
            // Past ~3 slide widths the card is off screen anyway;
            // capping there keeps far slides from projecting outsized
            // bounds into the track's scrollable overflow.
            d = Math.max(-3, Math.min(3, d));
            var away = Math.abs(d);
            gsap.set(slide.children, {
              rotationY: 20 * d,
              z: -200 * away,
            });
            // The centre slide paints over its receding neighbours.
            gsap.set(slide, { zIndex: -Math.round(away * 10) });
            slide.style.setProperty(
              '--shade-start',
              String(d > 0 ? Math.min(away, 1) : 0),
            );
            slide.style.setProperty(
              '--shade-end',
              String(d < 0 ? Math.min(away, 1) : 0),
            );
          });
        };
        var queue = function () {
          if (raf === null) raf = requestAnimationFrame(paint);
        };
        track.addEventListener('scroll', queue, { passive: true });
        window.addEventListener('resize', queue);
        queue();
        cleanups.push(function () {
          track.removeEventListener('scroll', queue);
          window.removeEventListener('resize', queue);
          if (raf !== null) cancelAnimationFrame(raf);
          gsap.set(slides, { clearProps: 'all' });
          slides.forEach(function (slide) {
            gsap.set(slide.children, { clearProps: 'all' });
            slide.style.removeProperty('--shade-start');
            slide.style.removeProperty('--shade-end');
          });
        });
      }

      // ── Everything else carrying data-reveal: a clean scrubless rise
      targets.forEach(function (el) {
        if (handled.indexOf(el) !== -1) return;
        gsap.to(el, {
          autoAlpha: 1,
          y: 0,
          duration: 0.7,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: el,
            start: 'top 88%',
            toggleActions: 'play none none reverse',
          },
        });
      });

      // Recalculate trigger positions once everything (the font) is in.
      var onLoad = function () {
        ScrollTrigger.refresh();
      };
      window.addEventListener('load', onLoad);
      cleanups.push(function () {
        window.removeEventListener('load', onLoad);
      });

      // 'load' is not the end of layout: the certificates and project
      // shots are loading="lazy", so they land — and re-shape the page —
      // only as the visitor nears them. A visitor who starts deep in the
      // document (scroll restoration on reload, the /my-past laptop
      // frame, a dock jump mid-load) can then sit PAST a reveal whose
      // start the stale map still places below them, and that section —
      // the certificate gallery was the one caught doing it — stays
      // invisible until some later scroll happens to cross the stale
      // start. Refresh as each late image lands; debounced, because a
      // scroll through the gallery lands dozens in a burst.
      var imageRefresh = null;
      var onLateImage = function () {
        if (imageRefresh !== null) window.clearTimeout(imageRefresh);
        imageRefresh = window.setTimeout(function () {
          imageRefresh = null;
          ScrollTrigger.refresh();
        }, 200);
      };
      var lateImages = Array.prototype.filter.call(
        document.images,
        function (img) {
          return !img.complete;
        },
      );
      lateImages.forEach(function (img) {
        img.addEventListener('load', onLateImage, { once: true });
      });
      cleanups.push(function () {
        lateImages.forEach(function (img) {
          img.removeEventListener('load', onLateImage);
        });
        if (imageRefresh !== null) window.clearTimeout(imageRefresh);
      });

      // On revert (the visitor asked for reduced motion), gsap restores
      // every inline style; the CSS media query already shows the page.
      return function () {
        cleanups.forEach(function (fn) {
          fn();
        });
      };
    });
  }

  // ── Scrollspy ───────────────────────────────────────────────────
  var navLinks = Array.prototype.slice.call(
    document.querySelectorAll('.nav-links a[href^="#"]'),
  );
  var linkFor = {};
  navLinks.forEach(function (link) {
    linkFor[link.getAttribute('href').slice(1)] = link;
  });

  var sections = Object.keys(linkFor)
    .map(function (id) {
      return document.getElementById(id);
    })
    .filter(Boolean);

  function setActive(id) {
    navLinks.forEach(function (link) {
      if (link === linkFor[id]) {
        link.setAttribute('aria-current', 'true');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  }

  if ('IntersectionObserver' in window && sections.length) {
    var spy = new IntersectionObserver(
      function (observed) {
        observed.forEach(function (entry) {
          if (entry.isIntersecting) {
            setActive(entry.target.id);
          }
        });
      },
      // A band across the upper middle of the viewport: the section crossing
      // it is the one being read.
      { rootMargin: '-25% 0px -60% 0px' },
    );
    sections.forEach(function (section) {
      spy.observe(section);
    });
  }
})();
