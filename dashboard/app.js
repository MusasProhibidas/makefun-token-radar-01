/* Token Radar dashboard: board, detail view and filter, all from data.js. */
(function () {
  var DATA = window.RADAR_DATA;
  var rows = DATA.rows;
  var detail = DATA.detail;
  var view = document.getElementById("view");
  var count = document.getElementById("count");

  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtMoneyShort(value) {
    if (value >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (value >= 1e6) return "$" + (value / 1e6).toFixed(1) + "M";
    if (value >= 1e3) return "$" + (value / 1e3).toFixed(0) + "K";
    return "$" + value;
  }

  function fmtMoneyFull(value) {
    return "$" + value.toLocaleString("en-US");
  }

  function fmtPct(change) {
    if (change === null || change === undefined) return "<span>n/a</span>";
    var cls = change >= 0 ? "up" : "down";
    var sign = change >= 0 ? "+" : "";
    return '<span class="' + cls + '">' + sign + change.toFixed(2) + "%</span>";
  }

  function moneyOf(row) {
    return row.implied_value_usd;
  }

  function renderStats() {
    var meta = DATA.meta;
    document.getElementById("stat-rows").textContent = meta.candidates_total;
    document.getElementById("stats").innerHTML =
      '<div class="stat hot"><div class="label">Protocols ranked</div><div class="value">' + meta.candidates_total +
      '</div><div class="note">launch candidates, no bridges or wrapped tokens</div></div>' +
      '<div class="stat"><div class="label">Watchlist covered</div><div class="value">' + meta.watchlist_covered + " / " + meta.watchlist_total +
      '</div><div class="note">every watchlist protocol ranked</div></div>' +
      '<div class="stat hot"><div class="label">Total implied value</div><div class="value">' + fmtMoneyShort(meta.total_implied_value_usd) +
      '</div><div class="note">if every launch matched the model</div></div>' +
      '<div class="stat"><div class="label">Median multiple</div><div class="value">' + meta.median_multiple.toFixed(2) + "&times;" +
      '</div><div class="note">market cap per $ of TVL</div></div>';
  }

  function renderSpotlight() {
    var top = rows.slice(0, 3);
    document.getElementById("spotlight").innerHTML = top.map(function (row) {
      var info = detail[row.slug] || {};
      return '<div class="spot" data-slug="' + esc(row.slug) + '">' +
        '<div class="rank">#' + row.rank + " &middot; " + esc(info.category || "Uncategorised") + "</div>" +
        '<div class="name">' + esc(row.name) + "</div>" +
        '<div class="cat">' + esc((info.chains || []).join(" · ")) + "</div>" +
        '<div class="big">' + fmtMoneyShort(moneyOf(row)) + "</div>" +
        '<div class="sub">implied launch value &middot; TVL ' + fmtMoneyShort(info.tvl_usd || 0) + "</div></div>";
    }).join("");
    var spots = document.querySelectorAll(".spot");
    for (var i = 0; i < spots.length; i++) {
      spots[i].addEventListener("click", function () {
        location.hash = "#p/" + this.getAttribute("data-slug");
      });
    }
  }

  var categories = [];
  (function collectCategories() {
    var counts = {};
    rows.forEach(function (row) {
      var cat = (detail[row.slug] || {}).category || "Uncategorised";
      counts[cat] = (counts[cat] || 0) + 1;
    });
    categories = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8);
  })();

  function renderChips(active) {
    var chips = document.getElementById("chips");
    var html = '<button class="chip' + (active === "All" ? " on" : "") + '" data-cat="All">All</button>';
    categories.forEach(function (cat) {
      html += '<button class="chip' + (active === cat ? " on" : "") + '" data-cat="' + esc(cat) + '">' + esc(cat) + "</button>";
    });
    chips.innerHTML = html;
    var buttons = chips.querySelectorAll(".chip");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener("click", function () {
        var cat = this.getAttribute("data-cat");
        location.hash = cat === "All" ? "" : "#f/cat/" + encodeURIComponent(cat);
      });
    }
  }

  function renderChainOptions() {
    var chains = {};
    rows.forEach(function (row) {
      ((detail[row.slug] || {}).chains || []).forEach(function (c) { chains[c] = true; });
    });
    var names = Object.keys(chains).sort();
    var select = document.getElementById("chain-filter");
    select.innerHTML = '<option value="">All chains</option>' + names.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + "</option>";
    }).join("");
  }

  function currentFilter() {
    var hash = location.hash || "";
    if (hash.indexOf("#p/") === 0) return { view: "detail", slug: decodeURIComponent(hash.slice(3)) };
    if (hash.indexOf("#f/cat/") === 0) return { view: "board", category: decodeURIComponent(hash.slice(7)) };
    if (hash === "#f/watchlist") return { view: "board", watchlist: true };
    return { view: "board" };
  }

  function filteredRows(filter) {
    var query = (document.getElementById("search").value || "").toLowerCase();
    var chain = document.getElementById("chain-filter").value;
    var watchlistOnly = document.getElementById("watchlist-only").checked || filter.watchlist;
    return rows.filter(function (row) {
      var info = detail[row.slug] || {};
      if (filter.category && (info.category || "Uncategorised") !== filter.category) return false;
      if (watchlistOnly && !info.watchlist) return false;
      if (chain && (info.chains || []).indexOf(chain) < 0) return false;
      if (query && row.name.toLowerCase().indexOf(query) < 0 && row.slug.indexOf(query) < 0) return false;
      return true;
    });
  }

  function renderBoard(filter) {
    var list = filteredRows(filter);
    count.textContent = list.length + " of " + rows.length + " protocols" +
      (filter.category ? " in " + filter.category : "") +
      (filter.watchlist || document.getElementById("watchlist-only").checked ? " on the watchlist" : "");
    var html = "<table><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>Chains</th>" +
      "<th class=\"num\">TVL</th><th class=\"num\">7d</th><th class=\"money\">Implied value</th><th class=\"num\">Farm steps</th></tr></thead><tbody>";
    list.forEach(function (row) {
      var info = detail[row.slug] || {};
      html += '<tr data-slug="' + esc(row.slug) + '"><td class="rank">#' + row.rank + "</td>" +
        '<td class="name">' + esc(row.name) + (info.watchlist ? '<span class="wl">WATCHLIST</span>' : "") + "</td>" +
        "<td>" + esc(info.category || "—") + "</td>" +
        "<td>" + esc((info.chains || []).slice(0, 2).join(", ")) + "</td>" +
        '<td class="num">' + fmtMoneyShort(info.tvl_usd || 0) + "</td>" +
        '<td class="num">' + fmtPct(info.change_7d) + "</td>" +
        '<td class="money">' + fmtMoneyShort(moneyOf(row)) + "</td>" +
        '<td class="num">' + row.farm_steps.length + "</td></tr>";
    });
    html += "</tbody></table>";
    view.innerHTML = html;
    var trs = view.querySelectorAll("tbody tr");
    for (var i = 0; i < trs.length; i++) {
      trs[i].addEventListener("click", function () {
        location.hash = "#p/" + this.getAttribute("data-slug");
      });
    }
  }

  function renderDetail(slug) {
    var row = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].slug === slug) { row = rows[i]; break; }
    }
    if (!row) { location.hash = ""; return; }
    var info = detail[row.slug] || {};
    var model = info.model || {};
    count.textContent = "Protocol detail";
    var steps = row.farm_steps.map(function (step) { return "<li>" + esc(step) + "</li>"; }).join("");
    view.innerHTML =
      '<div class="detail"><button class="back" id="back">&larr; Back to the board</button>' +
      "<h2>#" + row.rank + " " + esc(row.name) + (info.watchlist ? ' <span class="badge">WATCHLIST</span>' : "") + "</h2>" +
      '<p class="sub">' + esc(info.category || "Uncategorised") + " &middot; " + esc((info.chains || []).join(", ")) +
      (info.listed_at ? " &middot; tracked since " + esc(info.listed_at) : "") + "</p>" +
      '<div class="big-label">Implied launch value</div><div class="big">' + fmtMoneyFull(moneyOf(row)) + "</div>" +
      '<div class="kv">' +
      '<div><div class="k">TVL</div><div class="v">' + fmtMoneyShort(info.tvl_usd || 0) + "</div></div>" +
      '<div><div class="k">7-day change</div><div class="v">' + fmtPct(info.change_7d) + "</div></div>" +
      '<div><div class="k">Chains</div><div class="v">' + (info.chains || []).length + "</div></div>" +
      '<div><div class="k">Farm steps</div><div class="v">' + row.farm_steps.length + "</div></div></div>" +
      '<p class="model">How the value is worked out: TVL ' + fmtMoneyShort(info.tvl_usd || 0) +
      " &times; category multiple <b>" + (model.multiple || 0).toFixed(2) + "&times;</b>" +
      " &times; growth <b>" + (model.growth || 0).toFixed(2) + "&times;</b>" +
      " &times; breadth <b>" + (model.breadth || 0).toFixed(2) + "&times;</b>" +
      " &times; age <b>" + (model.age || 0).toFixed(2) + "&times;</b> = <b>" + fmtMoneyShort(moneyOf(row)) + "</b>.</p>" +
      "<h3>How to farm it</h3><ol class=\"steps\">" + steps + "</ol>" +
      '<p class="warn">This protocol records no token in the snapshot. That is what the record says &mdash; never a promise that it has none, or that it will issue one.</p></div>';
    document.getElementById("back").addEventListener("click", function () { location.hash = ""; });
  }

  // The chips only change when the active category changes; rebuilding them
  // on every keystroke would throw away their state for nothing.
  var lastChipCategory = null;
  function render() {
    var filter = currentFilter();
    var active = filter.category || "All";
    if (active !== lastChipCategory) {
      renderChips(active);
      lastChipCategory = active;
    }
    if (filter.view === "detail") {
      renderDetail(filter.slug);
    } else {
      renderBoard(filter);
    }
  }

  document.getElementById("search").addEventListener("input", render);
  document.getElementById("chain-filter").addEventListener("change", render);
  document.getElementById("watchlist-only").addEventListener("change", function () {
    location.hash = this.checked ? "#f/watchlist" : "";
    render();
  });
  window.addEventListener("hashchange", render);

  renderStats();
  renderSpotlight();
  renderChainOptions();
  render();
})();
