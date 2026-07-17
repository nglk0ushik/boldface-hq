// Boldface HQ — client-side behavior
(function () {
  // live clock (header + mobile)
  function tick() {
    var now = new Date();
    var t = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    var d = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    var te = document.getElementById('clock-time'); if (te) te.textContent = t;
    var de = document.getElementById('clock-date'); if (de) de.textContent = d;
    var m = document.getElementById('mclock'); if (m) m.innerHTML = d + ' &middot; <b>' + t + '</b>';
  }
  tick(); setInterval(tick, 1000);

  // mobile nav
  var burger = document.getElementById('hamburger');
  if (burger) burger.addEventListener('click', function () { document.body.classList.toggle('nav-open'); });

  // scroll reveal
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.08 });
    document.querySelectorAll('.reveal').forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('in'); });
  }

  // animate progress bars once visible
  document.querySelectorAll('.progress > i').forEach(function (bar) {
    var w = bar.getAttribute('data-w') || '0';
    requestAnimationFrame(function () { setTimeout(function () { bar.style.width = w + '%'; }, 150); });
  });
  document.querySelectorAll('.fbar').forEach(function (bar) {
    var w = bar.getAttribute('data-w') || '0';
    bar.style.width = '0%';
    requestAnimationFrame(function () { setTimeout(function () { bar.style.width = w + '%'; }, 150); });
  });

  // scroll message thread to bottom
  var thread = document.querySelector('.msg-thread');
  if (thread) thread.scrollTop = thread.scrollHeight;

  // countdown timers (data-deadline="YYYY-MM-DD")
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function countdowns() {
    document.querySelectorAll('[data-deadline]').forEach(function (el) {
      var target = new Date(el.getAttribute('data-deadline') + 'T00:00:00');
      var diff = target - new Date();
      if (diff <= 0) { el.textContent = 'due now'; return; }
      var days = Math.floor(diff / 864e5);
      var hrs = Math.floor(diff % 864e5 / 36e5);
      var mins = Math.floor(diff % 36e5 / 6e4);
      var secs = Math.floor(diff % 6e4 / 1e3);
      el.textContent = days + 'd ' + pad(hrs) + 'h ' + pad(mins) + 'm ' + pad(secs) + 's';
    });
  }
  countdowns(); setInterval(countdowns, 1000);
})();
