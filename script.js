/* ===== Arsenal Timeline – script.js =====
   - Primary Source: Google Sheets (id, Author, title, category, date, image, excerpt, content + optional slug, keywords)
   - Secondary Source: 3 quick wire headlines via free RSS-to-JSON
   - Matches: TheSportsDB free API
*/

const CONFIG = {
  googleSheet: {
    id: "1IWcXevFNHIuhmXCp53oZdqKeb06Vo2LbAXSgqD2OgDQ",
    sheetName: "Sheet1",
  },
  validCategories: ["News", "Transfer News", "Opinion", "Match Report"],
  wireFeeds: [
    { name: "BBC Sport", url: "https://feeds.bbci.co.uk/sport/football/teams/arsenal/rss.xml" },
    { name: "Arseblog News", url: "https://arseblog.news/feed/" },
  ],
  rss2json: "https://api.rss2json.com/v1/api.json?rss_url=",
  sportsDb: {
    base: "https://www.thesportsdb.com/api/v1/json/3",
    arsenalId: "133604",
  },
  youtube: {
    channelUrl: "https://www.youtube.com/@arsenaltimeline",
    // Isi dengan Channel ID (diawali "UC..."): YouTube Studio > Settings > Channel > Advanced settings
    channelId: "",
    count: 3,
  },
  cacheMinutes: 5,
  timeoutMs: 10000,
};

/* ---------- Authors (foto taruh di img/authors/, isi username Instagram tanpa @) ---------- */
const AUTHORS = [
  { slug: "ashri", name: "Ashri", role: "Writer", photo: "img/authors/ashri.jpg", instagram: "longliveashri" },
  { slug: "dedrick", name: "Dedrick", role: "Writer", photo: "img/authors/dedrick.jpg", instagram: "dendrickfine" },
  { slug: "kharis", name: "Kharis", role: "Writer", photo: "img/authors/kharis.jpg", instagram: "kharisanugrah" },
  { slug: "nauval", name: "Nauval", role: "Writer", photo: "img/authors/nauval.jpg", instagram: "nauvalmd_" },
  { slug: "rayyan", name: "Rayyan", role: "Writer", photo: "img/authors/rayyan.jpg", instagram: "rayyangr" },
];

const STATE = {
  articles: [],
  activeCategory: "All",
  searchQuery: "",
};

const $ = (sel, root = document) => root.querySelector(sel);

function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function stripHtml(html = "") {
  const div = document.createElement("div");
  div.innerHTML = html;
  return (div.textContent || "").replace(/\s+/g, " ").trim();
}

