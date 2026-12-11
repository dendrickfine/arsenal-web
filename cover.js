// /api/cover?slug=<slug> – serves an article's cover image from our own domain,
// so the browser can draw it onto the Instagram Story canvas (Google Drive blocks this cross-origin).
// Only images listed in the Google Sheet are served, so this can't be used as an open proxy.
const { getArticles, siteFrom } = require("./_sheet");

module.exports = async (req, res) => {
  try {
    const slug = String(req.query.slug || "");
    const a = (await getArticles(siteFrom(req))).find((x) => x.slug === slug || x.id === slug);
    if (!a || !a.image) throw new Error("not found");

    const img = await fetch(a.image, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
    const type = img.headers.get("content-type") || "";
    if (!img.ok || !type.startsWith("image/")) throw new Error("not an image");

    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) throw new Error("too large");

    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.end(buf);
  } catch {
    res.statusCode = 404;
    res.end();
  }
};
