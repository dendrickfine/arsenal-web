// /sitemap.xml – always up to date with Google Sheets
const { getArticles, esc, siteFrom } = require("./_sheet");

module.exports = async (req, res) => {
  const site = siteFrom(req);
  let articles = [];
  try { articles = await getArticles(site); } catch {}
  const urls = [
    { loc: `${site}/` },
    { loc: `${site}/author.html` },
    ...articles.map((a) => ({ loc: a.link, lastmod: a.date })),
  ];
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=86400");
  res.end(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`).join("\n")}
</urlset>`);
};
