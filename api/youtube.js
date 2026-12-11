// /api/youtube?channel=UC... – reads the channel's RSS feed on the server (no rss2json needed)
module.exports = async (req, res) => {
  const channel = String(req.query.channel || "");
  if (!/^UC[\w-]{22}$/.test(channel)) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: "invalid channel id" }));
  }
  try {
    const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!r.ok) throw new Error(`feed ${r.status}`);
    const xml = await r.text();
    const unescape = (s) =>
      s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    const videos = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
      id: (/<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(e) || [])[1],
      title: unescape((/<title>([\s\S]*?)<\/title>/.exec(e) || [])[1] || ""),
      published: (/<published>([^<]+)<\/published>/.exec(e) || [])[1] || null,
      short: /\/shorts\//.test(e),
    })).filter((v) => v.id);

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=86400");
    res.end(JSON.stringify({ videos }));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: String(err.message || err) }));
  }
};
