// /share/<slug> → HTML with Open Graph / Twitter tags for link previews, then redirects readers to the article.
const { getArticles, esc, siteFrom } = require("./_sheet");

module.exports = async (req, res) => {
  const site = siteFrom(req);
  const slug = String(req.query.slug || "");
  let a;
  try {
    a = (await getArticles(site)).find((x) => x.slug === slug || x.id === slug);
  } catch {}

  if (!a) {
    res.statusCode = 302;
    res.setHeader("Location", `${site}/`);
    return res.end();
  }

  const share = `${site}/share/${a.slug}`;
  // Gambar disajikan dari domain sendiri: bot X/Facebook tidak bisa mengambil gambar langsung dari Google Drive
  const image = `${site}/api/cover?slug=${encodeURIComponent(a.slug)}`;
  const ld = {
    "@context": "https://schema.org", "@type": "NewsArticle", headline: a.title.slice(0, 110),
    description: a.excerpt, image: [image], datePublished: a.date || undefined, articleSection: a.category,
    mainEntityOfPage: a.link, author: { "@type": "Person", name: a.author },
    publisher: { "@type": "Organization", name: "Arsenal Timeline", logo: { "@type": "ImageObject", url: `${site}/og-default.jpg` } },
  };

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=86400");
  res.end(`<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)} – Arsenal Timeline</title>
<meta name="description" content="${esc(a.excerpt)}">
<link rel="canonical" href="${esc(a.link)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Arsenal Timeline">
<meta property="og:title" content="${esc(a.title)}"><meta property="og:description" content="${esc(a.excerpt)}">
<meta property="og:url" content="${esc(share)}"><meta property="og:image" content="${esc(image)}">
<meta property="og:image:alt" content="${esc(a.title)}">
${a.date ? `<meta property="article:published_time" content="${a.date}">` : ""}
<meta property="article:section" content="${esc(a.category)}"><meta property="article:author" content="${esc(a.author)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@arsenalvoom">
<meta name="twitter:title" content="${esc(a.title)}"><meta name="twitter:description" content="${esc(a.excerpt)}">
<meta name="twitter:image" content="${esc(image)}">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
<script>location.replace(${JSON.stringify(a.link)})</script>
</head><body><p><a href="${esc(a.link)}">Read: ${esc(a.title)}</a></p></body></html>`);
};