function truncate(text, max = 145) {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

function slugify(text = "") {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

function normalizeCategory(raw = "") {
  const cleaned = String(raw).trim().toLowerCase();
  const matched = CONFIG.validCategories.find((c) => c.toLowerCase() === cleaned);
  if (matched) return matched;
  if (cleaned.includes("transfer")) return "Transfer News";
  if (cleaned.includes("opinion")) return "Opinion";
  if (cleaned.includes("match")) return "Match Report";
  return "News";
}

function normalizeDriveImage(url = "") {
  const clean = String(url).trim();
  if (!clean) return "";
  const m =
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(clean) ||
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/.exec(clean) ||
    /drive\.google\.com\/uc\?.*id=([a-zA-Z0-9_-]+)/.exec(clean);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1200` : clean;
}

function parseDate(val) {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val) ? null : val;
  const s = String(val).trim();
  const gviz = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/.exec(s);
  if (gviz) {
    const [, y, m, d, hh = 0, mm = 0, ss = 0] = gviz.map(Number);
    return new Date(y, m, d, hh, mm, ss);
  }
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T"));
  return isNaN(d) ? null : d;
}

function timeAgo(date) {
  if (!date) return "";
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function cacheGet(key) {
  try {
    const raw = sessionStorage.getItem("at_" + key);
    if (!raw) return null;
    const { t, data } = JSON.parse(raw);
    if (Date.now() - t > CONFIG.cacheMinutes * 60000) return null;
    return data;
  } catch {
    return null;
  }
}

function cacheSet(key, data) {
  try {
    sessionStorage.setItem("at_" + key, JSON.stringify({ t: Date.now(), data }));
  } catch {}
}

/* ---------- Fetch Google Sheets via JSONP (Bebas CORS) ---------- */
function fetchSheetArticles({ force = false } = {}) {
  const cacheKey = "sheet_v2";
  if (!force) {
    const cached = cacheGet(cacheKey);
    if (cached) return Promise.resolve(cached);
  }

  return new Promise((resolve, reject) => {
    const { id, sheetName } = CONFIG.googleSheet;
    const cbName = "__atSheet_" + Date.now();
    const script = document.createElement("script");

    const cleanup = () => {
      delete window[cbName];
      script.remove();
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Google Sheets timeout"));
    }, CONFIG.timeoutMs);

    window[cbName] = (payload) => {
      clearTimeout(timer);
      cleanup();
      try {
        const cols = (payload.table?.cols || []).map((c) => (c.label || "").toLowerCase().trim());
        const rows = payload.table?.rows || [];

        const articles = rows
          .map((row, idx) => {
            const getCell = (name, fallbackIdx) => {
              const i = cols.indexOf(name);
              const cell = row.c?.[i !== -1 ? i : fallbackIdx];
              return cell ? (cell.v ?? "") : "";
            };

            const rawId = String(getCell("id", 0) || idx + 1).trim();
            const author = String(getCell("author", 1) || "Arsenal Timeline").trim();
            const title = String(getCell("title", 2)).trim();
            const category = normalizeCategory(getCell("category", 3));
            const rawDate = getCell("date", 4);
            const image = normalizeDriveImage(getCell("image", 5));
            const excerptRaw = String(getCell("excerpt", 6)).trim();
            const content = String(getCell("content", 7)).replace(/\u00AD/g, "").trim();

            // Kolom SEO opsional (jika ditambahkan di kolom I & J)
            const slugCol = cols.indexOf("slug");
            const kwCol = cols.indexOf("keywords");
            const slug = slugCol !== -1 && row.c?.[slugCol]?.v
              ? slugify(row.c[slugCol].v)
              : slugify(title) || rawId;
            const keywords = kwCol !== -1 && row.c?.[kwCol]?.v
              ? String(row.c[kwCol].v).trim()
              : `${category}, Arsenal FC, ${author}`;

            if (!title) return null;

            const parsedDate = parseDate(rawDate);
            const urlParam = slugCol !== -1 && row.c?.[slugCol]?.v
              ? `slug=${encodeURIComponent(slug)}`
              : `id=${encodeURIComponent(rawId)}`;

            return {
              id: rawId,
              slug,
              author,
              title,
              category,
              date: parsedDate ? parsedDate.toISOString() : null,
              image,
              excerpt: excerptRaw || truncate(content, 145),
              content,
              keywords,
              link: `article.html?${urlParam}`,
            };
          })
          .filter(Boolean)
          .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

        cacheSet(cacheKey, articles);
        resolve(articles);
      } catch (err) {
        reject(err);
      }
    };

    script.onerror = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error("Failed to load Google Sheet script"));
    };

    script.src = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json;responseHandler:${cbName}&sheet=${encodeURIComponent(sheetName)}`;
    document.head.appendChild(script);
  });
}

