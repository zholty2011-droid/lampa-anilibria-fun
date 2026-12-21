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
  var PLUGIN_VERSION = '1.5.0';
  var STORAGE_QUALITY_KEY = 'anilibria_fun_quality';
  var STORAGE_RECENT_KEY = 'anilibria_fun_recent';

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

  function buildSearchUrl(host, query) {
    return host + '/api/v1/app/search/releases?query=' + encodeURIComponent(query || '');
  }

  function buildReleaseUrl(host, id) {
    return host + '/api/v1/anime/releases/' + encodeURIComponent(id);
  }

  function buildFranchiseUrl(host, id) {
    return host + '/api/v1/anime/franchises/release/' + encodeURIComponent(id);
  }

  // Short button label: "Сезон 2 • 2023", "Квартал Красных Фонарей • 2021", "Фильм ... • 2020"
  function seasonLabel(title, franchise, type, year, isFirst) {
    var label = title;
    if (franchise && title.toLowerCase().indexOf(franchise.toLowerCase()) === 0) {
      var rest = title.slice(franchise.length).replace(/^[\s:.,—–-]+/, '').trim();
      if (!rest) label = isFirst ? 'Сезон 1' : title;
      else if (/^\d+$/.test(rest)) label = 'Сезон ' + rest;
      else if (!/^\(/.test(rest)) label = rest;
    }
    if (type && type !== 'ТВ' && label.toLowerCase().indexOf(type.toLowerCase()) === -1) label = type + ': ' + label;
    if (year && label.indexOf(String(year)) === -1) label += ' • ' + year;
    return label;
  }

  function parseSeasons(json) {
    var franchise = Object.prototype.toString.call(json) === '[object Array]' ? json[0] : null;
    var list = franchise && franchise.franchise_releases ? franchise.franchise_releases.slice() : [];
    list.sort(function (a, b) { return a.sort_order - b.sort_order; });
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i].release;
      if (!r || !r.id) continue;
      var type = r.type && r.type.description ? r.type.description : '';
      out.push({
        id: r.id,
        label: seasonLabel(getReleaseTitle(r), franchise.name || '', type, r.year, !out.length && type === 'ТВ')
      });
    }
    return out;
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

  // ---------------------------------------------------------------------------
  // Filters, categories and smart search
  // ---------------------------------------------------------------------------

  var GENRES = [
    [15, 'Боевые искусства', /^(боевые искусства|единоборства)/], [24, 'Вампиры', /^вампир[а-я]*/], [32, 'Гарем', /^гарем[а-я]*/],
    [16, 'Демоны', /^демон(ы|ов|ах|ами)(?![а-я])/], [25, 'Детектив', /^детектив[а-я]*/], [33, 'Дзёсей', /^(дзесей|джосей)/],
    [8, 'Драма', /^драм(а|ы|у|е|ой|ам|ами)(?![а-я])/], [17, 'Игры', /^(игры|про игры)/], [34, 'Исекай', /^(исекай|исекаи|попаданц[а-я]*)/],
    [26, 'Исторический', /^историческ[а-я]*/], [30, 'Киберпанк', /^киберпанк[а-я]*/], [1, 'Комедия', /^(комеди[а-я]*|смешн[а-я]*)/],
    [18, 'Магия', /^маги[яию](?![а-я])/], [2, 'Меха', /^(меха|роботы|про роботов)(?![а-я])/], [9, 'Мистика', /^мисти[а-я]*/],
    [19, 'Музыка', /^музык[а-я]*/], [36, 'Пародия', /^пароди[а-я]*/], [10, 'Повседневность', /^повседневност[а-я]*/],
    [27, 'Приключения', /^приключени[а-я]*/], [3, 'Психологическое', /^психологи[а-я]*/], [11, 'Романтика', /^(романтик[а-я]*|романтическ[а-я]*|про любовь)/],
    [28, 'Сверхъестественное', /^сверхъ?\s?естественн[а-я]*/], [31, 'Сёдзе-ай', /^седзе ай/], [20, 'Сёдзе', /^седзе/],
    [5, 'Сейнен', /^сейнен/], [4, 'Сёнен', /^сенен/], [12, 'Спорт', /^спорт(ивн[а-я]*|а|е)?(?![а-я])/],
    [21, 'Супер сила', /^(супер ?сил[а-я]*)/], [6, 'Триллер', /^триллер[а-я]*/], [13, 'Ужасы', /^(ужас[а-я]*|хоррор[а-я]*|страшн[а-я]*)/],
    [22, 'Фантастика', /^фантасти[а-я]*/], [29, 'Фэнтези', /^(фэнтези|фентези)/], [7, 'Школа', /^(школа|школьн[а-я]*|про школу)/],
    [14, 'Экшен', /^(экшен|экшн|боевик[а-я]*)/], [23, 'Этти', /^(этти|этчи|ecchi)/]
  ];

  var TYPES = [
    ['TV', 'ТВ', /^(тв сериал[а-я]*|тв|сериал[а-я]*)(?![а-я])/], ['MOVIE', 'Фильм', /^(полнометражн[а-я]*|фильм[а-я]*)/],
    ['OVA', 'OVA', /^(ova|ова)(?![а-яa-z])/], ['ONA', 'ONA', /^(ona|она)(?![а-яa-z])/], ['SPECIAL', 'Спешл', /^(спешл[а-я]*|спецвыпуск[а-я]*)/],
    ['OAD', 'OAD', /^oad(?![a-z])/], ['WEB', 'WEB', /^web(?![a-z])/], ['DORAMA', 'Дорама', /^дорам[а-я]*/]
  ];

  var SEASONS = [
    ['winter', 'Зима', /^(зима|зимы|зимой|зимн[а-я]*)(?![а-я])/], ['spring', 'Весна', /^(весна|весны|весной|весенн[а-я]*)(?![а-я])/],
    ['summer', 'Лето', /^(лето|лета|летом|летн[а-я]*)(?![а-я])/], ['autumn', 'Осень', /^(осень|осени|осенью|осенн[а-я]*)(?![а-я])/]
  ];

  var SORTS = [
    ['FRESH_AT_DESC', 'Недавно обновлённые'], ['RATING_DESC', 'По рейтингу'],
    ['YEAR_DESC', 'Сначала новые'], ['YEAR_ASC', 'Сначала старые']
  ];

  function emptyFilters() {
    return { search: '', genres: [], type: '', year: 0, year_to: 0, season: '', ongoing: false, sort: '' };
  }

  function getCategories(nowYear) {
    return [
      { id: 'fresh', title: 'Свежие', set: {} },
      { id: 'ongoing', title: 'Онгоинги', set: { ongoing: true } },
      { id: 'new', title: 'Новинки ' + nowYear, set: { year: nowYear } },
      { id: 'top', title: 'Лучшие', set: { sort: 'RATING_DESC' } },
      { id: 'movie', title: 'Фильмы', set: { type: 'MOVIE' } },
      { id: 'ova', title: 'OVA', set: { type: 'OVA' } },
      { id: 'dorama', title: 'Дорамы', set: { type: 'DORAMA' } }
    ];
  }

  function applySet(set) {
    var f = emptyFilters();
    for (var k in set) {
      if (Object.prototype.hasOwnProperty.call(set, k)) f[k] = set[k];
    }
    return f;
  }

  function sameFilters(a, b) {
    return JSON.stringify(applySet(a)) === JSON.stringify(applySet(b));
  }

  function findLabel(list, value) {
    for (var i = 0; i < list.length; i++) {
      if (list[i][0] === value) return list[i][1];
    }
    return '';
  }

  function yearLabel(f) {
    if (!f.year) return '';
    return f.year_to && f.year_to !== f.year ? f.year + '–' + f.year_to : String(f.year);
  }

  function describeFilters(f) {
    var parts = [];
    if (f.search) parts.push('«' + f.search + '»');
    for (var i = 0; i < f.genres.length; i++) parts.push(findLabel(GENRES, f.genres[i]));
    if (f.type) parts.push(findLabel(TYPES, f.type));
    if (f.season) parts.push(findLabel(SEASONS, f.season));
    if (f.year) parts.push(yearLabel(f));
    if (f.ongoing) parts.push('Онгоинги');
    if (f.sort) parts.push(findLabel(SORTS, f.sort));
    return parts.join(' • ');
  }

  function buildFilterUrl(host, page, limit, f) {
    var p = [
      'page=' + encodeURIComponent(page > 0 ? page : 1),
      'limit=' + encodeURIComponent(limit > 0 ? limit : 24)
    ];
    function add(key, value) {
      p.push('f' + encodeURIComponent(key) + '=' + encodeURIComponent(value));
    }
    if (f.search) add('[search]', f.search);
    if (f.genres.length) add('[genres]', f.genres.join(','));
    if (f.type) add('[types][]', f.type);
    if (f.season) add('[seasons][]', f.season);
    if (f.year) {
      add('[years][from_year]', f.year);
      add('[years][to_year]', f.year_to || f.year);
    }
    if (f.ongoing) add('[publish_statuses][]', 'IS_ONGOING');
    // Without explicit sorting the API orders text search by relevance
    if (f.sort) add('[sorting]', f.sort);
    else if (!f.search) add('[sorting]', 'FRESH_AT_DESC');
    return host + '/api/v1/anime/catalog/releases?' + p.join('&');
  }

  var KEYS_EN = 'qwertyuiop[]asdfghjkl;\'zxcvbnm,.`';
  var KEYS_RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';

  // "yfhenj" -> "наруто", "тфкгещ" -> "naruto"
  function switchLayout(str) {
    var s = String(str || '').toLowerCase();
    var toRu = !/[а-яё]/.test(s);
    var from = toRu ? KEYS_EN : KEYS_RU;
    var to = toRu ? KEYS_RU : KEYS_EN;
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var pos = from.indexOf(s.charAt(i));
      out += pos === -1 ? s.charAt(i) : to.charAt(pos);
    }
    return out;
  }

  function matchList(list, rest) {
    for (var i = 0; i < list.length; i++) {
      var m = rest.match(list[i][2]);
      if (m) return { value: list[i][0], length: m[0].length };
    }
    return null;
  }

  // Returns filters when the WHOLE query consists of filter words
  // ("комедия 2024", "лучшие фильмы фэнтези"), otherwise null: it is a title.
  function parseFilterWords(query, nowYear) {
    var rest = normalizeText(query);
    var f = emptyFilters();
    var found = false;
    while (rest) {
      var m;
      var len = 0;
      if ((m = rest.match(/^((?:19|20)\d\d) ((?:19|20)\d\d)(?!\d)/)) && +m[1] < +m[2]) {
        f.year = +m[1]; f.year_to = +m[2]; len = m[0].length; found = true;
      } else if ((m = rest.match(/^(?:19|20)\d\d(?!\d)/))) {
        f.year = +m[0]; len = m[0].length; found = true;
      } else if ((m = matchList(GENRES, rest))) {
        if (f.genres.indexOf(m.value) === -1) f.genres.push(m.value);
        len = m.length; found = true;
      } else if ((m = matchList(TYPES, rest))) {
        f.type = m.value; len = m.length; found = true;
      } else if ((m = matchList(SEASONS, rest))) {
        f.season = m.value; len = m.length; found = true;
      } else if ((m = rest.match(/^онгоинг[а-я]*/))) {
        f.ongoing = true; len = m[0].length; found = true;
      } else if ((m = rest.match(/^(лучш[а-я]*|топ|популярн[а-я]*)(?![а-я])/))) {
        f.sort = 'RATING_DESC'; len = m[0].length; found = true;
      } else if ((m = rest.match(/^(новинк[а-я]*|новые|новое)(?![а-я])/))) {
        if (!f.year) f.year = nowYear;
        len = m[0].length; found = true;
      } else if ((m = rest.match(/^(аниме|и|года|год|г|жанр)(?![а-я])/))) {
        len = m[0].length;
      } else {
        return null;
      }
      // A filter word must end where the word ends
      if (len < rest.length && rest.charAt(len) !== ' ') return null;
      rest = rest.slice(len).trim();
    }
    return found ? f : null;
  }

  // Ordered attempts: the first one that returns releases wins
  function buildSearchPlan(query, nowYear, asTitle) {
    var q = String(query || '').trim();
    var plan = [];
    var seen = {};
    function push(filters, note) {
      var key = JSON.stringify(filters);
      if (seen[key]) return;
      seen[key] = true;
      plan.push({ filters: filters, note: note });
    }
    function pushText(text, year, note) {
      var f = emptyFilters();
      f.search = text;
      f.year = year;
      push(f, note);
    }

    var switched = switchLayout(q);
    if (!asTitle) {
      var direct = parseFilterWords(q, nowYear);
      if (direct) push(direct, 'filters');
      else {
        var viaLayout = parseFilterWords(switched, nowYear);
        if (viaLayout && /[а-яё]/.test(switched)) push(viaLayout, 'filters');
      }
      var ym = q.match(/^(.*\S)\s+\(?((?:19[89]|20[0-3])\d)\)?$/);
      if (ym && !direct) pushText(ym[1], +ym[2], '');
    }
    pushText(q, 0, '');
    if (switched !== q.toLowerCase()) pushText(switched, 0, 'corrected');

    var words = normalizeText(q).split(' ').filter(function (w) { return w.length >= 4 && !/^\d+$/.test(w); });
    if (words.length > 1) {
      words.sort(function (a, b) { return b.length - a.length; });
      for (var i = 0; i < words.length && i < 3; i++) pushText(words[i], 0, 'partial');
    }
    return plan;
  }

  function pushRecent(list, query) {
    var out = [query];
    for (var i = 0; list && i < list.length && out.length < 10; i++) {
      if (normalizeText(list[i]) !== normalizeText(query)) out.push(list[i]);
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
      buildSearchUrl: buildSearchUrl,
      buildReleaseUrl: buildReleaseUrl,
      buildPosterUrl: buildPosterUrl,
      parseCatalogResponse: parseCatalogResponse,
      parseReleaseResponse: parseReleaseResponse,
      extractEpisodeQualities: extractEpisodeQualities,
      pickQualityUrl: pickQualityUrl,
      listQualityLabels: listQualityLabels,
      rankSearchMatches: rankSearchMatches,
      buildFilterUrl: buildFilterUrl,
      buildFranchiseUrl: buildFranchiseUrl,
      parseSeasons: parseSeasons,
      switchLayout: switchLayout,
      parseFilterWords: parseFilterWords,
      buildSearchPlan: buildSearchPlan,
      pushRecent: pushRecent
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
      '.albf-bar { display: flex; flex-wrap: wrap; align-items: center; margin: 0 -0.75em 0.45em 0; }' +
      '.albf-bar > * { margin: 0 0.75em 0.75em 0; }' +
      '.albf-btn { padding: 0.65em 1.15em; border-radius: 0.45em; background: rgba(255,255,255,0.1); color: #fff; font-size: 1.05em; cursor: pointer; transition: background 0.15s, transform 0.15s; }' +
      '.albf-btn.focus, .albf-btn:hover { background: #fff; color: #111; transform: scale(1.03); }' +
      '.albf-btn-on { background: rgba(220, 48, 48, 0.88); }' +
      '.albf-bar > .albf-status { margin-left: auto; font-size: 0.95em; opacity: 0.72; }' +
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
      '.albf-header { display: flex; margin-bottom: 1.4em; align-items: flex-start; }' +
      '.albf-header-poster { margin-right: 1.4em; width: 11em; min-width: 11em; border-radius: 0.55em; overflow: hidden; background: rgba(255,255,255,0.06); }' +
      '.albf-header-poster img { width: 100%; display: block; }' +
      '.albf-header-info { flex: 1; min-width: 0; }' +
      '.albf-header-title { font-size: 1.7em; font-weight: 700; line-height: 1.2; }' +
      '.albf-header-orig { font-size: 1em; opacity: 0.65; margin-top: 0.25em; }' +
      '.albf-header-tags { display: flex; flex-wrap: wrap; margin-top: 0.75em; }' +
      '.albf-header-tags > * { margin: 0 0.5em 0.5em 0; }' +
      '.albf-tag { padding: 0.25em 0.6em; border-radius: 0.3em; background: rgba(255,255,255,0.1); font-size: 0.85em; }' +
      '.albf-header-desc { margin-top: 0.85em; font-size: 0.95em; line-height: 1.45; opacity: 0.82; max-height: 6em; overflow: hidden; }' +
      '.albf-episodes { display: flex; flex-direction: column; }' +
      '.albf-episodes > * { margin-bottom: 0.55em; }' +
      '.albf-ep { padding: 0.9em 1.1em; border-radius: 0.5em; background: rgba(255,255,255,0.08); cursor: pointer; transition: background 0.15s, transform 0.12s; }' +
      '.albf-ep.focus, .albf-ep:hover { background: #fff; color: #111; transform: scale(1.01); }' +
      '.albf-ep-top { display: flex; align-items: center; justify-content: space-between; }' +
      '.albf-ep-title { font-size: 1.05em; font-weight: 600; }' +
      '.albf-ep-right { display: flex; align-items: center; margin-left: 1em; font-size: 0.85em; opacity: 0.8; white-space: nowrap; }' +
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

  // ---------------------------------------------------------------------------
  // Пометки «Смотрели» и «Открывали» на карточках и сериях
  // ---------------------------------------------------------------------------
  function createMarks(pid) {
    var KEY = pid + '_marks';
    var LIMIT = 500;
    var cls = pid.replace(/_/g, '-');
    var all = null;
    var bound = {};
    var saveTimer = null;
    var drawTimer = null;

    function load() {
      if (!all) {
        all = Lampa.Storage.get(KEY, '{}');
        if (!all || typeof all !== 'object' || all instanceof Array) all = {};
      }
      return all;
    }

    function stamp(e) { return Math.max(e.o || 0, e.p || 0, e.w || 0); }

    function save() {
      clearTimeout(saveTimer);
      saveTimer = null;
      var map = load(), ids = [];
      for (var id in map) if (map.hasOwnProperty(id)) ids.push(id);
      if (ids.length > LIMIT) {
        // Скрытые карточки не удаляются при чистке старых пометок
        ids.sort(function (a, b) { return (map[b].x ? 1 : 0) - (map[a].x ? 1 : 0) || stamp(map[b]) - stamp(map[a]); });
        for (var i = LIMIT; i < ids.length; i++) delete map[ids[i]];
      }
      Lampa.Storage.set(KEY, map);
      redraw();
    }

    function entry(id) {
      var map = load();
      if (!map.hasOwnProperty(id)) map[id] = {};
      return map[id];
    }

    function percent(hash) {
      if (!hash || !Lampa.Timeline || typeof Lampa.Timeline.view !== 'function') return 0;
      var view = Lampa.Timeline.view(hash);
      return view && view.percent ? Math.min(100, Math.max(0, Math.round(view.percent))) : 0;
    }

    function safe(s) {
      return String(s === null || s === undefined ? '' : s).replace(/[<>"'\x26]/g, function (c) { return '\x26#' + c.charCodeAt(0) + ';'; });
    }

    function cardInner(id) {
      var map = load();
      var e = map.hasOwnProperty(id) ? map[id] : null;
      if (!e) return '';
      if (e.x) return '<b class="no">Не нравится</b>';
      if (e.w) return '<b class="on">Просмотрено</b>' + (e.l ? '<span>' + safe(e.l) + '</span>' : '');
      if (!e.h) return '<b>Открывали</b>';
      var p = percent(e.h);
      return '<b class="on">' + (p >= 90 ? 'Просмотрено' : p > 0 ? 'Смотрели ' + p + '%' : 'Начинали') + '</b>' +
        (e.l ? '<span>' + safe(e.l) + '</span>' : '') +
        (p > 0 ? '<i style="width:' + p + '%"></i>' : '');
    }

    function rowInner(id, hash) {
      var map = load();
      var e = map.hasOwnProperty(id) ? map[id] : {};
      var p = percent(hash);
      if (p >= 90) return 'Просмотрено';
      if (e.l && String(e.h) === String(hash)) return 'Вы остановились здесь' + (p > 0 ? ' — ' + p + '%' : '');
      if (p > 0) return 'Смотрели ' + p + '%';
      return e.e && e.e.indexOf(String(hash)) !== -1 ? 'Открывали' : '';
    }

    function draw() {
      drawTimer = null;
      // Неактивные экраны Lampa держит вне документа
      var layers = [document];
      if (Lampa.Activity && typeof Lampa.Activity.renderLayers === 'function') {
        layers = layers.concat(Lampa.Activity.renderLayers());
      }
      for (var i = 0; i < layers.length; i++) {
        $(layers[i]).find('.' + cls + '-mark').each(function () {
          var html = cardInner(this.getAttribute('data-mark'));
          if (this.__mark !== html) { this.__mark = html; this.innerHTML = html; }
        });
        $(layers[i]).find('.' + cls + '-rowmark').each(function () {
          var text = rowInner(this.getAttribute('data-mark'), this.getAttribute('data-hash'));
          if (this.textContent !== text) this.textContent = text;
        });
      }
    }

    function redraw() { if (!drawTimer) drawTimer = setTimeout(draw, 60); }

    function played(id, hash, label) {
      if (!id) return;
      var e = entry(id);
      hash = String(hash || '');
      e.p = new Date().getTime();
      e.h = hash || e.h || '0';
      e.l = label || '';
      delete e.i;
      if (hash) {
        if (!e.e) e.e = [];
        if (e.e.indexOf(hash) === -1) e.e.push(hash);
        if (e.e.length > 300) e.e.shift();
      }
      save();
    }

    function onPlayer(e) {
      var data = e && e.data ? e.data : e;
      var hash = data && data.timeline && data.timeline.hash;
      var b = hash && bound.hasOwnProperty(String(hash)) ? bound[String(hash)] : null;
      if (b) played(b.id, hash, b.label);
    }

    function listen() {
      $('head').append('<style>' +
        '.' + cls + '-mark{position:absolute;left:0;right:0;bottom:0;padding:.45em .55em .5em;background:rgba(0,0,0,.82);color:#fff;font-size:.85em;line-height:1.25;text-align:left;z-index:2;}' +
        '.' + cls + '-mark:empty,.' + cls + '-rowmark:empty{display:none;}' +
        '.' + cls + '-mark b{display:block;font-weight:600;opacity:.85;}' +
        '.' + cls + '-mark b.on{color:#ffa726;opacity:1;}' +
        '.' + cls + '-mark b.no{color:#ff6b6b;opacity:1;}' +
        '.' + cls + '-mark span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
        '.' + cls + '-mark i{position:absolute;left:0;bottom:0;height:.25em;background:#ffa726;}' +
        '.' + cls + '-rowmark{margin-top:.25em;font-size:.9em;font-weight:600;color:#ffa726;}' +
        '.focus .' + cls + '-rowmark{color:#b34700;}' +
        '</style>');
      if (Lampa.Player && Lampa.Player.listener) {
        Lampa.Player.listener.follow('create', onPlayer);
        Lampa.Player.listener.follow('start', onPlayer);
        Lampa.Player.listener.follow('external', onPlayer);
      }
      Lampa.Listener.follow('state:changed', function (e) { if (e && e.target === 'timeline') redraw(); });
      Lampa.Listener.follow('activity', redraw);
    }

    return {
      listen: listen,
      played: played,
      // Номер из адреса страницы: не зависит от зеркала сайта
      key: function (url) {
        var path = String(url || '').replace(/^(https?:)?\/\/[^\/]+/i, '').split(/[?#]/)[0];
        var num = path.match(/\/(\d+)-[^\/]*$/);
        return num ? num[1] : path;
      },
      opened: function (id) {
        if (!id) return;
        entry(id).o = new Date().getTime();
        save();
      },
      // Связывает серию с карточкой, чтобы узнать её при запуске плеера
      bind: function (id, hash, label) {
        if (!id || !hash) return;
        bound[String(hash)] = { id: id, label: label || '' };
        var e = load().hasOwnProperty(id) ? all[id] : null;
        if (percent(hash) > 0 && (!e || !e.h || e.i)) {
          // Просмотр начался до появления пометок
          e = entry(id);
          e.h = String(hash);
          e.l = label || '';
          e.i = 1;
          if (!e.p) e.p = new Date().getTime();
          if (!saveTimer) saveTimer = setTimeout(save, 50);
        }
      },
      // Отметка «Просмотрено» вручную
      isWatched: function (id) {
        var map = load();
        return !!(id && map.hasOwnProperty(id) && map[id].w);
      },
      setWatched: function (id, on) {
        if (!id) return;
        var e = entry(id);
        if (on) {
          e.w = new Date().getTime();
          if (!e.o) e.o = e.w;
        } else delete e.w;
        save();
      },
      // Данные карточки для истории, рекомендаций и проверки новых серий
      remember: function (id, card) {
        if (!id || !card) return;
        var e = entry(id), c = e.c || {};
        for (var k in card) if (card.hasOwnProperty(k) && card[k] !== undefined) c[k] = card[k];
        e.c = c;
        save();
      },
      card: function (id) {
        var map = load();
        return id && map.hasOwnProperty(id) && map[id].c ? map[id].c : null;
      },
      history: function () {
        var map = load(), list = [];
        for (var id in map) {
          if (!map.hasOwnProperty(id)) continue;
          var e = map[id];
          if (!e.c || e.x) continue;
          list.push({ id: id, card: e.c, time: stamp(e), watched: !!(e.w || e.h), entry: e });
        }
        list.sort(function (a, b) { return b.time - a.time; });
        return list;
      },
      clearHistory: function () {
        var map = load();
        for (var id in map) {
          if (!map.hasOwnProperty(id) || map[id].x) continue;
          delete map[id];
        }
        save();
      },
      disliked: function (id) {
        var map = load();
        return !!(id && map.hasOwnProperty(id) && map[id].x);
      },
      dislike: function (id, title, on) {
        if (!id) return;
        var e = entry(id);
        if (on) {
          e.x = new Date().getTime();
          if (title) e.t = String(title);
        } else delete e.x;
        save();
      },
      hidden: function () {
        var map = load(), list = [];
        for (var id in map) if (map.hasOwnProperty(id) && map[id].x) list.push({ id: id, title: map[id].t || '', time: map[id].x });
        list.sort(function (a, b) { return b.time - a.time; });
        return list;
      },
      // Меню по долгому нажатию на карточку
      menu: function (id, title, after, card) {
        var self = this, off = this.disliked(id), seen = this.isWatched(id);
        Lampa.Select.show({
          title: title || 'Карточка',
          items: [
            { title: seen ? 'Снять отметку «Просмотрено»' : 'Отметить просмотренным', act: 'watched' },
            { title: off ? 'Вернуть в каталог' : 'Не нравится', subtitle: off ? 'Снова показывать в каталоге' : 'Больше не показывать в каталоге', act: 'dislike' }
          ],
          onSelect: function (it) {
            Lampa.Controller.toggle('content');
            if (it.act === 'watched') {
              if (card) self.remember(id, card);
              self.setWatched(id, !seen);
              Lampa.Noty.show(seen ? 'Отметка снята' : 'Отмечено как просмотренное');
              if (after) after(false);
              return;
            }
            self.dislike(id, title, !off);
            Lampa.Noty.show(off ? 'Возвращено в каталог' : 'Скрыто из каталога. Вернуть можно кнопкой «Скрытые»');
            if (after) after(!off);
          },
          onBack: function () { Lampa.Controller.toggle('content'); }
        });
      },
      hiddenMenu: function (after) {
        var self = this, list = this.hidden(), items = [];
        if (!list.length) return Lampa.Noty.show('Скрытых карточек нет');
        for (var i = 0; i < list.length; i++) items.push({ title: list[i].title || 'Без названия', subtitle: 'Вернуть в каталог', id: list[i].id });
        Lampa.Select.show({
          title: 'Скрытые («Не нравится»)',
          items: items,
          onSelect: function (it) {
            self.dislike(it.id, '', false);
            Lampa.Controller.toggle('content');
            Lampa.Noty.show('Возвращено в каталог');
            if (after) after();
          },
          onBack: function () { Lampa.Controller.toggle('content'); }
        });
      },
      cardHtml: function (id) { return id ? '<div class="' + cls + '-mark" data-mark="' + safe(id) + '">' + cardInner(id) + '</div>' : ''; },
      rowHtml: function (id, hash) {
        return id ? '<div class="' + cls + '-rowmark" data-mark="' + safe(id) + '" data-hash="' + safe(hash) + '">' + safe(rowInner(id, hash)) + '</div>' : '';
      }
    };
  }

  var marks = createMarks(PLUGIN_ID);

  // Уведомление о новой серии или сезоне: всплывает и остаётся в колокольчике Lampa
  function albfNotify(key, title, text, poster, extra) {
    try { Lampa.Noty.show(title + ': ' + text); } catch (e) {}
    if (!Lampa.Notice || typeof Lampa.Notice.pushNotice !== 'function') return;
    var n = { id: 'albf_' + key, from: 'lampa', title: title, text: text, time: new Date().getTime() };
    if (poster) n.poster = poster;
    if (extra) for (var k in extra) if (extra.hasOwnProperty(k)) n[k] = extra[k];
    try { Lampa.Notice.pushNotice('lampa', n, function () {}, function () {}); } catch (e2) {}
  }

  // Проверка новинок не чаще раза в 4 часа
  function albfCheckDue(key) {
    var last = parseInt(Lampa.Storage.get(key, '0'), 10) || 0;
    var now = new Date().getTime();
    if (now - last < 4 * 3600 * 1000) return false;
    Lampa.Storage.set(key, String(now));
    return true;
  }

  function genreId(name) {
    for (var i = 0; i < GENRES.length; i++) if (GENRES[i][1].toLowerCase() === String(name).toLowerCase()) return GENRES[i][0];
    return 0;
  }

  // Новые серии и сезоны у того, что смотрели
  function checkUpdates() {
    if (!albfCheckDue('anilibria_fun_updates_check')) return;
    var now = new Date().getTime();
    var list = marks.history().filter(function (h) {
      return h.watched && h.card && h.card.id && now - h.time < 180 * 24 * 3600 * 1000;
    }).slice(0, 15);
    var net = new Lampa.Reguest();
    var i = 0;

    function next() {
      if (i >= list.length) return;
      var h = list[i++], c = h.card;
      requestWithFallback(net, function (host) { return buildReleaseUrl(host, c.id); }, function (json, host) {
        var r = parseReleaseResponse(json, host);
        if (r) {
          var n = r.episodes.length;
          if (c.n && n > c.n) albfNotify(c.id + '_ep_' + n, r.title, 'Вышла ' + n + ' серия', r.poster, { albf_release: r.id });
          marks.remember(h.id, { n: n, is_ongoing: r.is_ongoing });
        }
        requestWithFallback(net, function (host) { return buildFranchiseUrl(host, c.id); }, function (fj) {
          var seasons = parseSeasons(fj);
          if (c.fs && seasons.length > c.fs) {
            var last = seasons[seasons.length - 1];
            albfNotify(c.id + '_season_' + seasons.length, c.title, 'Вышел новый сезон: ' + last.label, c.poster, { albf_release: last.id });
          }
          if (seasons.length) marks.remember(h.id, { fs: seasons.length });
          setTimeout(next, 400);
        }, function () { setTimeout(next, 400); });
      }, function () { setTimeout(next, 400); });
    }
    next();
  }

  function CatalogComponent(object) {
    var network = new Lampa.Reguest();
    var scroll = new Lampa.Scroll({ mask: true, over: true });
    var wrap = $('<div class="albf-wrap"></div>');
    var bar = $('<div></div>');
    var grid = $('<div class="albf-grid"></div>');
    var moreWrap = $('<div class="albf-more-wrap"></div>');
    var emptyBox = $('<div class="albf-empty" style="display:none;"></div>');

    var nowYear = new Date().getFullYear();
    var lastFocused = null;
    var focusKey = '';
    var currentPage = 1;
    var totalPages = 1;
    var totalItems = 0;
    var filters = emptyFilters();
    var typedQuery = object.search || '';
    var view = object.albf_view || '';
    var searchNote = '';
    var requestId = 0;
    var destroyed = false;
    var self = this;

    wrap.append(bar);
    wrap.append(grid);
    wrap.append(moreWrap);
    wrap.append(emptyBox);
    scroll.append(wrap);
    // Limit the scroll area to the screen, otherwise the list never scrolls
    scroll.minus();

    function setLoader(state) {
      if (self.activity && typeof self.activity.loader === 'function') {
        self.activity.loader(state);
      }
    }

    function isActive() {
      var active = Lampa.Activity.active();
      return !active || !active.activity || !self.activity || active.activity === self.activity;
    }

    function setFocusCollection() {
      if (destroyed) return;
      var target = lastFocused && $.contains(document.body, lastFocused) ? lastFocused : null;
      if (!target && focusKey) target = bar.find('[data-key="' + focusKey + '"]')[0] || null;
      Lampa.Controller.collectionSet(scroll.render());
      Lampa.Controller.collectionFocus(target || false, scroll.render());
    }

    function giveFocus() {
      if (destroyed || !isActive()) return;
      Lampa.Controller.toggle('content');
    }

    function makeButton(row, key, title, active, onEnter) {
      var btn = $('<div class="albf-btn selector' + (active ? ' albf-btn-on' : '') + '" data-key="' + key + '">' + escapeHtml(title) + '</div>');
      btn.on('hover:focus', function () {
        lastFocused = btn[0];
        focusKey = key;
        scroll.update(btn, true);
      });
      btn.on('hover:enter', function () {
        lastFocused = btn[0];
        focusKey = key;
        onEnter();
      });
      row.append(btn);
    }

    function applyFilters(next) {
      filters = next;
      typedQuery = next.search ? typedQuery : '';
      searchNote = '';
      load(1);
    }

    function changeFilter(key, value) {
      var next = applySet(filters);
      next.genres = filters.genres.slice();
      next[key] = value || emptyFilters()[key];
      if (key === 'year') next.year_to = 0;
      applyFilters(next);
    }

    function pick(title, items, onPick) {
      Lampa.Select.show({
        title: title,
        items: items,
        onSelect: function (item) {
          Lampa.Controller.toggle('content');
          onPick(item);
        },
        onBack: function () {
          Lampa.Controller.toggle('content');
        }
      });
    }

    function pickOption(title, list, key, anyTitle) {
      var items = [{ title: anyTitle, value: '', selected: !filters[key] }];
      for (var i = 0; i < list.length; i++) {
        items.push({ title: list[i][1], value: list[i][0], selected: filters[key] === list[i][0] });
      }
      pick(title, items, function (item) {
        changeFilter(key, item.value);
      });
    }

    function pickGenre() {
      var items = [{ title: 'Все жанры', value: 0, selected: !filters.genres.length }];
      for (var i = 0; i < GENRES.length; i++) {
        var on = filters.genres.indexOf(GENRES[i][0]) !== -1;
        items.push({ title: (on ? '✓ ' : '') + GENRES[i][1], value: GENRES[i][0], selected: on });
      }
      pick('Жанр (можно выбрать несколько)', items, function (item) {
        var genres = filters.genres.slice();
        var pos = genres.indexOf(item.value);
        if (!item.value) genres = [];
        else if (pos === -1) genres.push(item.value);
        else genres.splice(pos, 1);
        changeFilter('genres', genres);
      });
    }

    function pickYear() {
      var list = [];
      for (var y = nowYear + 1; y >= 1995; y--) list.push([y, String(y)]);
      pickOption('Год', list, 'year', 'Любой год');
    }

    function openSearch() {
      Lampa.Input.edit(
        {
          title: 'Название, жанр или год: «комедия 2024»',
          value: typedQuery,
          free: true,
          nosave: true
        },
        function (value) {
          var q = (value || '').trim();
          Lampa.Controller.toggle('content');
          if (q) smartSearch(q, false);
        }
      );
    }

    function getRecent() {
      var list = Lampa.Storage.get(STORAGE_RECENT_KEY, '[]');
      return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
    }

    function openRecent() {
      var recent = getRecent();
      var items = [];
      for (var i = 0; i < recent.length; i++) items.push({ title: recent[i], query: recent[i] });
      items.push({ title: 'Очистить историю', clear: true });
      pick('Недавние запросы', items, function (item) {
        if (item.clear) {
          Lampa.Storage.set(STORAGE_RECENT_KEY, []);
          focusKey = 'search';
          lastFocused = null;
          renderBar();
          giveFocus();
        } else {
          smartSearch(item.query, false);
        }
      });
    }

    function statusText() {
      var text = describeFilters(filters) || 'Свежие релизы';
      if (searchNote === 'corrected') text = 'Исправлено: ' + text;
      if (searchNote === 'partial') text = 'Похожее на «' + typedQuery + '»: ' + text;
      if (totalItems) text += ' • найдено ' + totalItems;
      return text;
    }

    function renderBar() {
      bar.empty();

      if (view) {
        var viewRow = $('<div class="albf-bar"></div>');
        if (view === 'history') {
          makeButton(viewRow, 'clear', 'Очистить историю', false, function () {
            Lampa.Select.show({
              title: 'Очистить историю?',
              items: [{ title: 'Да, очистить', subtitle: 'Пометки о просмотре тоже удалятся' }, { title: 'Отмена', cancel: true }],
              onSelect: function (it) {
                Lampa.Controller.toggle('content');
                if (it.cancel) return;
                marks.clearHistory();
                showView();
              },
              onBack: function () { Lampa.Controller.toggle('content'); }
            });
          });
        } else {
          makeButton(viewRow, 'refresh', 'Обновить', false, showView);
        }
        viewRow.append($('<div class="albf-status"></div>').text(
          (view === 'history' ? 'История просмотра' : 'Рекомендации по вашим жанрам') + ' • ' + totalItems));
        bar.append(viewRow);
        return;
      }

      var searchRow = $('<div class="albf-bar"></div>');
      makeButton(searchRow, 'search', typedQuery ? 'Поиск: ' + typedQuery : 'Поиск', false, openSearch);
      if (getRecent().length) makeButton(searchRow, 'recent', 'Недавние', false, openRecent);
      if (searchNote === 'filters') {
        makeButton(searchRow, 'astitle', 'Искать как название', false, function () {
          smartSearch(typedQuery, true);
        });
      }
      makeButton(searchRow, 'quality', 'Качество: ' + getPreferredQuality(), false, function () {
        openQualityPicker(function () {
          renderBar();
          Lampa.Controller.toggle('content');
        });
      });
      if (marks.hidden().length) {
        makeButton(searchRow, 'hidden', 'Скрытые', false, function () {
          marks.hiddenMenu(function () { load(1); });
        });
      }
      makeButton(searchRow, 'history', 'История', false, function () {
        Lampa.Activity.push({ url: '', title: 'История — ' + PLUGIN_NAME, component: 'anilibria_fun_catalog', albf_view: 'history', page: 1 });
      });
      makeButton(searchRow, 'recs', 'Рекомендации', false, function () {
        Lampa.Activity.push({ url: '', title: 'Рекомендации — ' + PLUGIN_NAME, component: 'anilibria_fun_catalog', albf_view: 'recs', page: 1 });
      });
      searchRow.append($('<div class="albf-status"></div>').text(statusText()));
      bar.append(searchRow);

      var catRow = $('<div class="albf-bar"></div>');
      var categories = getCategories(nowYear);
      for (var i = 0; i < categories.length; i++) {
        (function (cat) {
          makeButton(catRow, 'cat-' + cat.id, cat.title, sameFilters(filters, cat.set), function () {
            applyFilters(applySet(cat.set));
          });
        })(categories[i]);
      }
      bar.append(catRow);

      var genreNames = [];
      for (var g = 0; g < filters.genres.length; g++) genreNames.push(findLabel(GENRES, filters.genres[g]));
      var filterRow = $('<div class="albf-bar"></div>');
      makeButton(filterRow, 'genre', 'Жанр: ' + (genreNames.join(', ') || 'все'), genreNames.length > 0, pickGenre);
      makeButton(filterRow, 'type', 'Тип: ' + (findLabel(TYPES, filters.type) || 'любой'), !!filters.type, function () {
        pickOption('Тип', TYPES, 'type', 'Любой тип');
      });
      makeButton(filterRow, 'year', 'Год: ' + (yearLabel(filters) || 'любой'), !!filters.year, pickYear);
      makeButton(filterRow, 'season', 'Время года: ' + (findLabel(SEASONS, filters.season) || 'любое'), !!filters.season, function () {
        pickOption('Время года', SEASONS, 'season', 'Любое');
      });
      makeButton(filterRow, 'sort', 'Порядок: ' + (findLabel(SORTS, filters.sort) || 'обычный'), !!filters.sort, function () {
        pickOption('Порядок', SORTS, 'sort', 'Обычный');
      });
      if (!sameFilters(filters, {})) {
        makeButton(filterRow, 'reset', 'Сбросить', false, function () {
          focusKey = 'search';
          applyFilters(emptyFilters());
        });
      }
      bar.append(filterRow);
    }

    function appendCards(items) {
      for (var i = 0; i < items.length; i++) {
        (function (item) {
          var markId = String(item.id || '');
          if (!filters.search && marks.disliked(markId)) return;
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
                  marks.cardHtml(markId) +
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

          card.on('hover:long', function () {
            marks.menu(markId, item.title, function (off) {
              renderBar();
              if (off && !filters.search) {
                lastFocused = card.next()[0] || card.prev()[0] || null;
                card.remove();
              }
              setFocusCollection();
            }, item);
          });

          grid.append(card);
        })(items[i]);
      }
    }

    function renderMoreButton() {
      moreWrap.empty();
      if (currentPage >= totalPages) return;

      var moreBtn = $('<div class="albf-btn selector">Загрузить ещё (стр. ' + (currentPage + 1) + ' из ' + totalPages + ')</div>');
      moreBtn.on('hover:focus', function () {
        lastFocused = moreBtn[0];
        scroll.update(moreBtn, true);
      });
      moreBtn.on('hover:enter', function () {
        load(currentPage + 1);
      });
      moreWrap.append(moreBtn);
    }

    function startRequest(append) {
      requestId++;
      network.clear();
      emptyBox.hide();
      if (append) {
        Lampa.Noty.show('Загрузка...');
      } else {
        grid.empty();
        moreWrap.empty();
        lastFocused = null;
        setLoader(true);
      }
      return requestId;
    }

    function showResult(parsed, append) {
      setLoader(false);
      currentPage = parsed.page;
      totalPages = parsed.total_pages;
      totalItems = parsed.total;

      var items = parsed.items;
      if (filters.search && !filters.sort && !append) {
        items = rankSearchMatches(items, { title: filters.search });
      }

      renderBar();
      var firstNew = grid.children().length;
      appendCards(items);
      if (append && items.length) lastFocused = grid.children()[firstNew];
      if (!append && !items.length) {
        emptyBox.text(typedQuery
          ? 'По запросу «' + typedQuery + '» ничего не найдено. Попробуйте другое название или категорию.'
          : 'С такими фильтрами ничего нет. Уберите часть фильтров или нажмите «Сбросить».').show();
      }
      renderMoreButton();
      giveFocus();
    }

    function showError(errMsg, append) {
      setLoader(false);
      Lampa.Noty.show(errMsg || 'Ошибка загрузки каталога AniLibria.fun');
      if (!append) {
        currentPage = totalPages = 1;
        totalItems = 0;
        renderBar();
        emptyBox.text('Не удалось загрузить каталог. Проверьте подключение к интернету.').show();
      }
      giveFocus();
    }

    function load(page) {
      if (destroyed) return;
      var append = page > 1;
      var id = startRequest(append);

      requestWithFallback(
        network,
        function (host) {
          return buildFilterUrl(host, page, 24, filters);
        },
        function (json, host) {
          if (destroyed || id !== requestId) return;
          showResult(parseCatalogResponse(json, host), append);
        },
        function (errMsg) {
          if (destroyed || id !== requestId) return;
          showError(errMsg, append);
        }
      );
    }

    function smartSearch(query, asTitle) {
      if (destroyed) return;
      typedQuery = query;
      focusKey = 'search';
      Lampa.Storage.set(STORAGE_RECENT_KEY, pushRecent(getRecent(), query));

      var plan = buildSearchPlan(query, nowYear, asTitle);
      var id = startRequest(false);
      var step = 0;

      function next() {
        var attempt = plan[step];
        step++;
        requestWithFallback(
          network,
          function (host) {
            return buildFilterUrl(host, 1, 24, attempt.filters);
          },
          function (json, host) {
            if (destroyed || id !== requestId) return;
            var parsed = parseCatalogResponse(json, host);
            if (!parsed.items.length && step < plan.length) {
              next();
              return;
            }
            filters = parsed.items.length ? attempt.filters : applySet({ search: query });
            searchNote = parsed.items.length ? attempt.note : '';
            showResult(parsed, false);
          },
          function (errMsg) {
            if (destroyed || id !== requestId) return;
            filters = applySet({ search: query });
            searchNote = '';
            showError(errMsg, false);
          }
        );
      }

      next();
    }

    function showItems(items, empty) {
      setLoader(false);
      grid.empty();
      lastFocused = null;
      currentPage = totalPages = 1;
      totalItems = items.length;
      renderBar();
      appendCards(items);
      if (!items.length) emptyBox.text(empty).show();
      else emptyBox.hide();
      renderMoreButton();
      giveFocus();
    }

    // Похожее по жанрам того, что смотрели и открывали
    function loadRecs() {
      var hist = marks.history(), seen = {}, score = {};
      for (var i = 0; i < hist.length; i++) {
        seen[String(hist[i].id)] = 1;
        var gs = hist[i].card.genres || [];
        for (var g = 0; g < gs.length; g++) {
          var gid = genreId(gs[g]);
          if (gid) score[gid] = (score[gid] || 0) + (hist[i].watched ? 2 : 1);
        }
      }
      var top = Object.keys(score).sort(function (a, b) { return score[b] - score[a]; }).slice(0, 3);
      if (!top.length) {
        return showItems([], 'Пока не на что опереться. Откройте или посмотрите несколько релизов, и здесь появятся рекомендации.');
      }
      var id = startRequest(false), left = top.length, found = {}, order = [];
      for (var t = 0; t < top.length; t++) {
        (function (gid, weight) {
          requestWithFallback(network, function (host) {
            var fl = emptyFilters();
            fl.genres = [parseInt(gid, 10)];
            fl.sort = 'RATING_DESC';
            return buildFilterUrl(host, 1, 40, fl);
          }, function (json, host) {
            if (destroyed || id !== requestId) return;
            var items = parseCatalogResponse(json, host).items;
            for (var k = 0; k < items.length; k++) {
              var it = items[k], key = String(it.id);
              if (seen[key] || marks.disliked(key)) continue;
              if (!found[key]) { found[key] = { item: it, s: 0 }; order.push(key); }
              found[key].s += weight * (1 - k / 60);
            }
            if (--left === 0) finish();
          }, function () {
            if (destroyed || id !== requestId) return;
            if (--left === 0) finish();
          });
        })(top[t], score[top[t]]);
      }
      function finish() {
        order.sort(function (a, b) { return found[b].s - found[a].s; });
        showItems(order.slice(0, 48).map(function (k) { return found[k].item; }), 'Не удалось подобрать рекомендации. Попробуйте позже.');
      }
    }

    function showView() {
      emptyBox.hide();
      if (view === 'history') {
        showItems(marks.history().map(function (h) { return h.card; }), 'История пуста. Здесь будет всё, что вы открывали или смотрели.');
      } else loadRecs();
    }

    this.create = function () {
      renderBar();
      if (view) showView();
      else if (typedQuery) smartSearch(typedQuery, true);
      else load(1);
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
    var seasonsNetwork = new Lampa.Reguest();
    var scroll = new Lampa.Scroll({ mask: true, over: true });
    var wrap = $('<div class="albf-wrap"></div>');
    var headerBox = $('<div></div>');
    var barBox = $('<div class="albf-bar"></div>');
    var seasonsBox = $('<div class="albf-bar"></div>');
    var listBox = $('<div class="albf-episodes"></div>');
    var emptyBox = $('<div class="albf-empty" style="display:none;"></div>');

    var lastFocused = null;
    var currentRelease = null;
    var matchedReleases = [];
    var seasons = [];
    var requestId = 0;
    var destroyed = false;

    wrap.append(headerBox);
    wrap.append(barBox);
    wrap.append(seasonsBox);
    wrap.append(listBox);
    wrap.append(emptyBox);
    scroll.append(wrap);
    // Limit the scroll area to the screen, otherwise the list never scrolls
    scroll.minus();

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

    function setEpisodeWatched(release, ep, on) {
      var tl = buildEpisodeTimeline(release, ep);
      var dur = ep.duration || 1;
      if (Lampa.Timeline && typeof Lampa.Timeline.update === 'function') {
        Lampa.Timeline.update({ hash: tl.hash, percent: on ? 100 : 0, time: on ? dur : 0, duration: dur });
      }
    }

    function renderBar() {
      barBox.empty();

      if (currentRelease) {
        var relId = String(currentRelease.id);
        var seenAll = marks.isWatched(relId);
        var watchBtn = $('<div class="albf-btn selector">' + (seenAll ? 'Просмотрено ✓' : 'Отметить просмотренным') + '</div>');
        watchBtn.on('hover:focus', function (e) {
          lastFocused = e.target;
          scroll.update(watchBtn, true);
        });
        watchBtn.on('hover:enter', function () {
          var on = !marks.isWatched(relId);
          for (var i = 0; i < currentRelease.episodes.length; i++) setEpisodeWatched(currentRelease, currentRelease.episodes[i], on);
          marks.setWatched(relId, on);
          Lampa.Noty.show(on ? 'Все серии отмечены как просмотренные' : 'Отметки сняты');
          renderBar();
          lastFocused = barBox.children()[0];
          setFocusCollection();
        });
        barBox.append(watchBtn);
      }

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

    function hasSeason(id) {
      for (var i = 0; i < seasons.length; i++) {
        if (seasons[i].id === id) return true;
      }
      return false;
    }

    function renderSeasons() {
      seasonsBox.empty();
      if (seasons.length < 2 || !currentRelease || !hasSeason(currentRelease.id)) return;

      for (var i = 0; i < seasons.length; i++) {
        (function (season) {
          var active = season.id === currentRelease.id;
          var btn = $('<div class="albf-btn selector' + (active ? ' albf-btn-on' : '') + '" data-season="' + escapeHtml(season.id) + '">' + escapeHtml(season.label) + '</div>');
          btn.on('hover:focus', function () {
            lastFocused = btn[0];
            scroll.update(btn, true);
          });
          btn.on('hover:enter', function () {
            if (season.id !== currentRelease.id) loadReleaseById(season.id, true);
          });
          seasonsBox.append(btn);
        })(seasons[i]);
      }
    }

    function loadSeasons(release) {
      if (hasSeason(release.id)) return;
      seasons = [];
      seasonsNetwork.clear();
      requestWithFallback(
        seasonsNetwork,
        function (host) {
          return buildFranchiseUrl(host, release.id);
        },
        function (json) {
          if (destroyed || !currentRelease || currentRelease.id !== release.id) return;
          seasons = parseSeasons(json);
          if (seasons.length) marks.remember(String(release.id), { fs: seasons.length });
          renderSeasons();
          var active = Lampa.Activity.active();
          var enabled = Lampa.Controller.enabled();
          if (active && active.activity === self.activity && enabled && enabled.name === 'content') setFocusCollection();
        },
        function () {}
      );
    }

    function renderRelease(release, focusSeason) {
      currentRelease = release;
      marks.opened(String(release.id));
      marks.remember(String(release.id), {
        id: release.id, alias: release.alias, title: release.title, original: release.original, year: release.year,
        type: release.type, episodes_total: release.episodes_total, is_ongoing: release.is_ongoing,
        poster: release.poster, genres: release.genres, n: release.episodes.length
      });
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
      renderSeasons();
      if (focusSeason) lastFocused = seasonsBox.find('.albf-btn-on')[0] || null;
      loadSeasons(release);
      if (marks.isWatched(String(release.id))) {
        // Релиз отметили в каталоге: серии тоже считаются просмотренными
        var anySeen = false;
        for (var q = 0; q < release.episodes.length; q++) if ((buildEpisodeTimeline(release, release.episodes[q]).percent || 0) > 0) anySeen = true;
        if (!anySeen) for (var q2 = 0; q2 < release.episodes.length; q2++) setEpisodeWatched(release, release.episodes[q2], true);
      }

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
          marks.bind(String(release.id), timeline.hash, ep.ordinal + ' серия');
          var epEl = $(
            '<div class="albf-ep selector">' +
              '<div class="albf-ep-top">' +
                '<div class="albf-ep-title">' + escapeHtml(epTitle) + '</div>' +
                '<div class="albf-ep-right">' + escapeHtml(rightParts.join(' • ')) + '</div>' +
              '</div>' +
              marks.rowHtml(String(release.id), timeline.hash) +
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
            var seen = (buildEpisodeTimeline(release, ep).percent || 0) >= 90;
            Lampa.Select.show({
              title: epTitle,
              items: [
                { title: seen ? 'Снять отметку «Просмотрено»' : 'Отметить серию просмотренной', act: 'seen' },
                { title: 'Выбрать качество', act: 'quality' }
              ],
              onSelect: function (it) {
                if (it.act === 'quality') return openEpisodeQualitySelect(release, idx);
                setEpisodeWatched(release, ep, !seen);
                if (!seen) marks.played(String(release.id), timeline.hash, ep.ordinal + ' серия');
                Lampa.Controller.toggle('content');
              },
              onBack: function () { Lampa.Controller.toggle('content'); }
            });
          });

          listBox.append(epEl);
        })(release.episodes[i], i);
      }

      setFocusCollection();
      Lampa.Controller.toggle('content');
    }

    function loadReleaseById(id, focusSeason) {
      if (destroyed) return;
      var request = ++requestId;
      network.clear();
      setLoader(true);
      emptyBox.hide();

      requestWithFallback(
        network,
        function (host) {
          return buildReleaseUrl(host, id);
        },
        function (json, host) {
          if (destroyed || request !== requestId) return;
          setLoader(false);

          var parsed = parseReleaseResponse(json, host);
          if (!parsed) {
            Lampa.Noty.show('Не удалось разобрать данные релиза');
            emptyBox.text('Релиз не найден.').show();
            renderBar();
            setFocusCollection();
            Lampa.Controller.toggle('content');
            return;
          }

          renderRelease(parsed, focusSeason);
        },
        function (errMsg) {
          if (destroyed || request !== requestId) return;
          setLoader(false);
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
      seasonsNetwork.clear();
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
    marks.listen();
    if (Lampa.Notice && Lampa.Notice.listener) {
      Lampa.Notice.listener.follow('select', function (e) {
        var el = e && e.element;
        if (!el || !el.albf_release) return;
        try { Lampa.Notice.close(); } catch (er) {}
        Lampa.Activity.push({ url: '', title: el.title || PLUGIN_NAME, component: 'anilibria_fun_release', release_id: el.albf_release, page: 1 });
      });
    }
    setTimeout(checkUpdates, 15000);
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
