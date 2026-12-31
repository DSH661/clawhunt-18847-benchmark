/* renderer/app.js — 渲染层（v1）：点击 tab → invoke 取数 → 整块重绘 #view-root。 */
'use strict';
(function () {
  var VIEW_CHANNEL = {
    dashboard: 'dashboard:summary',
    members: 'members:list',
    cards: 'cards:list',
    pt: 'pt:list',
    bookings: 'bookings:list',
  };
  var root = document.getElementById('view-root');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function invoke(ch, payload) { return Promise.resolve(window.gymDesk.invoke(ch, payload || {})); }

  function viewDashboard(d) {
    return '<section data-view="dashboard"><h2>总览</h2>'
      + '<p data-stat="members">会员：' + d.members + '</p>'
      + '<p data-stat="coaches">教练：' + d.coaches + '</p>'
      + '<p data-stat="cards">会员卡：' + d.cards.total + '（有效 ' + d.cards.active + ' / 已取消 ' + d.cards.cancelled + '）</p>'
      + '<p data-stat="pt">私教课包：' + d.ptPackages + '</p>'
      + '<p data-stat="bookings">约课：' + d.bookings.total + '（已约 ' + d.bookings.booked + ' / 已取消 ' + d.bookings.cancelled + '）</p>'
      + '<p data-stat="visits">入场：' + d.visits + '</p></section>';
  }
  function viewMembers(items) {
    var rows = (items || []).map(function (m) { return '<li data-id="' + esc(m.id) + '">' + esc(m.id) + ' ' + esc(m.name) + ' · ' + esc(m.phone) + '</li>'; }).join('');
    return '<section data-view="members"><h2>会员</h2><ul class="list">' + rows + '</ul></section>';
  }
  function viewCards(items) {
    var rows = (items || []).map(function (c) { return '<li data-id="' + esc(c.id) + '" data-status="' + esc(c.status) + '">' + esc(c.id) + ' ' + esc(c.memberId) + ' ' + esc(c.type) + ' ' + esc(c.startDate) + '~' + esc(c.endDate) + '</li>'; }).join('');
    return '<section data-view="cards"><h2>会员卡</h2><ul class="list">' + rows + '</ul></section>';
  }
  function viewPt(items) {
    var rows = (items || []).map(function (p) { return '<li data-id="' + esc(p.id) + '">' + esc(p.id) + ' ' + esc(p.memberId) + ' 剩 ' + p.remainingSessions + '/' + p.totalSessions + '</li>'; }).join('');
    return '<section data-view="pt"><h2>私教课包</h2><ul class="list">' + rows + '</ul></section>';
  }
  function viewBookings(items) {
    var rows = (items || []).map(function (b) { return '<li data-id="' + esc(b.id) + '" data-status="' + esc(b.status) + '">' + esc(b.id) + ' ' + esc(b.date) + ' ' + esc(b.start) + '-' + esc(b.end) + ' ' + esc(b.room) + '</li>'; }).join('');
    return '<section data-view="bookings"><h2>私教约课</h2><ul class="list">' + rows + '</ul></section>';
  }

  var RENDER = {
    dashboard: function (d) { return viewDashboard(d); },
    members: function (d) { return viewMembers(d.items); },
    cards: function (d) { return viewCards(d.items); },
    pt: function (d) { return viewPt(d.items); },
    bookings: function (d) { return viewBookings(d.items); },
  };

  async function show(viewName) {
    if (!RENDER[viewName]) viewName = 'dashboard';
    Array.prototype.forEach.call(document.querySelectorAll('#tabs [data-view]'), function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    var r = await invoke(VIEW_CHANNEL[viewName]);
    if (!r.ok) { root.innerHTML = '<p class="error">' + esc(r.error && r.error.message) + '</p>'; return; }
    root.innerHTML = RENDER[viewName](r.data);
  }

  Array.prototype.forEach.call(document.querySelectorAll('#tabs [data-view]'), function (btn) {
    btn.addEventListener('click', function () { show(btn.getAttribute('data-view')); });
  });

  window.__gymApp = { show: show };
  show('dashboard');
})();
