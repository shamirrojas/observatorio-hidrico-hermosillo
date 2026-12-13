// Sitio WordPress SIMULADO para probar el Worker en local (datos sintéticos).
// Uso: node test/mock-wp.mjs 8799
import http from "node:http";
import { TEXTOS } from "./fixtures.mjs";

const PUERTO = +(process.argv[2] || 8799);
const BASE = `http://127.0.0.1:${PUERTO}/aguah`;
const url = i => { const d = TEXTOS[i][0]; return `${BASE}/${d.slice(0, 4)}/${d.slice(5, 7)}/${d.slice(8, 10)}/prueba-${i}/`; };
const html = (t, f, ps, extra = "") => `<html><head><meta property="article:published_time" content="${f}"></head><body>
<header><nav><a href="/">Inicio</a> Menú</nav></header><article><h1 class="entry-title">${t}</h1>
<div class="entry-content">${ps.map(p => `<p>${p}</p>`).join("")}${extra}<div class="sharedaddy"><p>Compartir</p></div></div></article>
<footer>Creado con WordPress</footer></body></html>`;
const posts = Object.entries(TEXTOS).map(([i, [d, t]]) => ({ id: +i, date: d, modified: d, link: url(i), title: { rendered: t }, categories: [1], author: 3 }));

http.createServer((req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PUERTO}`);
  const p = u.pathname;
  const env = (code, body, type = "text/html", h = {}) => { res.writeHead(code, { "content-type": type, ...h }); res.end(body); };
  if (p === "/robots.txt") return env(200, "User-agent: *\nAllow: /aguah/\nDisallow: /aguah/wp-admin/\n", "text/plain");
  if (p === "/aguah/wp-json/wp/v2/categories") return env(200, JSON.stringify([{ id: 1, name: "Boletines" }]), "application/json");
  if (p === "/aguah/wp-json/wp/v2/posts") {
    if ((u.searchParams.get("page") || "1") !== "1") return env(400, JSON.stringify({ code: "rest_post_invalid_page_number" }), "application/json");
    return env(200, JSON.stringify(posts), "application/json", { "X-WP-Total": String(posts.length), "X-WP-TotalPages": "1" });
  }
  if (p === "/aguah/sitemap_index.xml") return env(200, `<sitemapindex><sitemap><loc>${BASE}/post-sitemap.xml</loc></sitemap></sitemapindex>`, "application/xml");
  if (p === "/aguah/post-sitemap.xml") return env(200, `<urlset>${Object.keys(TEXTOS).map(i => `<url><loc>${url(i)}</loc></url>`).join("")}<url><loc>${BASE}/2024/12/01/solo-sitemap/</loc></url><url><loc>${BASE}/2024/12/02/caido/</loc></url></urlset>`, "application/xml");
  for (const [i, [d, t, ps]] of Object.entries(TEXTOS)) if (u.href === url(i)) return env(200, html(t, d, ps, i === "101" ? `<a href="/aguah/wp-content/uploads/aviso.pdf">Aviso</a>` : ""));
  if (p === "/aguah/2024/12/01/solo-sitemap/") return env(200, html("[PRUEBA] Solo sitemap", "2024-12-01T10:00:00", ["Documento de prueba presente solo en el sitemap, sin incidencias."]));
  if (p === "/aguah/2024/12/02/caido/") return env(500, "error");
  env(404, "no");
}).listen(PUERTO, "127.0.0.1", () => console.log("mock WP en", BASE));