/* ---------- Render Editorial (Google Sheets) ---------- */
function renderHero(articles) {
  const box = $("#hero-story");
  if (!box) return;

  const top = articles[0];
  if (!top) {
    box.innerHTML = `<div class="hero-body"><h2>No articles found in Google Sheets.</h2></div>`;
    return;
  }

  const date = top.date ? timeAgo(new Date(top.date)) : "";
  box.innerHTML = `
    <a class="hero-img" href="${escapeHtml(top.link)}" aria-label="${escapeHtml(top.title)}"
       style="${top.image ? `background-image:url('${escapeHtml(top.image)}')` : ""}"></a>
    <div class="hero-body">
      <div class="meta">
        <span class="tag">${escapeHtml(top.category)}</span>
        <span>By ${authorLink(top.author)}</span>
        ${date ? `<span>· ${date}</span>` : ""}
      </div>
      <h2><a href="${escapeHtml(top.link)}">${escapeHtml(top.title)}</a></h2>
      <p>${escapeHtml(top.excerpt)}</p>
      <div>
        <a class="btn btn-primary btn-sm" href="${escapeHtml(top.link)}">
          Read Article <i class="fa-solid fa-arrow-right"></i>
        </a>
      </div>
    </div>`;
}

function editorialCardHtml(item) {
  const date = item.date ? timeAgo(new Date(item.date)) : "";
  const img = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
    : "";
  return `
    <article class="card">
      <a class="card-img" href="${escapeHtml(item.link)}" tabindex="-1" aria-hidden="true">
        <span class="ph">AT</span>${img}
      </a>
      <div class="card-body">
        <div class="meta">
          <span class="tag">${escapeHtml(item.category)}</span>
          <span>By ${authorLink(item.author)}</span>
          ${date ? `<span>· ${date}</span>` : ""}
        </div>
        <h3><a href="${escapeHtml(item.link)}">${escapeHtml(item.title)}</a></h3>
        <p>${escapeHtml(item.excerpt)}</p>
        <a class="read-more" href="${escapeHtml(item.link)}">
          Read article <i class="fa-solid fa-arrow-right"></i>
        </a>
      </div>
    </article>`;
}

function renderEditorialGrid() {
  const grid = $("#editorial-grid");
  if (!grid) return;

  let list = [...STATE.articles];

  if (STATE.activeCategory !== "All") {
    list = list.filter((a) => a.category === STATE.activeCategory);
  }

  if (STATE.searchQuery) {
    const q = STATE.searchQuery.toLowerCase();
    list = list.filter((a) =>
      (a.title + " " + a.author + " " + a.excerpt + " " + a.category).toLowerCase().includes(q)
    );
  }

  if (!list.length) {
    grid.innerHTML = `<div class="state-msg">No articles match this category or search keyword.</div>`;
    return;
  }

  grid.innerHTML = list.map(editorialCardHtml).join("");
}

