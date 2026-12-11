// Shared Google Sheets reader for Vercel functions (files starting with _ are not routes)
const SHEET_ID = "1IWcXevFNHIuhmXCp53oZdqKeb06Vo2LbAXSgqD2OgDQ";
const SHEET_NAME = "Sheet1";

const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = (t = "") =>
  String(t).toLowerCase().trim().replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-");
const driveImg = (u = "") => {
  const m = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/.exec(String(u).trim());
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1200` : String(u).trim();
};
const parseDate = (v) => {
  const g = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/.exec(String(v || ""));
  const d = g ? new Date(Date.UTC(+g[1], +g[2], +g[3], +(g[4] || 0), +(g[5] || 0), +(g[6] || 0))) : new Date(v);
  return isNaN(d) ? null : d.toISOString();
};

async function getArticles(site) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(SHEET_NAME)}`;
  const raw = await (await fetch(url)).text();
  const { table } = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  const cols = table.cols.map((c) => (c.label || "").toLowerCase().trim());

  return table.rows
    .map((row, idx) => {
      const get = (name, fb) => {
        const i = cols.indexOf(name);
        const cell = row.c?.[i !== -1 ? i : fb];
        return cell ? cell.v ?? "" : "";
      };
      const title = String(get("title", 2)).trim();
      if (!title) return null;
      const id = String(get("id", 0) || idx + 1).trim();
      const slugCell = cols.includes("slug") ? get("slug", -1) : "";
      const content = String(get("content", 7)).replace(/\s+/g, " ").trim();
      const slug = slugCell ? slugify(slugCell) : slugify(title) || id;
      return {
        id,
        slug,
        title,
        excerpt:
          String(get("excerpt", 6)).trim() ||
          (content.length > 155 ? content.slice(0, 155).replace(/\s+\S*$/, "") + "…" : content),
        author: String(get("author", 1) || "Arsenal Timeline").trim(),
        category: String(get("category", 3) || "News").trim(),
        date: parseDate(get("date", 4)),
        image: driveImg(get("image", 5)) || `${site}/og-default.jpg`,
        link: `${site}/article.html?${slugCell ? `slug=${encodeURIComponent(slug)}` : `id=${encodeURIComponent(id)}`}`,
      };
    })
    .filter(Boolean);
}

const siteFrom = (req) => `https://${req.headers["x-forwarded-host"] || req.headers.host}`;

module.exports = { getArticles, esc, siteFrom };
