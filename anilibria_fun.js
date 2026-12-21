(function () {
  'use strict';

  if (typeof window !== 'undefined' && window.plugin_anilibria_fun_ready) {
    return;
  }
  if (typeof window !== 'undefined') {
    window.plugin_anilibria_fun_ready = true;
  }

  var PLUGIN_ID = 'anilibria_fun';
  var PLUGIN_NAME = 'AniLibria.fun';
  var PLUGIN_VERSION = '1.0.0';
  var STORAGE_QUALITY_KEY = 'anilibria_fun_quality';

  // anilibria.fun uses AniLiberty API v1 (anilibria.top) for catalog, posters, and HLS streams.
  // anilibria.top / aniliberty.top provide full CORS support for browser & TV WebView environments.
  var API_HOSTS = [
    'https://anilibria.top',
    'https://aniliberty.top'
  ];

  var QUALITY_ORDER = ['1080p', '720p', '480p'];

  var ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M4 5.5C4 4.67157 4.67157 4 5.5 4H18.5C19.3284 4 20 4.67157 20 5.5V18.5C20 19.3284 19.3284 20 18.5 20H5.5C4.67157 20 4 19.3284 4 18.5V5.5Z" stroke="currentColor" stroke-width="1.8"/>' +
    '<path d="M10 8.5L16 12L10 15.5V8.5Z" fill="currentColor"/>' +
    '</svg>';

  // ---------------------------------------------------------------------------
  // Pure helpers (shared between plugin runtime and automated tests)
  // ---------------------------------------------------------------------------

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-z0-9а-я]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function buildPosterUrl(poster, host) {
    var base = host || API_HOSTS[0];
    if (!poster) return '';
    var path = '';
    if (typeof poster === 'string') {
      path = poster;
    } else {
      if (poster.optimized && (poster.optimized.preview || poster.optimized.src || poster.optimized.thumbnail)) {
        path = poster.optimized.preview || poster.optimized.src || poster.optimized.thumbnail;
      } else {
        path = poster.preview || poster.src || poster.thumbnail || '';
      }
    }
    if (!path) return '';
    if (path.indexOf('http://') === 0 || path.indexOf('https://') === 0) {
      return path;
    }
    if (path.charAt(0) !== '/') {
      path = '/' + path;
    }
    return base + path;
  }

  function getReleaseTitle(item) {
    if (!item) return '';
    if (item.name && typeof item.name === 'object') {
      return item.name.main || item.name.english || item.name.alternative || '';
    }
    return item.title || item.name || '';
  }

  function getReleaseOriginalTitle(item) {
    if (!item) return '';
    if (item.name && typeof item.name === 'object') {
      return item.name.english || item.name.alternative || '';
    }
    return item.original || '';
  }

  function buildCatalogUrl(host, page, limit) {
    var p = page && page > 0 ? page : 1;
    var l = limit && limit > 0 ? limit : 20;
    return host + '/api/v1/anime/catalog/releases?page=' + encodeURIComponent(p) +
      '&limit=' + encodeURIComponent(l) +
      '&f%5Bsorting%5D=FRESH_AT_DESC';
  }

  function buildSearchUrl(host, query) {
    return host + '/api/v1/app/search/releases?query=' + encodeURIComponent(query || '');
  }

  function buildReleaseUrl(host, id) {
    return host + '/api/v1/anime/releases/' + encodeURIComponent(id);
  }

  function parseCatalogResponse(json, host) {
    var list = [];
    var page = 1;
    var totalPages = 1;
    var total = 0;

    if (json && Object.prototype.toString.call(json.data) === '[object Array]') {
      list = json.data;
      if (json.meta && json.meta.pagination) {
        page = parseInt(json.meta.pagination.current_page, 10) || 1;
        totalPages = parseInt(json.meta.pagination.total_pages, 10) || 1;
        total = parseInt(json.meta.pagination.total, 10) || list.length;
      }
    } else if (Object.prototype.toString.call(json) === '[object Array]') {
      list = json;
      total = list.length;
    }

    var items = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.id) continue;
      items.push({
        id: r.id,
        alias: r.alias || '',
        title: getReleaseTitle(r),
        original: getReleaseOriginalTitle(r),
        year: r.year || '',
        type: r.type && r.type.description ? r.type.description : (r.type && r.type.value ? r.type.value : ''),
        episodes_total: r.episodes_total || '',
        is_ongoing: !!r.is_ongoing,
        poster: buildPosterUrl(r.poster, host)
      });
    }

    return {
      items: items,
      page: page,
      total_pages: totalPages,
      total: total
    };
  }

  function extractEpisodeQualities(ep) {
    var q = {};
    if (!ep) return q;
    if (ep.hls_1080) q['1080p'] = ep.hls_1080;
    if (ep.hls_720) q['720p'] = ep.hls_720;
    if (ep.hls_480) q['480p'] = ep.hls_480;
    return q;
  }

  function pickQualityUrl(qualities, preferred) {
    if (!qualities) return '';
    if (preferred && qualities[preferred]) {
      return qualities[preferred];
    }
    for (var i = 0; i < QUALITY_ORDER.length; i++) {
      if (qualities[QUALITY_ORDER[i]]) {
        return qualities[QUALITY_ORDER[i]];
      }
    }
    for (var k in qualities) {
      if (Object.prototype.hasOwnProperty.call(qualities, k) && qualities[k]) {
        return qualities[k];
      }
    }
    return '';
  }

  function listQualityLabels(qualities) {
    var labels = [];
    for (var i = 0; i < QUALITY_ORDER.length; i++) {
      if (qualities && qualities[QUALITY_ORDER[i]]) {
        labels.push(QUALITY_ORDER[i]);
      }
    }
    return labels;
  }

  function parseReleaseResponse(json, host) {
    if (!json || !json.id) return null;

    var genres = [];
    if (json.genres && Object.prototype.toString.call(json.genres) === '[object Array]') {
      for (var g = 0; g < json.genres.length; g++) {
        if (json.genres[g] && json.genres[g].name) {
          genres.push(json.genres[g].name);
        }
      }
    }

    var rawEpisodes = json.episodes && Object.prototype.toString.call(json.episodes) === '[object Array]'
      ? json.episodes.slice()
      : [];

    rawEpisodes.sort(function (a, b) {
      var ao = a && typeof a.ordinal === 'number' ? a.ordinal : (a && a.sort_order ? a.sort_order : 0);
      var bo = b && typeof b.ordinal === 'number' ? b.ordinal : (b && b.sort_order ? b.sort_order : 0);
      return ao - bo;
    });

    var episodes = [];
    for (var i = 0; i < rawEpisodes.length; i++) {
      var ep = rawEpisodes[i];
      if (!ep) continue;
      var qualities = extractEpisodeQualities(ep);
      var labels = listQualityLabels(qualities);
      if (!labels.length) continue;

      var num = ep.ordinal !== undefined && ep.ordinal !== null ? ep.ordinal : (i + 1);
      episodes.push({
        id: ep.id || String(json.id) + '_' + String(num),
        ordinal: num,
        name: ep.name || '',
        duration: ep.duration || 0,
        qualities: qualities,
        quality_labels: labels
      });
    }

    return {
      id: json.id,
      alias: json.alias || '',
      title: getReleaseTitle(json),
      original: getReleaseOriginalTitle(json),
      year: json.year || '',
      type: json.type && json.type.description ? json.type.description : '',
      is_ongoing: !!json.is_ongoing,
      episodes_total: json.episodes_total || '',
      description: json.description || '',
      poster: buildPosterUrl(json.poster, host),
      genres: genres,
      episodes: episodes
    };
  }

  function rankSearchMatches(items, movie) {
    if (!items || !items.length) return [];
    if (!movie) return items.slice();

    var targets = [];
    var t1 = normalizeText(movie.title || movie.name || '');
    var t2 = normalizeText(movie.original_title || movie.original_name || '');
    if (t1) targets.push(t1);
    if (t2 && t2 !== t1) targets.push(t2);

    var movieYear = 0;
    var dateStr = movie.release_date || movie.first_air_date || '';
    if (dateStr && String(dateStr).length >= 4) {
      movieYear = parseInt(String(dateStr).slice(0, 4), 10) || 0;
    }

    var scored = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var score = 0;
      var nTitle = normalizeText(it.title);
      var nOrig = normalizeText(it.original);

      for (var t = 0; t < targets.length; t++) {
        var q = targets[t];
        if (!q) continue;
        if (nTitle === q || nOrig === q) {
          score += 100;
        } else if (nTitle.indexOf(q) === 0 || nOrig.indexOf(q) === 0) {
          score += 60;
        } else if (nTitle.indexOf(q) !== -1 || nOrig.indexOf(q) !== -1) {
          score += 35;
        } else if (q.indexOf(nTitle) !== -1 && nTitle.length >= 4) {
          score += 25;
        }
      }

      if (movieYear && it.year) {
        var diff = Math.abs(parseInt(it.year, 10) - movieYear);
        if (diff === 0) score += 25;
        else if (diff === 1) score += 10;
      }

      scored.push({ item: it, score: score, idx: i });
    }

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    });

    var out = [];
    for (var j = 0; j < scored.length; j++) {
      out.push(scored[j].item);
    }
    return out;
  }

  function formatDuration(sec) {
    var s = parseInt(sec, 10);
    if (!s || s <= 0) return '';
    var mins = Math.round(s / 60);
    return mins + ' мин.';
  }

  // Export helpers for Node verification scripts without touching Lampa runtime
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      API_HOSTS: API_HOSTS,
      QUALITY_ORDER: QUALITY_ORDER,
      buildCatalogUrl: buildCatalogUrl,
      buildSearchUrl: buildSearchUrl,
      buildReleaseUrl: buildReleaseUrl,
      buildPosterUrl: buildPosterUrl,
      parseCatalogResponse: parseCatalogResponse,
      parseReleaseResponse: parseReleaseResponse,
      extractEpisodeQualities: extractEpisodeQualities,
      pickQualityUrl: pickQualityUrl,
      listQualityLabels: listQualityLabels,
      rankSearchMatches: rankSearchMatches
    };
    if (typeof window === 'undefined' || typeof Lampa === 'undefined') {
      return;
    }
  }

  // ---------------------------------------------------------------------------
  // Lampa runtime integration
  // ---------------------------------------------------------------------------

  function getPreferredQuality() {
    if (typeof Lampa !== 'undefined' && Lampa.Storage) {
      return Lampa.Storage.get(STORAGE_QUALITY_KEY, '1080p') || '1080p';
    }
    return '1080p';
  }

  function setPreferredQuality(q) {
    if (typeof Lampa !== 'undefined' && Lampa.Storage) {
      Lampa.Storage.set(STORAGE_QUALITY_KEY, q);
    }
  }

  function requestWithFallback(network, buildUrlFn, onSuccess, onError) {
    var hostIndex = 0;

    function tryNext() {
      if (hostIndex >= API_HOSTS.length) {
        if (onError) onError('Не удалось подключиться к AniLibria.fun API');
        return;
      }
      var host = API_HOSTS[hostIndex];
      var url = buildUrlFn(host);
      hostIndex++;

      network.silent(
        url,
        function (data) {
          if (onSuccess) onSuccess(data, host);
        },
        function () {
          tryNext();
        }
      );
    }

    tryNext();
  }

  function injectStyles() {
    if (document.getElementById('anilibria-fun-style')) return;

    var css =
      '.albf-wrap { padding: 1.2em 1.5em 2.5em 1.5em; }' +
      '.albf-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75em; margin-bottom: 1.2em; }' +
      '.albf-btn { padding: 0.65em 1.15em; border-radius: 0.45em; background: rgba(255,255,255,0.1); color: #fff; font-size: 1.05em; cursor: pointer; transition: background 0.15s, transform 0.15s; }' +
      '.albf-btn.focus, .albf-btn:hover { background: #fff; color: #111; transform: scale(1.03); }' +
      '.albf-status { margin-left: auto; font-size: 0.95em; opacity: 0.72; }' +
      '.albf-grid { display: flex; flex-wrap: wrap; margin: -0.55em; }' +
      '.albf-card { width: 16.666%; padding: 0.55em; box-sizing: border-box; cursor: pointer; }' +
      '@media (max-width: 1200px) { .albf-card { width: 20%; } }' +
      '@media (max-width: 900px) { .albf-card { width: 25%; } }' +
      '@media (max-width: 600px) { .albf-card { width: 33.333%; } }' +
      '.albf-card-inner { position: relative; border-radius: 0.55em; overflow: hidden; background: rgba(255,255,255,0.06); transition: transform 0.15s, box-shadow 0.15s; }' +
      '.albf-card.focus .albf-card-inner { transform: scale(1.04); box-shadow: 0 0 0 0.22em #fff; }' +
      '.albf-poster-box { position: relative; padding-bottom: 142%; background: rgba(255,255,255,0.05); }' +
      '.albf-poster-box img { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover; display: block; }' +
      '.albf-badge { position: absolute; top: 0.45em; right: 0.45em; padding: 0.2em 0.45em; border-radius: 0.3em; background: rgba(0,0,0,0.75); color: #fff; font-size: 0.75em; font-weight: 600; }' +
      '.albf-badge-left { left: 0.45em; right: auto; background: rgba(220, 48, 48, 0.88); }' +
      '.albf-card-meta { padding: 0.55em 0.6em 0.65em 0.6em; }' +
      '.albf-card-title { font-size: 0.95em; font-weight: 600; line-height: 1.25; max-height: 2.5em; overflow: hidden; }' +
      '.albf-card-sub { margin-top: 0.3em; font-size: 0.8em; opacity: 0.65; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '.albf-more-wrap { margin-top: 1.5em; display: flex; justify-content: center; }' +
      '.albf-empty { padding: 2.5em 1em; text-align: center; opacity: 0.75; font-size: 1.15em; }' +
      '.albf-header { display: flex; gap: 1.4em; margin-bottom: 1.4em; align-items: flex-start; }' +
      '.albf-header-poster { width: 11em; min-width: 11em; border-radius: 0.55em; overflow: hidden; background: rgba(255,255,255,0.06); }' +
      '.albf-header-poster img { width: 100%; display: block; }' +
      '.albf-header-info { flex: 1; min-width: 0; }' +
      '.albf-header-title { font-size: 1.7em; font-weight: 700; line-height: 1.2; }' +
      '.albf-header-orig { font-size: 1em; opacity: 0.65; margin-top: 0.25em; }' +
      '.albf-header-tags { display: flex; flex-wrap: wrap; gap: 0.5em; margin-top: 0.75em; }' +
      '.albf-tag { padding: 0.25em 0.6em; border-radius: 0.3em; background: rgba(255,255,255,0.1); font-size: 0.85em; }' +
      '.albf-header-desc { margin-top: 0.85em; font-size: 0.95em; line-height: 1.45; opacity: 0.82; max-height: 6em; overflow: hidden; }' +
      '.albf-episodes { display: flex; flex-direction: column; gap: 0.55em; }' +
      '.albf-ep { padding: 0.9em 1.1em; border-radius: 0.5em; background: rgba(255,255,255,0.08); cursor: pointer; transition: background 0.15s, transform 0.12s; }' +
      '.albf-ep.focus, .albf-ep:hover { background: #fff; color: #111; transform: scale(1.01); }' +
      '.albf-ep-top { display: flex; align-items: center; justify-content: space-between; gap: 1em; }' +
      '.albf-ep-title { font-size: 1.05em; font-weight: 600; }' +
      '.albf-ep-right { display: flex; align-items: center; gap: 0.6em; font-size: 0.85em; opacity: 0.8; white-space: nowrap; }' +
      '.albf-ep-timeline { margin-top: 0.55em; }';

    var style = document.createElement('style');
    style.id = 'anilibria-fun-style';
    style.type = 'text/css';
    style.appendChild(document.createTextNode(css));
    document.head.appendChild(style);
  }

  function openQualityPicker(onPicked) {
    var current = getPreferredQuality();
    var items = [];
    for (var i = 0; i < QUALITY_ORDER.length; i++) {
      var q = QUALITY_ORDER[i];
      items.push({
        title: q,
        quality: q,
        selected: q === current
      });
    }

    Lampa.Select.show({
      title: 'Качество по умолчанию',
      items: items,
      onSelect: function (item) {
        setPreferredQuality(item.quality);
        Lampa.Noty.show('Качество: ' + item.quality);
        if (onPicked) onPicked(item.quality);
      },
      onBack: function () {
        Lampa.Controller.toggle('content');
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Component 1: Catalog & Search
  // ---------------------------------------------------------------------------

  function CatalogComponent(object) {
    var network = new Lampa.Reguest();
    var scroll = new Lampa.Scroll({ mask: true, over: true });
    var wrap = $('<div class="albf-wrap"></div>');
    var bar = $('<div class="albf-bar"></div>');
    var grid = $('<div class="albf-grid"></div>');
    var moreWrap = $('<div class="albf-more-wrap"></div>');
    var emptyBox = $('<div class="albf-empty" style="display:none;"></div>');

    var lastFocused = null;
    var currentPage = 1;
    var totalPages = 1;
    var searchQuery = object.search || '';
    var loading = false;
    var destroyed = false;

    wrap.append(bar);
    wrap.append(grid);
    wrap.append(moreWrap);
    wrap.append(emptyBox);
    scroll.append(wrap);

    function setFocusCollection() {
      if (destroyed) return;
      Lampa.Controller.collectionSet(scroll.render());
      if (lastFocused && $.contains(document.body, lastFocused)) {
        Lampa.Controller.collectionFocus(lastFocused, scroll.render());
      } else {
        Lampa.Controller.collectionFocus(false, scroll.render());
      }
    }

    function renderBar() {
      bar.empty();

      var searchBtn = $('<div class="albf-btn selector">Поиск</div>');
      searchBtn.on('hover:enter', function () {
        Lampa.Input.edit(
          {
            title: 'Поиск аниме на AniLibria.fun',
            value: searchQuery,
            free: true,
            nosave: true
          },
          function (value) {
            var q = (value || '').trim();
            if (!q) {
              Lampa.Controller.toggle('content');
              return;
            }
            searchQuery = q;
            loadSearch(q);
          }
        );
      });
      bar.append(searchBtn);

      if (searchQuery) {
        var resetBtn = $('<div class="albf-btn selector">Свежие релизы</div>');
        resetBtn.on('hover:enter', function () {
          searchQuery = '';
          loadCatalog(1, false);
        });
        bar.append(resetBtn);
      }

      var qualBtn = $('<div class="albf-btn selector">Качество: ' + escapeHtml(getPreferredQuality()) + '</div>');
      qualBtn.on('hover:enter', function () {
        openQualityPicker(function () {
          renderBar();
          Lampa.Controller.toggle('content');
        });
      });
      bar.append(qualBtn);

      var statusText = searchQuery
        ? 'Поиск: «' + searchQuery + '»'
        : 'Свежие релизы • стр. ' + currentPage + ' / ' + totalPages;
      bar.append($('<div class="albf-status">' + escapeHtml(statusText) + '</div>'));
    }

    function appendCards(items) {
      for (var i = 0; i < items.length; i++) {
        (function (item) {
          var badgeRight = item.year ? '<div class="albf-badge">' + escapeHtml(item.year) + '</div>' : '';
          var badgeLeft = item.is_ongoing
            ? '<div class="albf-badge albf-badge-left">Онгоинг</div>'
            : (item.type ? '<div class="albf-badge albf-badge-left">' + escapeHtml(item.type) + '</div>' : '');

          var subParts = [];
          if (item.original) subParts.push(item.original);
          if (item.episodes_total) subParts.push(item.episodes_total + ' эп.');

          var card = $(
            '<div class="albf-card selector">' +
              '<div class="albf-card-inner">' +
                '<div class="albf-poster-box">' +
                  (item.poster ? '<img src="' + escapeHtml(item.poster) + '" alt="" />' : '') +
                  badgeLeft +
                  badgeRight +
                '</div>' +
                '<div class="albf-card-meta">' +
                  '<div class="albf-card-title">' + escapeHtml(item.title) + '</div>' +
                  '<div class="albf-card-sub">' + escapeHtml(subParts.join(' • ')) + '</div>' +
                '</div>' +
              '</div>' +
            '</div>'
          );

          card.on('hover:focus', function (e) {
            lastFocused = e.target;
            scroll.update(card, true);
          });

          card.on('hover:enter', function () {
            Lampa.Activity.push({
              url: '',
              title: item.title || PLUGIN_NAME,
              component: 'anilibria_fun_release',
              release_id: item.id,
              release_preview: item,
              page: 1
            });
          });

          grid.append(card);
        })(items[i]);
      }
    }

    function renderMoreButton() {
      moreWrap.empty();
      if (searchQuery || currentPage >= totalPages) return;

      var moreBtn = $('<div class="albf-btn selector">Загрузить ещё (стр. ' + (currentPage + 1) + ')</div>');
      moreBtn.on('hover:focus', function (e) {
        lastFocused = e.target;
        scroll.update(moreBtn, true);
      });
      moreBtn.on('hover:enter', function () {
        loadCatalog(currentPage + 1, true);
      });
      moreWrap.append(moreBtn);
    }

    function loadCatalog(page, append) {
      if (loading || destroyed) return;
      loading = true;
      emptyBox.hide();

      if (!append) {
        grid.empty();
        moreWrap.empty();
        lastFocused = null;
        thisActivityLoading(true);
      } else {
        Lampa.Noty.show('Загрузка страницы ' + page + '...');
      }

      requestWithFallback(
        network,
        function (host) {
          return buildCatalogUrl(host, page, 24);
        },
        function (json, host) {
          loading = false;
          thisActivityLoading(false);
          if (destroyed) return;

          var parsed = parseCatalogResponse(json, host);
          currentPage = parsed.page;
          totalPages = parsed.total_pages;

          renderBar();

          if (!parsed.items.length && !append) {
            emptyBox.text('Релизы не найдены.').show();
          } else {
            appendCards(parsed.items);
          }

          renderMoreButton();
          setFocusCollection();
          Lampa.Controller.toggle('content');
        },
        function (errMsg) {
          loading = false;
          thisActivityLoading(false);
          if (destroyed) return;
          renderBar();
          Lampa.Noty.show(errMsg || 'Ошибка загрузки каталога AniLibria.fun');
          if (!append) {
            emptyBox.text('Не удалось загрузить каталог. Проверьте подключение к интернету.').show();
          }
          setFocusCollection();
          Lampa.Controller.toggle('content');
        }
      );
    }

    function loadSearch(query) {
      if (loading || destroyed) return;
      loading = true;
      grid.empty();
      moreWrap.empty();
      emptyBox.hide();
      lastFocused = null;
      thisActivityLoading(true);

      requestWithFallback(
        network,
        function (host) {
          return buildSearchUrl(host, query);
        },
        function (json, host) {
          loading = false;
          thisActivityLoading(false);
          if (destroyed) return;

          var parsed = parseCatalogResponse(json, host);
          renderBar();

          if (!parsed.items.length) {
            emptyBox.text('По запросу «' + query + '» ничего не найдено.').show();
          } else {
            appendCards(parsed.items);
          }

          setFocusCollection();
          Lampa.Controller.toggle('content');
        },
        function (errMsg) {
          loading = false;
          thisActivityLoading(false);
          if (destroyed) return;
          renderBar();
          Lampa.Noty.show(errMsg || 'Ошибка поиска на AniLibria.fun');
          emptyBox.text('Ошибка при выполнении поиска.').show();
          setFocusCollection();
          Lampa.Controller.toggle('content');
        }
      );
    }

    var self = this;
    function thisActivityLoading(state) {
      if (self.activity && typeof self.activity.loader === 'function') {
        self.activity.loader(state);
      }
    }

    this.create = function () {
      thisActivityLoading(true);
      if (searchQuery) {
        loadSearch(searchQuery);
      } else {
        loadCatalog(1, false);
      }
      return this.render();
    };

    this.start = function () {
      Lampa.Controller.add('content', {
        toggle: function () {
          setFocusCollection();
        },
        left: function () {
          if (Navigator.canmove('left')) Navigator.move('left');
          else Lampa.Controller.toggle('menu');
        },
        right: function () {
          Navigator.move('right');
        },
        up: function () {
          if (Navigator.canmove('up')) Navigator.move('up');
          else Lampa.Controller.toggle('head');
        },
        down: function () {
          Navigator.move('down');
        },
        back: function () {
          Lampa.Activity.backward();
        }
      });

      Lampa.Controller.toggle('content');
    };

    this.pause = function () {};
    this.stop = function () {};

    this.render = function () {
      return scroll.render();
    };

    this.destroy = function () {
      destroyed = true;
      network.clear();
      scroll.destroy();
      wrap.remove();
    };
  }

  // ---------------------------------------------------------------------------
  // Component 2: Release & Episodes Player
  // ---------------------------------------------------------------------------

  function ReleaseComponent(object) {
    var network = new Lampa.Reguest();
    var scroll = new Lampa.Scroll({ mask: true, over: true });
    var wrap = $('<div class="albf-wrap"></div>');
    var headerBox = $('<div></div>');
    var barBox = $('<div class="albf-bar"></div>');
    var listBox = $('<div class="albf-episodes"></div>');
    var emptyBox = $('<div class="albf-empty" style="display:none;"></div>');

    var lastFocused = null;
    var currentRelease = null;
    var matchedReleases = [];
    var destroyed = false;

    wrap.append(headerBox);
    wrap.append(barBox);
    wrap.append(listBox);
    wrap.append(emptyBox);
    scroll.append(wrap);

    var self = this;
    function setLoader(state) {
      if (self.activity && typeof self.activity.loader === 'function') {
        self.activity.loader(state);
      }
    }

    function setFocusCollection() {
      if (destroyed) return;
      Lampa.Controller.collectionSet(scroll.render());
      if (lastFocused && $.contains(document.body, lastFocused)) {
        Lampa.Controller.collectionFocus(lastFocused, scroll.render());
      } else {
        Lampa.Controller.collectionFocus(false, scroll.render());
      }
    }

    function buildEpisodeTimeline(release, ep) {
      var hashKey = 'anilibria_fun_' + String(release.id) + '_ep_' + String(ep.ordinal);
      var hash = Lampa.Utils && typeof Lampa.Utils.hash === 'function'
        ? Lampa.Utils.hash(hashKey)
        : hashKey;
      return Lampa.Timeline && typeof Lampa.Timeline.view === 'function'
        ? Lampa.Timeline.view(hash)
        : { hash: hash, percent: 0, time: 0, duration: 0 };
    }

    function buildPlaylistItem(release, ep, forcedQuality) {
      var pref = forcedQuality || getPreferredQuality();
      var url = pickQualityUrl(ep.qualities, pref);
      var epLabel = 'Серия ' + ep.ordinal + (ep.name ? ' — ' + ep.name : '');
      var fullTitle = release.title + ' • ' + epLabel;

      return {
        title: fullTitle,
        url: url,
        quality: ep.qualities,
        timeline: buildEpisodeTimeline(release, ep)
      };
    }

    function playEpisode(release, epIndex, forcedQuality) {
      if (!release || !release.episodes || !release.episodes[epIndex]) {
        Lampa.Noty.show('Видеопоток для этой серии недоступен');
        return;
      }

      var playlist = [];
      for (var i = 0; i < release.episodes.length; i++) {
        playlist.push(buildPlaylistItem(release, release.episodes[i], i === epIndex ? forcedQuality : null));
      }

      var current = playlist[epIndex];
      if (!current || !current.url) {
        Lampa.Noty.show('Не найден доступный HLS-поток для серии');
        return;
      }

      Lampa.Player.play(current);
      Lampa.Player.playlist(playlist);
    }

    function openEpisodeQualitySelect(release, epIndex) {
      var ep = release.episodes[epIndex];
      if (!ep) return;
      var items = [];
      for (var i = 0; i < ep.quality_labels.length; i++) {
        var label = ep.quality_labels[i];
        items.push({
          title: label,
          quality: label,
          selected: label === getPreferredQuality()
        });
      }

      Lampa.Select.show({
        title: 'Серия ' + ep.ordinal + ' — выбор качества',
        items: items,
        onSelect: function (item) {
          setPreferredQuality(item.quality);
          playEpisode(release, epIndex, item.quality);
        },
        onBack: function () {
          Lampa.Controller.toggle('content');
        }
      });
    }

    function renderBar() {
      barBox.empty();

      var qualBtn = $('<div class="albf-btn selector">Качество: ' + escapeHtml(getPreferredQuality()) + '</div>');
      qualBtn.on('hover:focus', function (e) {
        lastFocused = e.target;
        scroll.update(qualBtn, true);
      });
      qualBtn.on('hover:enter', function () {
        openQualityPicker(function () {
          renderBar();
          Lampa.Controller.toggle('content');
        });
      });
      barBox.append(qualBtn);

      if (matchedReleases.length > 1) {
        var switchBtn = $('<div class="albf-btn selector">Другие совпадения (' + matchedReleases.length + ')</div>');
        switchBtn.on('hover:focus', function (e) {
          lastFocused = e.target;
          scroll.update(switchBtn, true);
        });
        switchBtn.on('hover:enter', function () {
          var selItems = [];
          for (var i = 0; i < matchedReleases.length; i++) {
            var m = matchedReleases[i];
            selItems.push({
              title: m.title + (m.year ? ' (' + m.year + ')' : ''),
              subtitle: m.original || '',
              release_id: m.id,
              selected: currentRelease && currentRelease.id === m.id
            });
          }
          Lampa.Select.show({
            title: 'Выберите релиз AniLibria.fun',
            items: selItems,
            onSelect: function (picked) {
              loadReleaseById(picked.release_id);
            },
            onBack: function () {
              Lampa.Controller.toggle('content');
            }
          });
        });
        barBox.append(switchBtn);
      }

      var manualSearchBtn = $('<div class="albf-btn selector">Поиск вручную</div>');
      manualSearchBtn.on('hover:focus', function (e) {
        lastFocused = e.target;
        scroll.update(manualSearchBtn, true);
      });
      manualSearchBtn.on('hover:enter', function () {
        var initial = currentRelease ? currentRelease.title : (object.movie ? (object.movie.title || object.movie.name || '') : '');
        Lampa.Input.edit(
          {
            title: 'Поиск на AniLibria.fun',
            value: initial,
            free: true,
            nosave: true
          },
          function (val) {
            var q = (val || '').trim();
            if (!q) {
              Lampa.Controller.toggle('content');
              return;
            }
            Lampa.Activity.push({
              url: '',
              title: 'Поиск: ' + q,
              component: 'anilibria_fun_catalog',
              search: q,
              page: 1
            });
          }
        );
      });
      barBox.append(manualSearchBtn);
    }

    function renderRelease(release) {
      currentRelease = release;
      headerBox.empty();
      listBox.empty();
      emptyBox.hide();
      lastFocused = null;

      var tagsHtml = '';
      if (release.year) tagsHtml += '<span class="albf-tag">' + escapeHtml(release.year) + '</span>';
      if (release.type) tagsHtml += '<span class="albf-tag">' + escapeHtml(release.type) + '</span>';
      if (release.is_ongoing) tagsHtml += '<span class="albf-tag">Онгоинг</span>';
      if (release.episodes.length) {
        var epCount = release.episodes.length + (release.episodes_total ? ' / ' + release.episodes_total : '') + ' эп.';
        tagsHtml += '<span class="albf-tag">' + escapeHtml(epCount) + '</span>';
      }
      for (var g = 0; g < release.genres.length && g < 5; g++) {
        tagsHtml += '<span class="albf-tag">' + escapeHtml(release.genres[g]) + '</span>';
      }

      var header = $(
        '<div class="albf-header">' +
          (release.poster
            ? '<div class="albf-header-poster"><img src="' + escapeHtml(release.poster) + '" alt="" /></div>'
            : '') +
          '<div class="albf-header-info">' +
            '<div class="albf-header-title">' + escapeHtml(release.title) + '</div>' +
            (release.original ? '<div class="albf-header-orig">' + escapeHtml(release.original) + '</div>' : '') +
            '<div class="albf-header-tags">' + tagsHtml + '</div>' +
            (release.description ? '<div class="albf-header-desc">' + escapeHtml(release.description) + '</div>' : '') +
          '</div>' +
        '</div>'
      );
      headerBox.append(header);

      renderBar();

      if (!release.episodes.length) {
        emptyBox.text('Серии для этого релиза пока недоступны.').show();
        setFocusCollection();
        Lampa.Controller.toggle('content');
        return;
      }

      for (var i = 0; i < release.episodes.length; i++) {
        (function (ep, idx) {
          var epTitle = 'Серия ' + ep.ordinal + (ep.name ? ' — ' + ep.name : '');
          var dur = formatDuration(ep.duration);
          var rightParts = [];
          if (dur) rightParts.push(dur);
          rightParts.push(ep.quality_labels.join(' / '));

          var timeline = buildEpisodeTimeline(release, ep);
          var epEl = $(
            '<div class="albf-ep selector">' +
              '<div class="albf-ep-top">' +
                '<div class="albf-ep-title">' + escapeHtml(epTitle) + '</div>' +
                '<div class="albf-ep-right">' + escapeHtml(rightParts.join(' • ')) + '</div>' +
              '</div>' +
            '</div>'
          );

          if (Lampa.Timeline && typeof Lampa.Timeline.render === 'function') {
            var tlWrap = $('<div class="albf-ep-timeline"></div>');
            tlWrap.append(Lampa.Timeline.render(timeline));
            epEl.append(tlWrap);
          }

          epEl.on('hover:focus', function (e) {
            lastFocused = e.target;
            scroll.update(epEl, true);
          });

          epEl.on('hover:enter', function () {
            playEpisode(release, idx, null);
          });

          epEl.on('hover:long', function () {
            openEpisodeQualitySelect(release, idx);
          });

          listBox.append(epEl);
        })(release.episodes[i], i);
      }

      setFocusCollection();
      Lampa.Controller.toggle('content');
    }

    function loadReleaseById(id) {
      if (destroyed) return;
      setLoader(true);
      emptyBox.hide();

      requestWithFallback(
        network,
        function (host) {
          return buildReleaseUrl(host, id);
        },
        function (json, host) {
          setLoader(false);
          if (destroyed) return;

          var parsed = parseReleaseResponse(json, host);
          if (!parsed) {
            Lampa.Noty.show('Не удалось разобрать данные релиза');
            emptyBox.text('Релиз не найден.').show();
            renderBar();
            setFocusCollection();
            Lampa.Controller.toggle('content');
            return;
          }

          renderRelease(parsed);
        },
        function (errMsg) {
          setLoader(false);
          if (destroyed) return;
          Lampa.Noty.show(errMsg || 'Ошибка загрузки релиза');
          emptyBox.text('Не удалось загрузить данные релиза.').show();
          renderBar();
          setFocusCollection();
          Lampa.Controller.toggle('content');
        }
      );
    }

    function searchByMovie(movie) {
      var queries = [];
      if (movie.title) queries.push(movie.title);
      if (movie.name && queries.indexOf(movie.name) === -1) queries.push(movie.name);
      if (movie.original_title && queries.indexOf(movie.original_title) === -1) queries.push(movie.original_title);
      if (movie.original_name && queries.indexOf(movie.original_name) === -1) queries.push(movie.original_name);

      if (!queries.length) {
        setLoader(false);
        emptyBox.text('Нет названия для поиска на AniLibria.fun.').show();
        renderBar();
        setFocusCollection();
        Lampa.Controller.toggle('content');
        return;
      }

      var qIdx = 0;

      function tryQuery() {
        if (destroyed) return;
        if (qIdx >= queries.length) {
          setLoader(false);
          Lampa.Noty.show('Аниме не найдено на AniLibria.fun');
          emptyBox.text('По названию «' + queries[0] + '» ничего не найдено. Попробуйте «Поиск вручную».').show();
          renderBar();
          setFocusCollection();
          Lampa.Controller.toggle('content');
          return;
        }

        var q = queries[qIdx];
        qIdx++;

        requestWithFallback(
          network,
          function (host) {
            return buildSearchUrl(host, q);
          },
          function (json, host) {
            if (destroyed) return;
            var parsed = parseCatalogResponse(json, host);
            if (parsed.items.length) {
              matchedReleases = rankSearchMatches(parsed.items, movie);
              loadReleaseById(matchedReleases[0].id);
            } else {
              tryQuery();
            }
          },
          function () {
            tryQuery();
          }
        );
      }

      setLoader(true);
      tryQuery();
    }

    this.create = function () {
      if (object.release_id) {
        loadReleaseById(object.release_id);
      } else if (object.movie) {
        searchByMovie(object.movie);
      } else {
        emptyBox.text('Не указан релиз для просмотра.').show();
        renderBar();
      }
      return this.render();
    };

    this.start = function () {
      Lampa.Controller.add('content', {
        toggle: function () {
          setFocusCollection();
        },
        left: function () {
          if (Navigator.canmove('left')) Navigator.move('left');
          else Lampa.Controller.toggle('menu');
        },
        right: function () {
          Navigator.move('right');
        },
        up: function () {
          if (Navigator.canmove('up')) Navigator.move('up');
          else Lampa.Controller.toggle('head');
        },
        down: function () {
          Navigator.move('down');
        },
        back: function () {
          Lampa.Activity.backward();
        }
      });

      Lampa.Controller.toggle('content');
    };

    this.pause = function () {};
    this.stop = function () {};

    this.render = function () {
      return scroll.render();
    };

    this.destroy = function () {
      destroyed = true;
      network.clear();
      scroll.destroy();
      wrap.remove();
    };
  }

  // ---------------------------------------------------------------------------
  // Registration: Manifest, Components, Menu Item, Full Card Button
  // ---------------------------------------------------------------------------

  function registerManifest() {
    if (!Lampa.Manifest) return;
    var manifest = {
      type: 'video',
      version: PLUGIN_VERSION,
      name: PLUGIN_NAME,
      description: 'Просмотр аниме с anilibria.fun (AniLibria / AniLiberty HLS 1080p/720p/480p)',
      component: 'anilibria_fun_catalog'
    };

    if (Object.prototype.toString.call(Lampa.Manifest.plugins) === '[object Array]') {
      Lampa.Manifest.plugins.push(manifest);
    } else if (Lampa.Manifest.plugins && typeof Lampa.Manifest.plugins === 'object') {
      Lampa.Manifest.plugins = [Lampa.Manifest.plugins, manifest];
    } else {
      Lampa.Manifest.plugins = manifest;
    }
  }

  function addSidebarMenuItem() {
    var menuList = $('.menu .menu__list').eq(0);
    if (!menuList.length) return;
    if (menuList.find('.menu__item[data-action="' + PLUGIN_ID + '"]').length) return;

    var item = $(
      '<li class="menu__item selector" data-action="' + PLUGIN_ID + '">' +
        '<div class="menu__ico">' + ICON_SVG + '</div>' +
        '<div class="menu__text">' + PLUGIN_NAME + '</div>' +
      '</li>'
    );

    item.on('hover:enter', function () {
      Lampa.Activity.push({
        url: '',
        title: PLUGIN_NAME,
        component: 'anilibria_fun_catalog',
        page: 1
      });
    });

    menuList.append(item);
  }

  function bindFullCardButton() {
    Lampa.Listener.follow('full', function (e) {
      if (e.type !== 'complite') return;
      if (!e.data || !e.data.movie) return;

      var render = e.object && e.object.activity && typeof e.object.activity.render === 'function'
        ? e.object.activity.render()
        : null;
      if (!render || !render.length) return;

      if (render.find('.view--' + PLUGIN_ID).length) return;

      var container = render.find('.full-start-new__buttons');
      if (!container.length) {
        container = render.find('.full-start__buttons');
      }
      if (!container.length) return;

      var btn = $(
        '<div class="full-start__button selector view--' + PLUGIN_ID + '" data-subtitle="' + PLUGIN_NAME + '">' +
          ICON_SVG +
          '<span>' + PLUGIN_NAME + '</span>' +
        '</div>'
      );

      btn.on('hover:enter', function () {
        Lampa.Activity.push({
          url: '',
          title: PLUGIN_NAME,
          component: 'anilibria_fun_release',
          movie: e.data.movie,
          page: 1
        });
      });

      container.append(btn);
    });
  }

  function startPlugin() {
    injectStyles();
    registerManifest();

    Lampa.Component.add('anilibria_fun_catalog', CatalogComponent);
    Lampa.Component.add('anilibria_fun_release', ReleaseComponent);

    bindFullCardButton();

    if (window.appready) {
      addSidebarMenuItem();
    } else {
      Lampa.Listener.follow('app', function (e) {
        if (e.type === 'ready') {
          addSidebarMenuItem();
        }
      });
    }
  }

  if (typeof Lampa !== 'undefined') {
    startPlugin();
  }
})();
