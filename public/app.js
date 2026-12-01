(function () {
  "use strict";

  var PAGE_SIZE = 60;
  var RTL_LANGS = { ar: true, fa: true, he: true };

  // Native language names, keyed by ISO 639-1. Falls back to the code itself.
  var LANG_NAMES = {
    en: "English",
    fr: "Français",
    de: "Deutsch",
    es: "Español",
    zh: "中文",
    ar: "العربية",
    ru: "Русский",
    ja: "日本語",
    ko: "한국어",
    pt: "Português",
    it: "Italiano",
    nl: "Nederlands",
    pl: "Polski",
    tr: "Türkçe",
    el: "Ελληνικά",
    hi: "हिन्दी",
    fa: "فارسی",
    he: "עברית",
    sv: "Svenska",
    no: "Norsk",
    da: "Dansk",
    fi: "Suomi",
    cs: "Čeština",
    ro: "Română",
    hu: "Magyar",
    uk: "Українська",
    th: "ไทย",
    vi: "Tiếng Việt",
    id: "Bahasa Indonesia",
    lb: "Lëtzebuergesch"
  };

  // Site UI languages. Every item carries machine translations for these
  // (item.translations, produced by the fetcher); the original text is used
  // when the item's own language matches, or as fallback.
  var SITE_LANGS = ["lb", "de", "fr", "en"];

  var UI_STRINGS = {
    en: {
      tabSaved: "Saved",
      filtersLabel: "Filters",
      sourceLabel: "Source",
      stats: { stories: "stories", languages: "languages", outlets: "outlets", updated: "updated" },
      coverageTitle: "Who’s writing about Luxembourg",
      coverageHint: "Stories by language. Select a bar to filter the feed.",
      groups: { today: "Today", yesterday: "Yesterday", week: "This week", earlier: "Earlier" },
      saveStory: "Save story",
      unsaveStory: "Remove from saved",
      shareStory: "Share",
      linkCopied: "Link copied",
      rssSubscribe: "Subscribe via RSS",
      topStory: "Top story",
      heroLabel: "Top stories",
      savedEmpty: "No saved stories yet. Use the bookmark on a card to save it.",
      mastheadTitle: "Luxembourg in the world’s news",
      tagline: "Luxembourg in the world’s news",
      tabs: { all: "All", article: "Articles", video: "Videos", tiktok: "TikTok", movie: "Movies" },
      searchPlaceholder: "Search titles, summaries, sources…",
      searchLabel: "Search news",
      allSources: "All sources",
      langLabel: "Language",
      topicLabel: "Topic",
      allLanguages: "All languages",
      allTopics: "All topics",
      lastUpdated: "Last updated:",
      results: "Showing {shown} of {total} results",
      noResults: "0 results",
      loading: "Loading news…",
      loadError: "We couldn’t load the news feed right now.",
      tryAgain: "Try again",
      empty: "No items match your filters.",
      clearFilters: "Clear filters",
      loadMore: "Load more",
      dark: "Dark",
      light: "Light",
      justNow: "just now",
      timeAgo: "{v} ago",
      translatedFrom: "Translated from {lang}",
      footer:
        "Lëtz World aggregates public news coverage of Luxembourg from outlets outside Luxembourg. Not affiliated with any government or media outlet. Links go to original sources.",
      topics: {
        politics: "Politics", economy: "Economy", finance: "Finance", eu: "EU",
        sport: "Sport", culture: "Culture", travel: "Travel", tech: "Tech", other: "Other"
      }
    },
    lb: {
      tabSaved: "Gespäichert",
      filtersLabel: "Filteren",
      sourceLabel: "Quell",
      stats: { stories: "Artikelen", languages: "Sproochen", outlets: "Medien", updated: "aktualiséiert" },
      coverageTitle: "Wien schreift iwwer Lëtzebuerg",
      coverageHint: "Artikelen no Sprooch. Klick op e Balken fir de Fil ze filteren.",
      groups: { today: "Haut", yesterday: "Gëschter", week: "Dës Woch", earlier: "Méi fréi" },
      saveStory: "Artikel späicheren",
      unsaveStory: "Aus de Gespäicherte réckelen",
      shareStory: "Deelen",
      linkCopied: "Link kopéiert",
      rssSubscribe: "Iwwer RSS abonnéieren",
      topStory: "Top-Artikel",
      heroLabel: "Top-Artikelen",
      savedEmpty: "Nach keng Artikelen gespäichert. Benotzt de Lieszeechen op enger Kaart.",
      mastheadTitle: "Lëtzebuerg an de Weltnoriichten",
      tagline: "Lëtzebuerg an de Weltnoriichten",
      tabs: { all: "Alles", article: "Artikelen", video: "Videoen", tiktok: "TikTok", movie: "Filmer" },
      searchPlaceholder: "Titelen, Resuméen, Quelle sichen…",
      searchLabel: "News sichen",
      allSources: "All Quellen",
      langLabel: "Sprooch",
      topicLabel: "Thema",
      allLanguages: "All Sproochen",
      allTopics: "All Themen",
      lastUpdated: "Fir d’lescht aktualiséiert:",
      results: "{shown} vun {total} Resultater",
      noResults: "0 Resultater",
      loading: "D’News gi gelueden…",
      loadError: "D’News konnten elo net geluede ginn.",
      tryAgain: "Nach eng Kéier probéieren",
      empty: "Keng Resultater fir är Filteren.",
      clearFilters: "Filtere läschen",
      loadMore: "Méi lueden",
      dark: "Donkel",
      light: "Hell",
      justNow: "elo grad",
      timeAgo: "virun {v}",
      translatedFrom: "Iwwersat aus: {lang}",
      footer:
        "Lëtz World sammelt öffentlech Noriichten iwwer Lëtzebuerg vu Medien ausserhalb vu Lëtzebuerg. Keng Affiliatioun mat enger Regierung oder engem Medium. D’Linke féieren op d’Originalquellen.",
      topics: {
        politics: "Politik", economy: "Wirtschaft", finance: "Finanzen", eu: "EU",
        sport: "Sport", culture: "Kultur", travel: "Reesen", tech: "Tech", other: "Aneres"
      }
    },
    de: {
      tabSaved: "Gespeichert",
      filtersLabel: "Filter",
      sourceLabel: "Quelle",
      stats: { stories: "Meldungen", languages: "Sprachen", outlets: "Medien", updated: "aktualisiert" },
      coverageTitle: "Wer schreibt über Luxemburg",
      coverageHint: "Meldungen nach Sprache. Balken anklicken, um den Feed zu filtern.",
      groups: { today: "Heute", yesterday: "Gestern", week: "Diese Woche", earlier: "Früher" },
      saveStory: "Meldung speichern",
      unsaveStory: "Aus Gespeicherten entfernen",
      shareStory: "Teilen",
      linkCopied: "Link kopiert",
      rssSubscribe: "Per RSS abonnieren",
      topStory: "Top-Meldung",
      heroLabel: "Top-Meldungen",
      savedEmpty: "Noch nichts gespeichert. Mit dem Lesezeichen auf einer Karte speichern.",
      mastheadTitle: "Luxemburg in den Nachrichten der Welt",
      tagline: "Luxemburg in den Nachrichten der Welt",
      tabs: { all: "Alle", article: "Artikel", video: "Videos", tiktok: "TikTok", movie: "Filme" },
      searchPlaceholder: "Titel, Zusammenfassungen, Quellen durchsuchen…",
      searchLabel: "Nachrichten durchsuchen",
      allSources: "Alle Quellen",
      langLabel: "Sprache",
      topicLabel: "Thema",
      allLanguages: "Alle Sprachen",
      allTopics: "Alle Themen",
      lastUpdated: "Zuletzt aktualisiert:",
      results: "{shown} von {total} Ergebnissen",
      noResults: "0 Ergebnisse",
      loading: "Nachrichten werden geladen…",
      loadError: "Die Nachrichten konnten gerade nicht geladen werden.",
      tryAgain: "Erneut versuchen",
      empty: "Keine Treffer für Ihre Filter.",
      clearFilters: "Filter zurücksetzen",
      loadMore: "Mehr laden",
      dark: "Dunkel",
      light: "Hell",
      justNow: "gerade eben",
      timeAgo: "vor {v}",
      translatedFrom: "Übersetzt aus: {lang}",
      footer:
        "Lëtz World sammelt öffentliche Berichterstattung über Luxemburg von Medien außerhalb Luxemburgs. Keine Verbindung zu Regierungen oder Medienhäusern. Links führen zu den Originalquellen.",
      topics: {
        politics: "Politik", economy: "Wirtschaft", finance: "Finanzen", eu: "EU",
        sport: "Sport", culture: "Kultur", travel: "Reisen", tech: "Tech", other: "Sonstiges"
      }
    },
    fr: {
      tabSaved: "Enregistrés",
      filtersLabel: "Filtres",
      sourceLabel: "Source",
      stats: { stories: "articles", languages: "langues", outlets: "médias", updated: "mis à jour" },
      coverageTitle: "Qui parle du Luxembourg",
      coverageHint: "Articles par langue. Cliquez sur une barre pour filtrer le fil.",
      groups: { today: "Aujourd’hui", yesterday: "Hier", week: "Cette semaine", earlier: "Plus ancien" },
      saveStory: "Enregistrer l’article",
      unsaveStory: "Retirer des enregistrés",
      shareStory: "Partager",
      linkCopied: "Lien copié",
      rssSubscribe: "S’abonner via RSS",
      topStory: "À la une",
      heroLabel: "À la une",
      savedEmpty: "Aucun article enregistré. Utilisez le marque-page d’une carte.",
      mastheadTitle: "Le Luxembourg dans la presse mondiale",
      tagline: "Le Luxembourg dans la presse mondiale",
      tabs: { all: "Tout", article: "Articles", video: "Vidéos", tiktok: "TikTok", movie: "Films" },
      searchPlaceholder: "Rechercher titres, résumés, sources…",
      searchLabel: "Rechercher",
      allSources: "Toutes les sources",
      langLabel: "Langue",
      topicLabel: "Sujet",
      allLanguages: "Toutes les langues",
      allTopics: "Tous les sujets",
      lastUpdated: "Dernière mise à jour :",
      results: "{shown} résultats sur {total}",
      noResults: "0 résultat",
      loading: "Chargement des actualités…",
      loadError: "Impossible de charger les actualités pour le moment.",
      tryAgain: "Réessayer",
      empty: "Aucun résultat pour vos filtres.",
      clearFilters: "Effacer les filtres",
      loadMore: "Charger plus",
      dark: "Sombre",
      light: "Clair",
      justNow: "à l’instant",
      timeAgo: "il y a {v}",
      translatedFrom: "Traduit depuis : {lang}",
      footer:
        "Lëtz World agrège la couverture médiatique publique du Luxembourg par des médias hors du Luxembourg. Aucune affiliation avec un gouvernement ou un média. Les liens mènent aux sources originales.",
      topics: {
        politics: "Politique", economy: "Économie", finance: "Finance", eu: "UE",
        sport: "Sport", culture: "Culture", travel: "Voyage", tech: "Tech", other: "Autre"
      }
    }
  };

  function t() {
    return UI_STRINGS[state.uiLang] || UI_STRINGS.en;
  }

  function topicLabel(topic) {
    return t().topics[topic] || capitalize(topic);
  }

  // Returns the display text for an item in the current site language.
  // Order: item.lang == UI lang -> original; fetcher translation; client-side
  // (cached) translation; else original.
  // Movies: the title is a film name (kept as is); the quoted subtitle line
  // in `summary` is what gets translated.
  function textFor(item) {
    var orig = { title: item.title || "", summary: item.summary || "", translated: false };
    if (item.lang === state.uiLang) return orig;
    var tr = item.translations && item.translations[state.uiLang];
    var isMovie = item.type === "movie";
    if (tr && (isMovie ? tr.summary : tr.title)) {
      return {
        title: isMovie ? orig.title : tr.title,
        summary: tr.summary || orig.summary,
        translated: true
      };
    }
    var c = getClientTr(item);
    if (c) {
      return {
        title: isMovie ? orig.title : c.t || orig.title,
        summary: isMovie ? c.s || orig.summary : orig.summary,
        translated: true
      };
    }
    return orig;
  }

  // Minimal ISO 3166-1 alpha-2 -> flag emoji converter (regional indicator symbols).
  function flagEmoji(countryCode) {
    if (!countryCode || countryCode.length !== 2) return "";
    var code = countryCode.toUpperCase();
    var A = 0x1f1e6;
    var chars = [];
    for (var i = 0; i < 2; i++) {
      var c = code.charCodeAt(i) - 65;
      if (c < 0 || c > 25) return "";
      chars.push(String.fromCodePoint(A + c));
    }
    return chars.join("");
  }

  function langName(code) {
    if (!code) return "Unknown";
    return LANG_NAMES[code] || code.toUpperCase();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  var LB_UNITS = {
    minute: ["Minutt", "Minutten"], hour: ["Stonn", "Stonnen"], day: ["Dag", "Deeg"],
    week: ["Woch", "Woochen"], month: ["Mount", "Méint"], year: ["Joer", "Joer"]
  };

  function formatAgo(n, unit) {
    if (state.uiLang === "lb" || typeof Intl === "undefined" || !Intl.RelativeTimeFormat) {
      var w = LB_UNITS[unit][n === 1 ? 0 : 1];
      return t().timeAgo.replace("{v}", n + " " + w);
    }
    try {
      return new Intl.RelativeTimeFormat(state.uiLang, { numeric: "always", style: "long" }).format(-n, unit);
    } catch (e) {
      return t().timeAgo.replace("{v}", n + " " + unit);
    }
  }

  function relativeTime(iso, now) {
    var then = new Date(iso).getTime();
    if (isNaN(then)) return "";
    var diffMs = now - then;
    if (diffMs < 0) diffMs = 0;
    var sec = Math.round(diffMs / 1000);
    if (sec < 60) return t().justNow;
    var min = Math.round(sec / 60);
    if (min < 60) return formatAgo(min, "minute");
    var hr = Math.round(min / 60);
    if (hr < 24) return formatAgo(hr, "hour");
    var day = Math.round(hr / 24);
    if (day < 7) return formatAgo(day, "day");
    if (day < 30) return formatAgo(Math.round(day / 7), "week");
    if (day < 365) return formatAgo(Math.round(day / 30), "month");
    return formatAgo(Math.round(day / 365), "year");
  }

  function formatAbsolute(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try {
      return d.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return d.toISOString();
    }
  }


  // ---------------- State ----------------

  var state = {
    allItems: [],
    byId: {},
    filtered: [],
    heroIds: {},
    visibleCount: PAGE_SIZE,
    type: "all",
    lang: "",
    topic: "",
    source: "",
    query: "",
    uiLang: "lb",
    generatedAt: null,
    saved: []
  };

  var els = {};

  function cacheEls() {
    els.grid = document.getElementById("card-grid");
    els.loadingState = document.getElementById("loading-state");
    els.errorState = document.getElementById("error-state");
    els.emptyState = document.getElementById("empty-state");
    els.loadMoreWrap = document.getElementById("load-more-wrap");
    els.loadMoreBtn = document.getElementById("load-more-btn");
    els.retryBtn = document.getElementById("retry-btn");
    els.clearFiltersBtn = document.getElementById("clear-filters-btn");
    els.resultsInfo = document.getElementById("results-info");
    els.lastUpdated = document.getElementById("last-updated");
    els.searchInput = document.getElementById("search-input");
    els.searchLabel = document.getElementById("search-label");
    els.sourceSelect = document.getElementById("source-select");
    els.sourceLabel = document.getElementById("source-label");
    els.langChipsList = document.getElementById("lang-chips-list");
    els.topicChipsList = document.getElementById("topic-chips-list");
    els.typeTabs = document.querySelectorAll(".tab");
    els.themeToggle = document.getElementById("theme-toggle");
    els.langSwitchBtns = document.querySelectorAll("#lang-switch .lang-btn");
    els.tagline = document.getElementById("brand-tagline");
    els.footerText = document.getElementById("footer-text");
    els.rssLink = document.getElementById("rss-link");
    els.langChipsLabel = document.getElementById("lang-chips-label");
    els.topicChipsLabel = document.getElementById("topic-chips-label");
    els.loadingText = document.getElementById("loading-text");
    els.errorText = document.getElementById("error-text");
    els.emptyText = document.getElementById("empty-text");
    els.mastheadTitle = document.getElementById("masthead-title");
    els.statStories = document.getElementById("stat-stories");
    els.statLanguages = document.getElementById("stat-languages");
    els.statOutlets = document.getElementById("stat-outlets");
    els.hero = document.getElementById("hero");
    els.coverage = document.getElementById("coverage");
    els.coverageTitle = document.getElementById("coverage-title");
    els.coverageHint = document.getElementById("coverage-hint");
    els.coverageList = document.getElementById("coverage-list");
    els.filtersBtn = document.getElementById("filters-btn");
    els.filtersBtnLabel = document.getElementById("filters-btn-label");
    els.filtersBadge = document.getElementById("filters-badge");
    els.filtersPanel = document.getElementById("filters-panel");
    els.filtersClearBtn = document.getElementById("filters-clear-btn");
    els.toast = document.getElementById("toast");
  }

  // ---------------- localStorage helpers (always guarded) ----------------

  function lsGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function lsSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* ignore */
    }
  }

  // ---------------- Site language (UI language) ----------------

  function initUiLang() {
    var stored = lsGet("letzworld-lang");
    state.uiLang = SITE_LANGS.indexOf(stored) !== -1 ? stored : "lb";
    applyUiLang();

    els.langSwitchBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.dataset.uilang === state.uiLang) return;
        state.uiLang = btn.dataset.uilang;
        lsSet("letzworld-lang", state.uiLang);
        applyUiLang();
        updateStats();
        buildCoverage();
        applyFilters(); // re-filter (search matches translations) + re-render cards
      });
    });
  }

  function updateTabLabels() {
    var s = t();
    els.typeTabs.forEach(function (tab) {
      var type = tab.dataset.type;
      if (type === "saved") {
        var n = savedCount();
        tab.textContent = s.tabSaved + (n ? " (" + n + ")" : "");
      } else {
        tab.textContent = s.tabs[type] || type;
      }
    });
  }

  function applyUiLang() {
    var s = t();
    document.documentElement.lang = state.uiLang;
    els.langSwitchBtns.forEach(function (btn) {
      var active = btn.dataset.uilang === state.uiLang;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    els.tagline.textContent = s.tagline;
    els.mastheadTitle.textContent = s.mastheadTitle;
    els.footerText.textContent = s.footer;
    els.rssLink.textContent = "📡 " + s.rssSubscribe;
    els.rssLink.href = "feed-" + state.uiLang + ".xml";
    els.langChipsLabel.textContent = s.langLabel;
    els.topicChipsLabel.textContent = s.topicLabel;
    els.sourceLabel.textContent = s.sourceLabel;
    els.loadingText.textContent = s.loading;
    els.errorText.textContent = s.loadError;
    els.emptyText.textContent = s.empty;
    els.retryBtn.textContent = s.tryAgain;
    els.clearFiltersBtn.textContent = s.clearFilters;
    els.filtersClearBtn.textContent = s.clearFilters;
    els.loadMoreBtn.textContent = s.loadMore;
    els.searchInput.placeholder = s.searchPlaceholder;
    els.searchLabel.textContent = s.searchLabel;
    els.filtersBtnLabel.textContent = s.filtersLabel;
    els.coverageTitle.textContent = s.coverageTitle;
    els.coverageHint.textContent = s.coverageHint;
    els.hero.setAttribute("aria-label", s.heroLabel);
    document.getElementById("stat-stories-label").textContent = s.stats.stories;
    document.getElementById("stat-languages-label").textContent = s.stats.languages;
    document.getElementById("stat-outlets-label").textContent = s.stats.outlets;
    document.getElementById("stat-updated-label").textContent = s.stats.updated;

    updateTabLabels();

    var allSourcesOpt = els.sourceSelect.querySelector('option[value=""]');
    if (allSourcesOpt) allSourcesOpt.textContent = s.allSources;
    var allLangsChip = els.langChipsList.querySelector('[data-lang=""]');
    if (allLangsChip) allLangsChip.textContent = s.allLanguages;
    var allTopicsChip = els.topicChipsList.querySelector('[data-topic=""]');
    if (allTopicsChip) allTopicsChip.textContent = s.allTopics;
    els.topicChipsList.querySelectorAll(".chip[data-topic]").forEach(function (chip) {
      if (chip.dataset.topic && chip.dataset.count) {
        chip.textContent = topicLabel(chip.dataset.topic) + " (" + chip.dataset.count + ")";
      }
    });

    updateThemeToggleLabel();
    renderLastUpdated(state.generatedAt);
  }

  // ---------------- Theme ----------------

  function initTheme() {
    var stored = lsGet("letzworld-theme");
    if (stored === "dark" || stored === "light") {
      applyTheme(stored);
    } else {
      applyTheme(null);
    }

    els.themeToggle.addEventListener("click", function () {
      var current = document.documentElement.getAttribute("data-theme");
      var prefersDark =
        window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      var effectiveDark = current ? current === "dark" : prefersDark;
      var next = effectiveDark ? "light" : "dark";
      applyTheme(next);
      lsSet("letzworld-theme", next);
    });
  }

  function applyTheme(theme) {
    if (theme === "dark" || theme === "light") {
      document.documentElement.setAttribute("data-theme", theme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    updateThemeToggleLabel();
  }

  function updateThemeToggleLabel() {
    var current = document.documentElement.getAttribute("data-theme");
    var prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var effectiveDark = current ? current === "dark" : prefersDark;
    var icon = els.themeToggle.querySelector(".theme-icon");
    var label = els.themeToggle.querySelector(".theme-label");
    if (effectiveDark) {
      icon.textContent = "☀️";
      label.textContent = t().light;
      els.themeToggle.setAttribute("aria-pressed", "true");
    } else {
      icon.textContent = "🌙";
      label.textContent = t().dark;
      els.themeToggle.setAttribute("aria-pressed", "false");
    }
  }

  // ---------------- Saved stories ----------------

  function loadSaved() {
    try {
      var arr = JSON.parse(lsGet("lw-saved") || "[]");
      state.saved = Array.isArray(arr) ? arr.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) {
      state.saved = [];
    }
  }

  function isSaved(id) {
    return state.saved.indexOf(id) !== -1;
  }

  function savedCount() {
    return state.saved.filter(function (id) { return state.byId[id]; }).length;
  }

  function toggleSaved(item) {
    var i = state.saved.indexOf(item.id);
    if (i === -1) state.saved.push(item.id);
    else state.saved.splice(i, 1);
    lsSet("lw-saved", JSON.stringify(state.saved));
    updateTabLabels();
    if (state.type === "saved") {
      applyFilters();
      return;
    }
    document.querySelectorAll(".save-btn").forEach(function (btn) {
      if (btn.dataset.id === item.id) refreshSaveButton(btn, item.id);
    });
  }

  function refreshSaveButton(btn, id) {
    var saved = isSaved(id);
    btn.setAttribute("aria-pressed", saved ? "true" : "false");
    btn.setAttribute("aria-label", saved ? t().unsaveStory : t().saveStory);
    btn.title = saved ? t().unsaveStory : t().saveStory;
    btn.classList.toggle("is-saved", saved);
  }

  var toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 2200);
  }

  function shareItem(item) {
    var url = item.url;
    if (!url) return;
    var title = textFor(item).title || item.title || "";
    if (navigator.share) {
      navigator.share({ title: title, url: url }).catch(function () { /* cancelled */ });
      return;
    }
    var done = function () { showToast(t().linkCopied); };
    var legacy = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        done();
      } catch (e) {
        /* ignore */
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, legacy);
    } else {
      legacy();
    }
  }

  // ---------------- Data loading ----------------

  function loadData() {
    setState("loading");
    fetch("data/items.json", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.items)) throw new Error("Malformed data");
        state.allItems = data.items.filter(Boolean).sort(function (a, b) {
          return new Date(b.publishedAt) - new Date(a.publishedAt);
        });
        state.byId = {};
        state.allItems.forEach(function (it) {
          if (it.id) state.byId[it.id] = it;
        });
        state.generatedAt = data.generatedAt || null;
        renderLastUpdated(data.generatedAt);
        resetFilterOptions();
        buildFilterOptions(state.allItems);
        updateStats();
        buildCoverage();
        updateTabLabels();
        setState("ready");
        applyFilters();
      })
      .catch(function (err) {
        console.error("Failed to load items.json:", err);
        setState("error");
      });
  }

  function formatNumber(n) {
    try {
      return n.toLocaleString(state.uiLang);
    } catch (e) {
      return String(n);
    }
  }

  function updateStats() {
    var langs = {};
    var sources = {};
    state.allItems.forEach(function (it) {
      if (it.lang) langs[it.lang] = 1;
      if (it.source) sources[it.source] = 1;
    });
    els.statStories.textContent = formatNumber(state.allItems.length);
    els.statLanguages.textContent = formatNumber(Object.keys(langs).length);
    els.statOutlets.textContent = formatNumber(Object.keys(sources).length);
  }

  function renderLastUpdated(generatedAt) {
    if (!generatedAt) {
      els.lastUpdated.textContent = "–";
      return;
    }
    state.generatedAt = generatedAt;
    var rel = relativeTime(generatedAt, Date.now());
    els.lastUpdated.textContent = rel || formatAbsolute(generatedAt) || generatedAt;
    els.lastUpdated.setAttribute("title", formatAbsolute(generatedAt) || generatedAt);
  }

  function setState(mode) {
    els.loadingState.hidden = mode !== "loading";
    els.errorState.hidden = mode !== "error";
    if (mode === "loading" || mode === "error") {
      els.grid.innerHTML = "";
      els.hero.hidden = true;
      els.hero.innerHTML = "";
      els.coverage.hidden = true;
      els.emptyState.hidden = true;
      els.loadMoreWrap.hidden = true;
      els.resultsInfo.textContent = "";
    }
  }

  // ---------------- Filter option building ----------------

  function resetFilterOptions() {
    els.langChipsList.querySelectorAll(".chip:not([data-lang=''])").forEach(function (c) { c.remove(); });
    els.topicChipsList.querySelectorAll(".chip:not([data-topic=''])").forEach(function (c) { c.remove(); });
    els.sourceSelect.querySelectorAll("option:not([value=''])").forEach(function (o) { o.remove(); });
  }

  function buildFilterOptions(items) {
    var langs = {};
    var topics = {};
    var sources = {};

    items.forEach(function (item) {
      if (item.lang) langs[item.lang] = (langs[item.lang] || 0) + 1;
      (item.topics || []).forEach(function (tp) {
        topics[tp] = (topics[tp] || 0) + 1;
      });
      if (item.source) sources[item.source] = (sources[item.source] || 0) + 1;
    });

    var langCodes = Object.keys(langs).sort(function (a, b) {
      return langName(a).localeCompare(langName(b));
    });
    var topicNames = Object.keys(topics).sort();
    var sourceNames = Object.keys(sources).sort(function (a, b) {
      return a.localeCompare(b);
    });

    var langFrag = document.createDocumentFragment();
    langCodes.forEach(function (code) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.dataset.lang = code;
      btn.setAttribute("aria-pressed", "false");
      btn.textContent = langName(code) + " (" + langs[code] + ")";
      langFrag.appendChild(btn);
    });
    els.langChipsList.appendChild(langFrag);

    var topicFrag = document.createDocumentFragment();
    topicNames.forEach(function (topic) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.dataset.topic = topic;
      btn.dataset.count = topics[topic];
      btn.setAttribute("aria-pressed", "false");
      btn.textContent = topicLabel(topic) + " (" + topics[topic] + ")";
      topicFrag.appendChild(btn);
    });
    els.topicChipsList.appendChild(topicFrag);

    var sourceFrag = document.createDocumentFragment();
    sourceNames.forEach(function (source) {
      var opt = document.createElement("option");
      opt.value = source;
      opt.textContent = source + " (" + sources[source] + ")";
      sourceFrag.appendChild(opt);
    });
    els.sourceSelect.appendChild(sourceFrag);
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  // ---------------- Coverage by language ----------------

  var COVERAGE_MAX = 8;

  function buildCoverage() {
    var counts = {};
    state.allItems.forEach(function (it) {
      if (it.lang) counts[it.lang] = (counts[it.lang] || 0) + 1;
    });
    var codes = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    if (!codes.length) {
      els.coverage.hidden = true;
      return;
    }
    var shown = codes.slice(0, COVERAGE_MAX);
    var max = counts[shown[0]] || 1;
    els.coverageList.innerHTML = "";
    shown.forEach(function (code) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cov-row";
      btn.dataset.lang = code;
      btn.setAttribute("aria-pressed", "false");
      var name = document.createElement("span");
      name.className = "cov-name";
      name.textContent = langName(code);
      var track = document.createElement("span");
      track.className = "cov-track";
      track.setAttribute("aria-hidden", "true");
      var bar = document.createElement("span");
      bar.className = "cov-bar";
      bar.style.width = Math.max(3, Math.round((counts[code] / max) * 100)) + "%";
      track.appendChild(bar);
      var num = document.createElement("span");
      num.className = "cov-count";
      num.textContent = formatNumber(counts[code]);
      btn.appendChild(name);
      btn.appendChild(track);
      btn.appendChild(num);
      li.appendChild(btn);
      els.coverageList.appendChild(li);
    });
    els.coverage.hidden = false;
    syncFilterControls();
  }

  // ---------------- Filtering ----------------

  function activeFilterCount() {
    return (state.lang ? 1 : 0) + (state.topic ? 1 : 0) + (state.source ? 1 : 0);
  }

  function isDefaultView() {
    return state.type === "all" && !activeFilterCount() && !state.query.trim();
  }

  function cssEsc(v) {
    return String(v).replace(/["\\]/g, "\\$&");
  }

  // Keep chips, source select, coverage bars and the Filters badge in sync with state.
  function syncFilterControls() {
    var langBtn = els.langChipsList.querySelector('[data-lang="' + cssEsc(state.lang) + '"]');
    if (langBtn) setActiveChip(els.langChipsList, langBtn);
    var topicBtn = els.topicChipsList.querySelector('[data-topic="' + cssEsc(state.topic) + '"]');
    if (topicBtn) setActiveChip(els.topicChipsList, topicBtn);
    els.sourceSelect.value = state.source;
    els.coverageList.querySelectorAll(".cov-row").forEach(function (b) {
      var on = b.dataset.lang === state.lang;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var n = activeFilterCount();
    els.filtersBadge.textContent = String(n);
    els.filtersBadge.hidden = n === 0;
    els.filtersBtn.classList.toggle("has-active", n > 0);
  }

  function applyFilters() {
    var q = state.query.trim().toLowerCase();
    state.filtered = state.allItems.filter(function (item) {
      if (state.type === "saved") {
        if (!isSaved(item.id)) return false;
      } else if (state.type !== "all" && item.type !== state.type) return false;
      if (state.lang && item.lang !== state.lang) return false;
      if (state.topic && (item.topics || []).indexOf(state.topic) === -1) return false;
      if (state.source && item.source !== state.source) return false;
      if (q) {
        var tr = (item.translations && item.translations[state.uiLang]) || {};
        var ct = getClientTr(item) || {};
        var hay =
          (item.title || "").toLowerCase() +
          " " +
          (item.summary || "").toLowerCase() +
          " " +
          (tr.title || "").toLowerCase() +
          " " +
          (tr.summary || "").toLowerCase() +
          " " +
          (ct.t || "").toLowerCase() +
          " " +
          (item.source || "").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    state.visibleCount = PAGE_SIZE;
    syncFilterControls();
    renderHero();
    renderGrid();
  }

  // ---------------- Hero ----------------

  var HERO_WINDOW_MS = 48 * 3600 * 1000;

  function domainFor(item) {
    var d = item.sourceDomain;
    if (!d && item.url) {
      try {
        d = new URL(item.url).hostname;
      } catch (e) {
        d = "";
      }
    }
    d = String(d || "").replace(/^www\./, "");
    if (/(^|\.)news\.google\.com$/.test(d) || /(^|\.)bing\.com$/.test(d)) return "";
    return d;
  }

  function hueFor(str) {
    var h = 0;
    str = String(str || "");
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
    return h;
  }

  function isTikTokItem(item) {
    return item.type === "tiktok" || /tiktokcdn\.com/.test(String(item.imageUrl || ""));
  }

  // False for missing images and for signed TikTok CDN URLs that have expired
  // (those are never requested).
  function usableImage(item) {
    var u = item && item.imageUrl;
    if (!u || typeof u !== "string") return false;
    if (/tiktokcdn\.com/.test(u)) {
      var m = /[?&]x-expires=(\d+)/.exec(u);
      if (m && Number(m[1]) * 1000 < Date.now()) return false;
    }
    return true;
  }

  function buildFallback(item) {
    var box = document.createElement("div");
    box.className = "img-fallback";
    box.style.setProperty("--hue", String(hueFor(item.source || item.sourceDomain || item.lang)));
    var flag = flagEmoji(item.sourceCountry);
    if (flag) {
      var f = document.createElement("span");
      f.className = "fb-flag";
      f.setAttribute("aria-hidden", "true");
      f.textContent = flag;
      box.appendChild(f);
    }
    var row = document.createElement("span");
    row.className = "fb-row";
    var dom = domainFor(item);
    var glyph = "";
    if (item.type === "tiktok" || /(^|\.)tiktok\.com$/.test(dom)) glyph = "♪";
    else if (/(^|\.)(youtube\.com|youtu\.be)$/.test(dom) || item.type === "video") glyph = "▶";
    if (glyph) {
      var gl = document.createElement("span");
      gl.className = "fb-glyph";
      gl.setAttribute("aria-hidden", "true");
      gl.textContent = glyph;
      row.appendChild(gl);
    } else if (dom) {
      var ico = document.createElement("img");
      ico.className = "fb-icon";
      ico.alt = "";
      ico.width = 24;
      ico.height = 24;
      ico.loading = "lazy";
      ico.src = "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(dom) + "&sz=64";
      ico.addEventListener("error", function () { ico.remove(); });
      row.appendChild(ico);
    }
    var nm = document.createElement("span");
    nm.className = "fb-name";
    nm.textContent = item.source || dom || "";
    row.appendChild(nm);
    box.appendChild(row);
    return box;
  }

  // 16:9 image block; on image error the <img> is swapped for the fallback panel.
  function buildImageBlock(item, eager, onFail) {
    var wrap = document.createElement("div");
    wrap.className = "card-image";
    var img = document.createElement("img");
    img.src = item.imageUrl;
    img.alt = "";
    img.loading = eager ? "eager" : "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", function () {
      if (onFail) {
        onFail();
        return;
      }
      if (img.parentNode) {
        wrap.classList.add("is-fallback");
        img.parentNode.replaceChild(buildFallback(item), img);
      }
    });
    wrap.appendChild(img);
    return wrap;
  }

  function pickHero() {
    var now = Date.now();
    var recent = function (it) {
      var ts = new Date(it.publishedAt).getTime();
      return !isNaN(ts) && ts <= now + 3600 * 1000;
    };
    var base = state.allItems.filter(function (it) { return it.type !== "movie" && recent(it); });
    var withImg = base.filter(usableImage);
    var nonTik = withImg.filter(function (it) { return !isTikTokItem(it); });
    var pool = nonTik.length ? nonTik : withImg;
    if (!pool.length) {
      // Typographic hero: no image candidates at all.
      pool = base.filter(function (it) { return !isTikTokItem(it); });
      if (!pool.length) pool = base;
    }
    if (!pool.length) return null;
    var top = null;
    for (var i = 0; i < pool.length; i++) {
      if (now - new Date(pool[i].publishedAt).getTime() <= HERO_WINDOW_MS) {
        top = pool[i];
        break;
      }
    }
    if (!top) top = pool[0];
    var rest = pool.filter(function (it) { return it !== top; });
    var sec = [];
    var usedSources = {};
    usedSources[top.source] = 1;
    rest.forEach(function (it) {
      if (sec.length < 4 && !usedSources[it.source]) {
        sec.push(it);
        usedSources[it.source] = 1;
      }
    });
    rest.forEach(function (it) {
      if (sec.length < 4 && sec.indexOf(it) === -1) sec.push(it);
    });
    return { top: top, secondary: sec };
  }

  function buildHeroCard(item, isTop) {
    var text = textFor(item);
    var art = document.createElement("article");
    art.className = "hero-card " + (isTop ? "hero-top" : "hero-sec");
    art.dataset.id = item.id || "";

    if (usableImage(item)) {
      var media = buildImageBlock(item, isTop, function () {
        media.remove();
        art.classList.add("no-media");
      });
      media.classList.add("hero-media");
      art.appendChild(media);
    } else {
      art.classList.add("no-media");
    }

    var body = document.createElement("div");
    body.className = "hero-body";

    var meta = document.createElement("div");
    meta.className = "card-meta";
    if (isTop) {
      var lbl = document.createElement("span");
      lbl.className = "hero-kicker";
      lbl.textContent = t().topStory;
      meta.appendChild(lbl);
    }
    var src = document.createElement("span");
    src.className = "card-source";
    var flag = flagEmoji(item.sourceCountry);
    src.textContent = (flag ? flag + " " : "") + (item.source || "");
    meta.appendChild(src);
    var tm = document.createElement("time");
    tm.className = "card-dot";
    if (item.publishedAt) {
      tm.dateTime = item.publishedAt;
      tm.textContent = relativeTime(item.publishedAt, Date.now());
    }
    meta.appendChild(tm);
    var slot = document.createElement("span");
    slot.className = "tr-slot";
    meta.appendChild(slot);
    body.appendChild(meta);

    var h = document.createElement(isTop ? "h2" : "h3");
    h.className = "hero-title js-dir";
    var a = document.createElement("a");
    a.className = "js-title";
    a.href = item.url || "#";
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = text.title || "(untitled)";
    h.appendChild(a);
    body.appendChild(h);

    if (isTop && text.summary) {
      var p = document.createElement("p");
      p.className = "hero-summary js-summary js-dir";
      p.textContent = text.summary;
      body.appendChild(p);
    }
    art.appendChild(body);
    refreshContainer(art, item);
    return art;
  }

  function renderHero() {
    state.heroIds = {};
    els.hero.innerHTML = "";
    var pick = isDefaultView() ? pickHero() : null;
    if (!pick) {
      els.hero.hidden = true;
      return;
    }
    var topWrap = document.createElement("div");
    topWrap.className = "hero-main";
    topWrap.appendChild(buildHeroCard(pick.top, true));
    state.heroIds[pick.top.id] = 1;
    els.hero.appendChild(topWrap);
    if (pick.secondary.length) {
      var side = document.createElement("div");
      side.className = "hero-side";
      pick.secondary.forEach(function (it) {
        side.appendChild(buildHeroCard(it, false));
        state.heroIds[it.id] = 1;
      });
      els.hero.appendChild(side);
    }
    els.hero.classList.toggle("hero-solo", !pick.secondary.length);
    els.hero.hidden = false;
    ensureTranslations([pick.top].concat(pick.secondary));
  }

  // ---------------- Rendering ----------------

  function groupKey(item, now) {
    if (item.type === "movie") return "earlier";
    var ts = new Date(item.publishedAt).getTime();
    if (isNaN(ts)) return "earlier";
    var start = new Date(now);
    start.setHours(0, 0, 0, 0);
    var day = 86400000;
    if (ts >= start.getTime()) return "today";
    if (ts >= start.getTime() - day) return "yesterday";
    if (ts >= start.getTime() - 6 * day) return "week";
    return "earlier";
  }

  function renderGrid() {
    var now = Date.now();
    var feed = state.filtered.filter(function (it) { return !state.heroIds[it.id]; });
    if (state.type === "all" && !state.query.trim()) {
      // Within each date group: items with a usable image first (newest first),
      // then the rest (newest first). Group order stays chronological.
      var order = { today: 0, yesterday: 1, week: 2, earlier: 3 };
      var meta = new Map();
      feed.forEach(function (it, i) {
        meta.set(it, { g: order[groupKey(it, now)], img: usableImage(it) ? 0 : 1, i: i });
      });
      feed = feed.slice().sort(function (a, b) {
        var x = meta.get(a), y = meta.get(b);
        return x.g - y.g || x.img - y.img || x.i - y.i;
      });
    }
    var toShow = feed.slice(0, state.visibleCount);

    els.grid.innerHTML = "";

    if (state.filtered.length === 0) {
      els.emptyText.textContent = state.type === "saved" ? t().savedEmpty : t().empty;
      els.emptyState.hidden = false;
      els.loadMoreWrap.hidden = true;
      els.resultsInfo.textContent = t().noResults;
      return;
    }

    els.emptyState.hidden = true;

    var frag = document.createDocumentFragment();
    var lastGroup = null;
    toShow.forEach(function (item) {
      var g = groupKey(item, now);
      if (g !== lastGroup) {
        var hd = document.createElement("h2");
        hd.className = "date-group";
        hd.textContent = t().groups[g];
        frag.appendChild(hd);
        lastGroup = g;
      }
      frag.appendChild(buildCard(item, now));
    });
    els.grid.appendChild(frag);

    els.loadMoreWrap.hidden = !(state.visibleCount < feed.length);

    els.resultsInfo.textContent = t()
      .results.replace("{shown}", toShow.length)
      .replace("{total}", feed.length);

    ensureTranslations(toShow);
  }

  function makeTrTag(item) {
    var trTag = document.createElement("span");
    trTag.className = "translated-tag";
    trTag.textContent = "🌐 " + langName(item.lang);
    trTag.title =
      t().translatedFrom.replace("{lang}", langName(item.lang)) +
      (item.title ? "\n" + item.title : "");
    return trTag;
  }

  // Re-syncs text, direction and translation tag of a rendered card with textFor().
  function refreshContainer(el, item) {
    var text = textFor(item);
    var isRtl = !text.translated && RTL_LANGS[item.lang];
    el.querySelectorAll(".js-title").forEach(function (n) {
      n.textContent = text.title || "(untitled)";
      if (text.translated && item.title) n.title = item.title;
      else n.removeAttribute("title");
    });
    el.querySelectorAll(".js-summary").forEach(function (n) {
      if (text.summary) n.textContent = text.summary;
    });
    el.querySelectorAll(".js-dir").forEach(function (n) {
      if (isRtl) n.dir = "rtl";
      else n.removeAttribute("dir");
    });
    el.querySelectorAll(".tr-slot").forEach(function (slot) {
      slot.innerHTML = "";
      if (text.translated) slot.appendChild(makeTrTag(item));
    });
    el.querySelectorAll(".translate-link").forEach(function (n) {
      n.hidden = !!text.translated;
    });
  }

  function buildCard(item, now) {
    var card = document.createElement("article");
    card.className = "card";
    card.dataset.id = item.id || "";

    var text = textFor(item);

    if (usableImage(item)) card.appendChild(buildImageBlock(item, false));

    var meta = document.createElement("div");
    meta.className = "card-meta";

    if (item.type === "video") {
      var badge = document.createElement("span");
      badge.className = "video-badge";
      badge.innerHTML = "&#9658; VIDEO";
      meta.appendChild(badge);
    } else if (item.type === "movie") {
      var mbadge = document.createElement("span");
      mbadge.className = "video-badge movie-badge";
      mbadge.textContent = "🎬 " + t().tabs.movie.toUpperCase();
      meta.appendChild(mbadge);
    } else if (item.type === "tiktok") {
      var tbadge = document.createElement("span");
      tbadge.className = "video-badge tiktok-badge";
      tbadge.textContent = "♪ TIKTOK";
      meta.appendChild(tbadge);
    }

    var sourceSpan = document.createElement("span");
    sourceSpan.className = "card-source";
    var flag = flagEmoji(item.sourceCountry);
    sourceSpan.textContent = (flag ? flag + " " : "") + (item.source || "Unknown source");
    meta.appendChild(sourceSpan);

    var timeSpan = document.createElement("span");
    timeSpan.className = "card-dot";
    var timeEl = document.createElement("time");
    if (item.publishedAt) {
      timeEl.dateTime = item.publishedAt;
      if (item.type === "movie") {
        timeEl.textContent = String(new Date(item.publishedAt).getUTCFullYear());
      } else {
        timeEl.title = formatAbsolute(item.publishedAt);
        timeEl.textContent = relativeTime(item.publishedAt, now);
      }
    }
    timeSpan.appendChild(timeEl);
    meta.appendChild(timeSpan);
    card.appendChild(meta);

    var h3 = document.createElement("h3");
    h3.className = "card-title js-dir";
    var a = document.createElement("a");
    a.className = "js-title";
    a.href = item.url || "#";
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = text.title || "(untitled)";
    h3.appendChild(a);
    card.appendChild(h3);

    if (text.summary) {
      var p = document.createElement("p");
      p.className = "card-summary js-summary js-dir";
      p.textContent = text.summary;
      card.appendChild(p);
    }

    var footer = document.createElement("div");
    footer.className = "card-footer";

    var topicsWrap = document.createElement("div");
    topicsWrap.className = "card-topics";
    (item.topics || []).forEach(function (topic) {
      var tag = document.createElement("span");
      tag.className = "topic-tag";
      tag.textContent = topicLabel(topic);
      topicsWrap.appendChild(tag);
    });
    footer.appendChild(topicsWrap);

    var tools = document.createElement("div");
    tools.className = "card-tools";

    var slot = document.createElement("span");
    slot.className = "tr-slot";
    tools.appendChild(slot);

    if (item.lang && item.lang !== state.uiLang) {
      var translateLink = document.createElement("a");
      translateLink.className = "translate-link";
      translateLink.target = "_blank";
      translateLink.rel = "noopener";
      translateLink.href =
        "https://translate.google.com/?sl=auto&tl=" + state.uiLang + "&text=" +
        encodeURIComponent(item.title || "");
      translateLink.textContent = state.uiLang.toUpperCase() + " ↻";
      translateLink.setAttribute("aria-label", t().translatedFrom.replace("{lang}", langName(item.lang)));
      tools.appendChild(translateLink);
    }

    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "icon-btn save-btn";
    saveBtn.dataset.id = item.id || "";
    saveBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>';
    saveBtn.addEventListener("click", function () { toggleSaved(item); });
    refreshSaveButton(saveBtn, item.id);
    tools.appendChild(saveBtn);

    var shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "icon-btn share-btn";
    shareBtn.title = t().shareStory;
    shareBtn.setAttribute("aria-label", t().shareStory);
    shareBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v12M12 3 7 8M12 3l5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
    shareBtn.addEventListener("click", function () { shareItem(item); });
    tools.appendChild(shareBtn);

    footer.appendChild(tools);
    card.appendChild(footer);

    refreshContainer(card, item);
    return card;
  }

  // ---------------- Client-side translation fallback ----------------
  // For rendered items lacking translations[uiLang]: batch by item.lang with an
  // explicit sl=, <=20 newline-joined lines per request, cache in localStorage.

  var TR_BATCH = 20;
  var TR_CONCURRENCY = 3;
  var TR_MAX_URL = 6500;
  var trMem = {};
  var trPending = {};
  var trQueue = [];
  var trInflight = 0;
  var trFails = 0;

  function trKey(ui, id) {
    return "lw-tr-" + ui + "-" + id;
  }

  function getClientTr(item) {
    if (!item || !item.id) return null;
    var k = state.uiLang + "|" + item.id;
    if (trMem[k] !== undefined) return trMem[k];
    var raw = lsGet(trKey(state.uiLang, item.id));
    var val = null;
    if (raw) {
      try {
        val = JSON.parse(raw);
        if (!val || (!val.t && !val.s)) val = null;
      } catch (e) {
        val = null;
      }
    }
    trMem[k] = val;
    return val;
  }

  function trSourceText(item) {
    var s = item.type === "movie" ? item.summary : item.title;
    return String(s || "").replace(/\s*[\r\n]+\s*/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
  }

  function ensureTranslations(items) {
    var ui = state.uiLang;
    var byLang = {};
    var order = [];
    items.forEach(function (item) {
      if (!item || !item.id || !item.lang || item.lang === ui) return;
      if (textFor(item).translated) return;
      var key = ui + "|" + item.id;
      if (trPending[key]) return;
      if (!trSourceText(item)) return;
      trPending[key] = 1;
      if (!byLang[item.lang]) {
        byLang[item.lang] = [];
        order.push(item.lang);
      }
      byLang[item.lang].push(item);
    });
    order.forEach(function (lang) {
      var arr = byLang[lang];
      for (var i = 0; i < arr.length; i += TR_BATCH) {
        trQueue.push({ ui: ui, lang: lang, items: arr.slice(i, i + TR_BATCH) });
      }
    });
    pumpTranslations();
  }

  function pumpTranslations() {
    while (trInflight < TR_CONCURRENCY && trQueue.length && trFails < 4) {
      runBatch(trQueue.shift());
    }
  }

  function runBatch(batch) {
    trInflight++;
    var texts = batch.items.map(trSourceText);
    translateLines(batch.lang, batch.ui, texts)
      .then(function (lines) {
        trFails = 0;
        batch.items.forEach(function (item, i) {
          var out = lines[i];
          if (!out) return;
          var val = item.type === "movie" ? { s: out } : { t: out };
          trMem[batch.ui + "|" + item.id] = val;
          lsSet(trKey(batch.ui, item.id), JSON.stringify(val));
          if (state.uiLang === batch.ui) applyClientTr(item);
        });
      })
      .catch(function () {
        trFails++; // fail silently
        if (!batch.retried) {
          batch.retried = true; // one polite retry after a pause
          setTimeout(function () {
            trQueue.push(batch);
            pumpTranslations();
          }, 2000);
        } else {
          batch.items.forEach(function (item) { delete trPending[batch.ui + "|" + item.id]; });
        }
      })
      .then(function () {
        trInflight--;
        pumpTranslations();
      });
  }

  function applyClientTr(item) {
    document.querySelectorAll(".card[data-id], .hero-card[data-id]").forEach(function (el) {
      if (el.dataset.id === item.id) refreshContainer(el, item);
    });
  }

  // Translates newline-joined lines; splits the batch when Google returns a
  // different number of lines or the URL would get too long.
  function translateLines(sl, tl, texts) {
    var q = texts.join("\n");
    var url =
      "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
      encodeURIComponent(sl) + "&tl=" + encodeURIComponent(tl) + "&dt=t&q=" + encodeURIComponent(q);
    function split() {
      var mid = Math.ceil(texts.length / 2);
      return Promise.all([
        translateLines(sl, tl, texts.slice(0, mid)),
        translateLines(sl, tl, texts.slice(mid))
      ]).then(function (r) {
        return r[0].concat(r[1]);
      });
    }
    if (url.length > TR_MAX_URL && texts.length > 1) return split();
    return fetch(url)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var segs = (data && data[0]) || [];
        var joined = segs.map(function (s) { return (s && s[0]) || ""; }).join("");
        joined = joined.replace(/\n+$/, "");
        if (texts.length === 1) return [joined.replace(/\s*\n\s*/g, " ").trim()];
        var lines = joined.split("\n");
        if (lines.length !== texts.length) return split();
        return lines.map(function (l) { return l.trim(); });
      });
  }

  // ---------------- Event wiring ----------------

  function setFilter(name, value) {
    state[name] = value;
    applyFilters();
  }

  function wireEvents() {
    els.typeTabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        els.typeTabs.forEach(function (x) {
          x.classList.remove("is-active");
          x.setAttribute("aria-pressed", "false");
        });
        tab.classList.add("is-active");
        tab.setAttribute("aria-pressed", "true");
        setFilter("type", tab.dataset.type);
      });
    });

    els.langChipsList.addEventListener("click", function (e) {
      var btn = e.target.closest(".chip");
      if (!btn) return;
      setFilter("lang", btn.dataset.lang || "");
    });

    els.topicChipsList.addEventListener("click", function (e) {
      var btn = e.target.closest(".chip");
      if (!btn) return;
      setFilter("topic", btn.dataset.topic || "");
    });

    els.sourceSelect.addEventListener("change", function () {
      setFilter("source", els.sourceSelect.value);
    });

    els.coverageList.addEventListener("click", function (e) {
      var btn = e.target.closest(".cov-row");
      if (!btn) return;
      var code = btn.dataset.lang;
      setFilter("lang", state.lang === code ? "" : code);
      var target = document.querySelector(".controls-bar");
      if (target && target.scrollIntoView) {
        var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }
    });

    els.filtersBtn.addEventListener("click", function () {
      var open = els.filtersPanel.hidden;
      els.filtersPanel.hidden = !open;
      els.filtersBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });

    var searchDebounce = null;
    els.searchInput.addEventListener("input", function () {
      clearTimeout(searchDebounce);
      var value = els.searchInput.value;
      searchDebounce = setTimeout(function () {
        setFilter("query", value);
      }, 150);
    });

    els.loadMoreBtn.addEventListener("click", function () {
      state.visibleCount += PAGE_SIZE;
      renderGrid();
    });

    els.retryBtn.addEventListener("click", function () {
      loadData();
    });

    els.clearFiltersBtn.addEventListener("click", resetFilters);
    els.filtersClearBtn.addEventListener("click", resetFilters);

    if (window.matchMedia) {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      var onChange = function () {
        if (!lsGet("letzworld-theme")) updateThemeToggleLabel();
      };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
  }

  function setActiveChip(container, active) {
    container.querySelectorAll(".chip").forEach(function (chip) {
      var isActive = chip === active;
      chip.classList.toggle("is-active", isActive);
      chip.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  function resetFilters() {
    state.type = "all";
    state.lang = "";
    state.topic = "";
    state.source = "";
    state.query = "";

    els.typeTabs.forEach(function (x) {
      var isAll = x.dataset.type === "all";
      x.classList.toggle("is-active", isAll);
      x.setAttribute("aria-pressed", isAll ? "true" : "false");
    });
    els.searchInput.value = "";
    applyFilters();
  }

  // ---------------- Init ----------------

  document.addEventListener("DOMContentLoaded", function () {
    cacheEls();
    loadSaved();
    initTheme();
    initUiLang();
    wireEvents();
    loadData();
  });
})();
