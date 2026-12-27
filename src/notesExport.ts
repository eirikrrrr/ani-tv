// Exporting the notes: a small website that opens from disk (no server, no
// connection), Markdown files, or both in a .zip. This module writes the
// texts; the native side (folders.rs) adds the pictures and saves it all.

import { epLabel, kindOf } from "./episodes";
import { native } from "./folders";
import { lang, locale, t, tn } from "./i18n";
import { episodeNotes, formatTime, segments, type Note } from "./notes";

export type ExportKind = "site" | "markdown" | "all";
export type ExportResult = { path: string; missing: number };

type Title = { id: number; name: string; cover: string | null; episodes: { episode: number; notes: Note[] }[]; notes: number; shots: number; slug: string };

const COVER = (id: number) => `@@cover${id}@@`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const shot = (n: Note) => `img/${n.image}`;

function group(notes: Note[]): Title[] {
  const by = new Map<number, Note[]>();
  for (const n of notes) by.set(n.mediaId, [...(by.get(n.mediaId) ?? []), n]);
  const used = new Set<string>(["readme"]);
  return [...by.entries()]
    .map(([id, list]) => {
      let slug = list[0].series.replace(/[\\/:*?"<>|#%[\]()]/g, "").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").slice(0, 80) || `${Math.abs(id)}`;
      while (used.has(slug.toLowerCase())) slug += " 2";
      used.add(slug.toLowerCase());
      return {
        id,
        slug,
        name: list[0].series,
        cover: list.find((n) => n.cover)?.cover ?? null,
        episodes: [...new Set(list.map((n) => n.episode))].sort((a, b) => a - b).map((episode) => ({ episode, notes: episodeNotes(list, id, episode) })),
        notes: list.length,
        shots: list.filter((n) => n.image).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

const day = (ms: number) => new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });

// ---- Markdown ----------------------------------------------------------------

const mdText = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, "\\$1");
const mdLink = (p: string) => p.split("/").map(encodeURIComponent).join("/");

function mdTitle(x: Title): string {
  const out = [`# ${mdText(x.name)}`, ""];
  if (x.cover) out.push(`<img src="${COVER(x.id)}" alt="" width="160">`, "");
  for (const e of x.episodes) {
    out.push(`## ${epLabel(x.id, e.episode)}`, "");
    for (const n of e.notes) {
      out.push(`### ${n.time != null ? `⏱ ${formatTime(n.time)}` : t("Nota general")}`, "");
      // the same line breaks as in the app
      if (n.text) out.push(mdText(n.text).replace(/\n/g, "  \n"), "");
      if (n.image) out.push(`![${t("Captura")}${n.time != null ? ` ${formatTime(n.time)}` : ""}](${shot(n)})`, "");
    }
  }
  out.push("---", "", `*${tn(x.notes, "{n} nota", "{n} notas")} · Anime TV*`, "");
  return out.join("\n");
}

function mdIndex(list: Title[]): string {
  const out = [`# ${t("Mis notas")}`, "", t("Exportadas el {date}.", { date: day(Date.now()) }), ""];
  for (const x of list) out.push(`- [${mdText(x.name)}](${mdLink(`${x.slug}.md`)}) — ${tn(x.notes, "{n} nota", "{n} notas")}`);
  return [...out, ""].join("\n");
}

// ---- the site ------------------------------------------------------------------

const html = (text: string) =>
  segments(text)
    .map((s) => ("time" in s ? `<b class="t">${esc(s.label)}</b>` : esc(s.text)))
    .join("")
    .replace(/\n/g, "<br>");

function siteNote(n: Note): string {
  const when = n.time != null ? formatTime(n.time) : t("General");
  return `<article class="note${n.image ? " pic" : ""}">
<span class="time${n.time == null ? " all" : ""}">${when}</span>
<div class="body">${n.image ? `<button class="shot" data-src="${shot(n)}"><img src="${shot(n)}" alt="${esc(t("Captura"))} ${when}" loading="lazy"></button>` : ""}${n.text ? `<p>${html(n.text)}</p>` : ""}<time>${esc(day(n.createdAt))}</time></div>
</article>`;
}

function siteTitle(x: Title): string {
  const cover = x.cover ? `<img class="cover" src="${COVER(x.id)}" alt="">` : "";
  const kind = kindOf(x.id) === "movie" ? t("Película") : tn(x.episodes.length, "{n} episodio", "{n} episodios");
  return `<section class="title" id="t${x.id}">
<header>${x.cover ? `<img class="back" src="${COVER(x.id)}" alt="">` : ""}${cover}<div><h2>${esc(x.name)}</h2><p>${esc(kind)} · ${tn(x.notes, "{n} nota", "{n} notas")}${x.shots ? ` · ${tn(x.shots, "{n} captura", "{n} capturas")}` : ""}</p></div></header>
${x.episodes.map((e) => `<div class="ep"><h3>${esc(epLabel(x.id, e.episode))}</h3><div class="line">${e.notes.map(siteNote).join("\n")}</div></div>`).join("\n")}
</section>`;
}

function site(list: Title[]): string {
  const notes = list.reduce((n, x) => n + x.notes, 0);
  const shots = list.reduce((n, x) => n + x.shots, 0);
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(t("Mis notas"))}</title>
<style>${CSS}</style>
</head>
<body>
<header class="top">
<div><h1>${esc(t("Mis notas"))}</h1><p>${tn(list.length, "{n} título", "{n} títulos")} · ${tn(notes, "{n} nota", "{n} notas")} · ${tn(shots, "{n} captura", "{n} capturas")}</p></div>
<div class="tools">
<input id="q" type="search" placeholder="${esc(t("Buscar en tus notas"))}" aria-label="${esc(t("Buscar en tus notas"))}">
${shots ? `<button id="view" aria-pressed="false">${esc(t("Solo capturas"))}</button>` : ""}
<button id="theme" aria-label="${esc(t("Cambiar entre claro y oscuro"))}">◐</button>
</div>
</header>
<div class="layout">
<nav aria-label="${esc(t("Títulos"))}">${list.map((x) => `<a href="#t${x.id}">${x.cover ? `<img src="${COVER(x.id)}" alt="">` : "<i></i>"}<span>${esc(x.name)}<small>${x.notes}</small></span></a>`).join("")}</nav>
<main>${list.map(siteTitle).join("\n")}<p id="none" hidden>${esc(t("Ninguna nota coincide con la búsqueda."))}</p></main>
</div>
<footer>${esc(t("Exportadas el {date}.", { date: day(Date.now()) }))} Anime TV</footer>
<dialog id="box"><button data-go="-1" aria-label="${esc(t("Anterior"))}">‹</button><figure><img alt=""><figcaption></figcaption></figure><button data-go="1" aria-label="${esc(t("Siguiente"))}">›</button><button data-go="0" aria-label="${esc(t("Cerrar"))}">×</button></dialog>
<script>${JS}</script>
</body>
</html>
`;
}

const CSS = `
:root{--bg:#faf8f5;--card:#fff;--ink:#1d1b1a;--soft:#746e69;--line:#e6e0d9;--accent:#d3172a;--shade:0 1px 2px #0000000d,0 10px 30px #00000012;color-scheme:light}
:root.dark{--bg:#101014;--card:#19191f;--ink:#f1eff2;--soft:#9c98a3;--line:#2b2b34;--accent:#ff4a5b;--shade:0 10px 30px #0006;color-scheme:dark}
*{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:96px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Roboto,sans-serif}
img[src=""]{display:none}
button,input{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
h1,h2,h3,p{margin:0}
h1,h2{font-family:Georgia,"Iowan Old Style","Times New Roman",serif;font-weight:600;letter-spacing:-.01em;line-height:1.15;text-wrap:balance}
.top{position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;justify-content:space-between;padding:16px clamp(16px,4vw,48px);background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.top h1{font-size:28px}
.top p,footer{color:var(--soft);font-size:14px}
.tools{display:flex;gap:8px;flex-wrap:wrap}
.tools>*{height:40px;border:1px solid var(--line);border-radius:20px;background:var(--card);padding:0 16px}
.tools input{width:220px;max-width:60vw}
.tools [aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
.layout{display:grid;grid-template-columns:230px minmax(0,820px);gap:48px;justify-content:center;padding:32px clamp(16px,4vw,48px)}
nav{position:sticky;top:104px;align-self:start;max-height:calc(100vh - 130px);overflow:auto;display:grid;gap:2px}
nav a{display:flex;gap:12px;align-items:center;padding:7px;border-radius:12px;color:var(--soft);text-decoration:none;font-size:14.5px;line-height:1.3}
nav a:hover,nav a.on{background:var(--card);color:var(--ink)}
nav img,nav i{width:32px;height:46px;border-radius:6px;object-fit:cover;background:var(--line);flex:none}
nav small{display:block;color:var(--soft)}
.title{margin-bottom:64px}
.title header{position:relative;overflow:hidden;display:flex;gap:24px;align-items:flex-end;padding:28px;border-radius:24px;background:#26222a;color:#fff;min-height:150px}
.back{position:absolute;inset:-30px;width:calc(100% + 60px);height:calc(100% + 60px);object-fit:cover;filter:blur(26px) brightness(.45)}
.cover{position:relative;width:104px;aspect-ratio:2/3;object-fit:cover;border-radius:12px;box-shadow:0 12px 30px #0008}
.title header div{position:relative}
.title h2{font-size:clamp(24px,4vw,34px)}
.title header p{margin-top:6px;opacity:.8;font-size:15px}
.ep h3{margin:32px 0 14px;font-size:15px;font-weight:600;color:var(--accent)}
.line{position:relative;display:grid;gap:16px;padding-left:92px}
.line:before{content:"";position:absolute;left:72px;top:14px;bottom:14px;width:2px;background:var(--line)}
.note{position:relative;break-inside:avoid}
.note:before{content:"";position:absolute;left:-25px;top:14px;width:12px;height:12px;border-radius:50%;background:var(--accent);border:3px solid var(--bg);box-sizing:content-box;margin:-3px}
.time{position:absolute;left:-92px;top:9px;width:58px;text-align:right;font-size:14px;font-weight:600;font-variant-numeric:tabular-nums}
.time.all{color:var(--soft);font-weight:400}
.body{background:var(--card);border-radius:16px;box-shadow:var(--shade);overflow:hidden}
.body p{padding:14px 18px 0;overflow-wrap:anywhere}
.body time{display:block;padding:6px 18px 12px;font-size:12.5px;color:var(--soft)}
.t{color:var(--accent);font-variant-numeric:tabular-nums}
.shot{display:block;width:100%;padding:0;border:0;background:#000;cursor:zoom-in}
.shot img{display:block;width:100%;max-height:480px;object-fit:contain}
.pics .line{padding:0;grid-template-columns:repeat(auto-fill,minmax(230px,1fr))}
.pics .line:before,.pics .note:before,.pics .note:not(.pic){display:none}
.pics .time{position:absolute;left:10px;top:10px;z-index:1;width:auto;padding:1px 8px;border-radius:8px;background:#000b;color:#fff}
.pics .shot img{aspect-ratio:16/9;object-fit:cover}
[hidden]{display:none!important}
#none{padding:60px 0;text-align:center;color:var(--soft)}
footer{padding:24px;text-align:center;border-top:1px solid var(--line)}
dialog{width:100vw;height:100vh;max-width:none;max-height:none;border:0;padding:24px;background:#000e;color:#fff}
dialog[open]{display:flex;align-items:center;gap:16px}
dialog figure{flex:1;margin:0;height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;min-width:0}
dialog img{max-width:100%;max-height:calc(100% - 60px);border-radius:10px}
dialog button{flex:none;width:48px;height:48px;border:0;border-radius:50%;background:#fff2;font-size:26px;line-height:1}
dialog [data-go="0"]{position:absolute;right:24px;top:24px}
@media(max-width:860px){.layout{grid-template-columns:minmax(0,1fr);gap:20px;padding-top:16px}nav{position:static;display:flex;overflow-x:auto}nav a{flex:none;max-width:190px}html{scroll-padding-top:150px}}
@media(max-width:520px){.line{padding-left:0}.line:before,.note:before{display:none}.time{position:static;display:block;width:auto;text-align:left;margin-bottom:4px}.title header{padding:18px;gap:16px}.cover{width:76px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@media print{.top,nav,dialog,footer{display:none}.layout{display:block;padding:0}.body{box-shadow:none;border:1px solid var(--line)}}
`;

// no template placeholders or closing script tags in here
const JS = `
(function(){
var d=document,root=d.documentElement,$=function(s){return d.querySelector(s)},all=function(s,r){return [].slice.call((r||d).querySelectorAll(s))};
var saved=null;try{saved=localStorage.getItem('notes-theme')}catch(e){}
var dark=saved?saved==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
function paint(){root.classList.toggle('dark',dark)}paint();
$('#theme').onclick=function(){dark=!dark;paint();try{localStorage.setItem('notes-theme',dark?'dark':'light')}catch(e){}};
var plain=function(s){return s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'')};
var pics=false,view=$('#view');
function filter(){
 var q=plain($('#q').value.trim()),any=false;
 all('.title').forEach(function(s){
  var whole=q&&plain(s.querySelector('h2').textContent).indexOf(q)>=0,some=false;
  all('.ep',s).forEach(function(e){
   var here=false;
   all('.note',e).forEach(function(n){var ok=(!q||whole||plain(n.textContent).indexOf(q)>=0)&&(!pics||n.classList.contains('pic'));n.hidden=!ok;here=here||ok});
   e.hidden=!here;some=some||here});
  s.hidden=!some;any=any||some;
  var a=$('nav a[href="#'+s.id+'"]');if(a)a.hidden=!some});
 $('#none').hidden=any}
$('#q').oninput=filter;
if(view)view.onclick=function(){pics=!pics;view.setAttribute('aria-pressed',pics);d.body.classList.toggle('pics',pics);filter()};
var box=$('#box'),list=[],at=0;
function show(i){at=(i+list.length)%list.length;var b=list[at],n=b.closest('.note'),p=n.querySelector('p');
 box.querySelector('img').src=b.dataset.src;
 box.querySelector('figcaption').textContent=[b.closest('.title').querySelector('h2').textContent,b.closest('.ep').querySelector('h3').textContent,n.querySelector('.time').textContent].join(' · ')+(p?' — '+p.textContent:'')}
d.addEventListener('click',function(e){
 var b=e.target.closest('.shot');
 if(b){list=all('.shot').filter(function(x){return x.offsetParent});show(list.indexOf(b));box.showModal();return}
 var g=e.target.closest('[data-go]');
 if(g){var k=+g.dataset.go;k?show(at+k):box.close()}else if(box.open&&e.target.tagName!=='IMG')box.close()});
d.addEventListener('keydown',function(e){if(!box.open)return;if(e.key==='ArrowLeft')show(at-1);if(e.key==='ArrowRight')show(at+1)});
if('IntersectionObserver' in window){var seen=new IntersectionObserver(function(es){es.forEach(function(e){var a=$('nav a[href="#'+e.target.id+'"]');if(a)a.classList.toggle('on',e.isIntersecting)})},{rootMargin:'-25% 0px -65%'});all('.title').forEach(function(s){seen.observe(s)})}
})();
`;

// ---- putting it together --------------------------------------------------------

/** The texts of an export and the pictures they need. */
export function bundle(notes: Note[], kind: ExportKind) {
  const list = group(notes);
  const texts: { path: string; text: string }[] = [];
  // both together: each in its folder, with its own pictures
  const roots = kind === "all" ? [t("Sitio web"), "Markdown"] : [""];
  const shots: { name: string; path: string }[] = [];
  const at = (root: string, p: string) => (root ? `${root}/${p}` : p);
  const covers: { token: string; url: string; path: string; roots: string[] }[] = [];
  for (const root of roots) {
    if (kind === "site" || (kind === "all" && root === roots[0])) texts.push({ path: at(root, "index.html"), text: site(list) });
    else {
      // GitHub, Obsidian… open this one first
      texts.push({ path: at(root, "README.md"), text: mdIndex(list) });
      for (const x of list) texts.push({ path: at(root, `${x.slug}.md`), text: mdTitle(x) });
    }
    for (const n of notes) if (n.image) shots.push({ name: n.image, path: at(root, shot(n)) });
  }
  for (const x of list) if (x.cover) covers.push({ token: COVER(x.id), url: x.cover, path: `img/cover${x.id}`, roots });
  return { texts, shots, covers };
}

export const exportName = () => `${t("Notas")} Anime TV ${new Date().toLocaleDateString("sv-SE")}`;

/** Saves the notes inside the folder `dest`, or as the .zip `dest`. */
export const exportNotes = (notes: Note[], kind: ExportKind, dest: string, zip: boolean) =>
  native<ExportResult>("notes_export", { ...bundle(notes, kind), name: exportName(), dest, zip });
export const openExport = () => native<void>("export_open");