/* ---------- Quick Wire (3 Berita Gratis dari API) ---------- */
async function loadQuickWire() {
  const grid = $("#wire-grid");
  if (!grid) return;
  grid.innerHTML = `<div class="skeleton card-skeleton"></div>`.repeat(3);

  try {
    const results = await Promise.allSettled(
      CONFIG.wireFeeds.map(async (f) => {
        const res = await fetch(CONFIG.rss2json + encodeURIComponent(f.url));
        const data = await res.json();
        return (data.items || []).slice(0, 2).map((it) => ({
          title: stripHtml(it.title),
          link: it.link,
          date: it.pubDate ? parseDate(it.pubDate) : null,
          image: it.thumbnail || it.enclosure?.link || "",
          excerpt: truncate(stripHtml(it.description || ""), 130),
          source: f.name,
        }));
      })
    );

    const items = results
      .filter((r) => r.status === "fulfilled")
      .flatMap((r) => r.value)
      .sort((a, b) => (b.date || 0) - (a.date || 0))
      .slice(0, 3);

    if (!items.length) {
      grid.innerHTML = `<div class="state-msg">External wire unavailable right now.</div>`;
      return;
    }

    grid.innerHTML = items
      .map(
        (it) => `
      <article class="card">
        <a class="card-img" href="${escapeHtml(it.link)}" target="_blank" rel="noopener">
          <span class="ph">AT</span>
          ${it.image ? `<img src="${escapeHtml(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
        </a>
        <div class="card-body">
          <div class="meta">
            <span class="tag">${escapeHtml(it.source)}</span>
            ${it.date ? `<span>· ${timeAgo(it.date)}</span>` : ""}
          </div>
          <h3><a href="${escapeHtml(it.link)}" target="_blank" rel="noopener">${escapeHtml(it.title)}</a></h3>
          <p>${escapeHtml(it.excerpt)}</p>
          <a class="read-more" href="${escapeHtml(it.link)}" target="_blank" rel="noopener">
            Read on ${escapeHtml(it.source)} <i class="fa-solid fa-arrow-up-right-from-square"></i>
          </a>
        </div>
      </article>`
      )
      .join("");
  } catch {
    grid.innerHTML = `<div class="state-msg">External wire unavailable right now.</div>`;
  }
}

/* ---------- Related Articles (same category) ---------- */
function relatedHtml(articles, current, max = 3) {
  const list = articles
    .filter((a) => a.category === current.category && a.id !== current.id)
    .slice(0, max);
  if (!list.length) return "";
  return `
    <section class="section related">
      <div class="section-head">
        <div>
          <h2 class="section-title"><i class="fa-solid fa-layer-group"></i> More ${escapeHtml(current.category)}</h2>
          <p class="section-sub">Other stories from the same category.</p>
        </div>
      </div>
      <div class="grid grid-3">${list.map(editorialCardHtml).join("")}</div>
    </section>`;
}

/* ---------- Single Article Page + Dynamic SEO ---------- */
async function loadSingleArticle() {
  const container = $("#article-container");
  if (!container) return;

  const params = new URLSearchParams(window.location.search);
  const idParam = params.get("id");
  const slugParam = params.get("slug");

  try {
    const articles = await fetchSheetArticles();
    const article = articles.find(
      (a) => (slugParam && a.slug === slugParam) || (idParam && String(a.id) === String(idParam))
    );

    if (!article) {
      container.innerHTML = `<div class="state-msg">Article not found. <a href="index.html" class="link-more">Back to Home</a></div>`;
      return;
    }

    // Update SEO Meta Tags & Schema.org JSON-LD
    document.title = `${article.title} – Arsenal Timeline`;
    $("#breadcrumb-category").textContent = article.category;
    $("#meta-description")?.setAttribute("content", article.excerpt);
    $("#meta-keywords")?.setAttribute("content", article.keywords);
    $("#og-title")?.setAttribute("content", article.title);
    $("#og-description")?.setAttribute("content", article.excerpt);
    if (article.image) $("#og-image")?.setAttribute("content", article.image);

    const schemaEl = $("#article-schema");
    if (schemaEl) {
      schemaEl.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        headline: article.title,
        description: article.excerpt,
        image: article.image ? [article.image] : [],
        datePublished: article.date || undefined,
        author: { "@type": "Person", name: article.author },
        publisher: { "@type": "Organization", name: "Arsenal Timeline" },
      });
    }

    const dateStr = article.date
      ? new Date(article.date).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";

    const paragraphs = article.content
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join("");

    container.innerHTML = `
      <article class="article-full">
        <header class="article-header">
          <div class="meta">
            <span class="tag">${escapeHtml(article.category)}</span>
            <span>Written by ${authorLink(article.author)}</span>
            ${dateStr ? `<span>· <i class="fa-regular fa-clock"></i> ${dateStr}</span>` : ""}
          </div>
          <h1>${escapeHtml(article.title)}</h1>
        </header>
        ${
          article.image
            ? `<div class="article-cover"><img src="${escapeHtml(article.image)}" alt="${escapeHtml(article.title)}" referrerpolicy="no-referrer" onerror="this.parentElement.remove()"></div>`
            : ""
        }
        <div class="article-content">${paragraphs}</div>
        <div class="article-footer">
          <a href="index.html" class="btn btn-primary btn-sm"><i class="fa-solid fa-arrow-left"></i> Back to All Articles</a>
        </div>
      </article>
      ${relatedHtml(articles, article)}`;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div class="state-msg">Unable to load article from Google Sheets.</div>`;
  }
}

/* ---------- Authors ---------- */
function findAuthor(name = "") {
  const s = slugify(name);
  return AUTHORS.find((a) => s === a.slug || s.startsWith(a.slug + "-"));
}

function authorLink(name) {
  const a = findAuthor(name);
  const n = escapeHtml(name);
  return a ? `<a class="author-link" href="author.html?a=${a.slug}">${n}</a>` : `<strong>${n}</strong>`;
}

const avatarHtml = (a) =>
  `<span class="avatar"><span>${a.name[0]}</span>${a.photo ? `<img src="${escapeHtml(a.photo)}" alt="${escapeHtml(a.name)}" onerror="this.remove()">` : ""}</span>`;

const igButton = (a) =>
  a.instagram
    ? `<a class="btn btn-primary btn-sm" href="https://www.instagram.com/${encodeURIComponent(a.instagram)}" target="_blank" rel="noopener"><i class="fa-brands fa-instagram"></i> @${escapeHtml(a.instagram)}</a>`
    : "";

async function loadAuthorPage() {
  const box = $("#author-container");
  if (!box) return;
  const a = AUTHORS.find((x) => x.slug === new URLSearchParams(location.search).get("a"));

  if (!a) {
    box.innerHTML = `<h1 class="page-title">Our Writers</h1><div class="author-grid">${AUTHORS.map(
      (x) => `<div class="author-card"><a href="author.html?a=${x.slug}">${avatarHtml(x)}<strong>${x.name}</strong><small>${x.role}</small></a>${igButton(x)}</div>`
    ).join("")}</div>`;
    return;
  }

  document.title = `${a.name} – Arsenal Timeline`;
  $("#breadcrumb-category").innerHTML = `<a href="author.html">Writers</a> / ${a.name}`;
  const ig = igButton(a);
  box.innerHTML = `
    <section class="author-profile">${avatarHtml(a)}<div><h1>${a.name}</h1><p>${a.role} at Arsenal Timeline</p>${ig}</div></section>
    <h2 class="section-title">Articles by ${a.name}</h2>
    <div class="grid grid-3" id="author-grid">${'<div class="skeleton card-skeleton"></div>'.repeat(3)}</div>`;

  try {
    const list = (await fetchSheetArticles()).filter((x) => findAuthor(x.author) === a);
    $("#author-grid").innerHTML = list.map(editorialCardHtml).join("") || `<div class="state-msg">${a.name} hasn't published an article yet.</div>`;
  } catch {
    $("#author-grid").innerHTML = `<div class="state-msg">Unable to load articles from Google Sheets.</div>`;
  }
}

/* ---------- YouTube (RSS channel via rss2json) ---------- */
async function loadYouTube() {
  const grid = $("#yt-grid");
  if (!grid) return;
  const { channelId, channelUrl, count } = CONFIG.youtube;
  const fallback = `<div class="state-msg">Watch our latest videos on <a href="${channelUrl}" target="_blank" rel="noopener">YouTube</a>.</div>`;
  if (!channelId) { grid.innerHTML = fallback; return; }
  grid.innerHTML = `<div class="skeleton card-skeleton"></div>`.repeat(3);

  try {
    const feed = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const data = await (await fetch(CONFIG.rss2json + encodeURIComponent(feed))).json();
    const vids = (data.items || [])
      .map((it) => ({ title: it.title, id: (/v=([\w-]{11})/.exec(it.link) || [])[1], date: parseDate(it.pubDate) }))
      .filter((v) => v.id)
      .slice(0, count);
    if (!vids.length) throw new Error("no videos");

    grid.innerHTML = vids.map((v) => `
      <article class="card video">
        <button class="video-thumb" data-vid="${v.id}" aria-label="Play ${escapeHtml(v.title)}">
          <img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="" loading="lazy"><i class="fa-solid fa-play"></i>
        </button>
        <div class="card-body">
          ${v.date ? `<div class="meta"><span>${timeAgo(v.date)}</span></div>` : ""}
          <h3>${escapeHtml(v.title)}</h3>
        </div>
      </article>`).join("");

    grid.addEventListener("click", (e) => {
      const b = e.target.closest("[data-vid]");
      if (!b) return;
      b.outerHTML = `<div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${b.dataset.vid}?autoplay=1" title="YouTube video" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
    });
  } catch {
    grid.innerHTML = fallback;
  }
}

/* ---------- Matches (TheSportsDB) ---------- */
async function loadMatches() {
  const resultsEl = $("#results-list");
  const fixturesEl = $("#fixtures-list");
  if (!resultsEl || !fixturesEl) return;

  const eventDate = (ev) => {
    const iso = ev.strTimestamp || (ev.dateEvent ? `${ev.dateEvent}T${ev.strTime || "00:00:00"}Z` : null);
    return iso ? new Date(iso) : null;
  };

  const matchHtml = (ev, finished) => {
    const d = eventDate(ev);
    const dateStr = d ? d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
    const hasScore = finished && ev.intHomeScore !== null && ev.intHomeScore !== "";
    return `
      <li class="match">
        <div class="team home"><span>${escapeHtml(ev.strHomeTeam || "")}</span></div>
        <div class="score ${hasScore ? "" : "upcoming"}">${hasScore ? `${ev.intHomeScore} – ${ev.intAwayScore}` : "vs"}</div>
        <div class="team away"><span>${escapeHtml(ev.strAwayTeam || "")}</span></div>
        <div class="match-meta"><span>${escapeHtml(ev.strLeague || "")} · ${dateStr}</span></div>
      </li>`;
  };

  try {
    const [lastRes, nextRes] = await Promise.all([
      fetch(`${CONFIG.sportsDb.base}/eventslast.php?id=${CONFIG.sportsDb.arsenalId}`).then((r) => r.json()),
      fetch(`${CONFIG.sportsDb.base}/eventsnext.php?id=${CONFIG.sportsDb.arsenalId}`).then((r) => r.json()),
    ]);
    resultsEl.innerHTML = (lastRes.results || []).slice(0, 5).map((e) => matchHtml(e, true)).join("") || `<li class="state-msg">No recent results.</li>`;
    fixturesEl.innerHTML = (nextRes.events || []).slice(0, 5).map((e) => matchHtml(e, false)).join("") || `<li class="state-msg">No upcoming fixtures.</li>`;
  } catch {
    resultsEl.innerHTML = `<li class="state-msg">Matches unavailable.</li>`;
    fixturesEl.innerHTML = `<li class="state-msg">Matches unavailable.</li>`;
  }
}

/* ---------- Boot ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  const yearEl = $("#year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const menuBtn = $("#menuBtn");
  const nav = $("#nav");
  menuBtn?.addEventListener("click", () => nav?.classList.toggle("open"));

  const page = document.body.dataset.page;
  if (page === "article") {
    await loadSingleArticle();
    return;
  }
  if (page === "author") {
    await loadAuthorPage();
    return;
  }

  $("#editorial-grid").innerHTML = `<div class="skeleton card-skeleton"></div>`.repeat(3);

  try {
    STATE.articles = await fetchSheetArticles();
    renderHero(STATE.articles);
    renderEditorialGrid();
  } catch (err) {
    console.error(err);
    $("#editorial-grid").innerHTML = `<div class="state-msg">Failed to fetch Google Sheets. Make sure sharing is set to "Anyone with the link".</div>`;
  }

  $("#categoryChips")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-category]");
    if (!btn) return;
    document.querySelectorAll("#categoryChips .chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    STATE.activeCategory = btn.dataset.category;
    renderEditorialGrid();
  });

  $("#searchInput")?.addEventListener("input", (e) => {
    STATE.searchQuery = e.target.value.trim();
    renderEditorialGrid();
  });

  $("#refreshSheetBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      STATE.articles = await fetchSheetArticles({ force: true });
      renderHero(STATE.articles);
      renderEditorialGrid();
    } finally {
      btn.disabled = false;
    }
  });

  loadQuickWire();
  loadYouTube();
  loadMatches();
});