// Anime TV landing: ES/EN switch, latest release links, petals, reveal.
(() => {
  const EN = {
    "nav.features": "Features",
    "nav.how": "How it works",
    "nav.download": "Download",
    "hero.title": "Anime with your friends.",
    "hero.lead": "A desktop anime player. Pick an episode in <b>your</b> language, start watching in seconds, and your Discord profile switches to “Watching … · Episode 5”.",
    "hero.cta": "Download for Windows",
    "hero.source": "View the source",
    "hero.fine": "Free · Open source · No accounts, no ads",
    "feat.title": "Everything you need to watch anime",
    "f1.t": "Your languages first",
    "f1.d": "The app reads the audio and subtitle language of every release (Spanish, Latin American Spanish, English, Japanese raws, Portuguese, French…) and ranks results by your list, then quality and seeders.",
    "f2.t": "Starts in seconds",
    "f2.d": "Episodes download in playback order and play with mpv right inside the window as soon as there is buffer. Jump anywhere and that part downloads first.",
    "f3.t": "Discord Rich Presence",
    "f3.d": "While you watch, your profile shows the cover, episode and time. Works out of the box, no login needed.",
    "f3.k": "Watching Anime TV",
    "f3.s": "Your favourite series",
    "f3.e": "Episode 5 · 12:34 left",
    "f4.t": "Stremio-compatible addons",
    "f4.d": "In-app store, install by URL or stremio:// link, plus Torznab/RSS feeds. You choose which sources to use.",
    "f5.t": "Rooms and casting",
    "f5.d": "Watch in sync with friends on the same network, or send the episode to your TV over DLNA.",
    "f6.t": "Make it yours",
    "f6.d": "Playlists, queue, notes with snapshots, watch stats, an animated cursor with your own GIF, sakura petals and dark or light theme.",
    "c.rooms": "LAN rooms",
    "c.offline": "Offline",
    "c.resume": "Continue watching",
    "c.lists": "Playlists",
    "c.notes": "Notes",
    "c.stats": "Stats",
    "c.random": "Random",
    "c.theme": "Light theme",
    "how.title": "How it works",
    "s1.t": "Browse",
    "s1.d": "AniList catalogue with covers, seasons and what is airing now.",
    "s2.t": "Pick",
    "s2.d": "Your sources look for the episode and the app ranks releases by your language.",
    "s3.t": "Watch",
    "s3.d": "In-order streaming with built-in mpv. Your friends see it on Discord.",
    "dl.title": "Start watching anime",
    "dl.lead": "Windows 10/11 · 64-bit. Anime TV is in alpha: it works, but expect rough edges.",
    "dl.setup": "Installer",
    "dl.portable": "Portable",
    "dl.all": "Every version and release notes on",
    "legal": "Anime TV does not host, bundle or recommend any content or site. It ships with no sources: you add your own and are responsible for using them within the laws of your country. The catalogue uses the public AniList API.",
    "ft.issues": "Report an issue",
    "alt.home": "Anime TV home screen",
    "alt.how": "Diagram of how Anime TV works",
  };

  // Spanish lives in the HTML; remember it so we can switch back.
  const ES = {};
  document.querySelectorAll("[data-i18n]").forEach((el) => (ES[el.dataset.i18n] = el.innerHTML));
  document.querySelectorAll("[data-i18n-alt]").forEach((el) => (ES[el.dataset.i18nAlt] = el.alt));

  function setLang(lang) {
    const dict = lang === "en" ? EN : ES;
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const v = dict[el.dataset.i18n];
      if (v != null) el.innerHTML = v;
    });
    document.querySelectorAll("[data-i18n-alt]").forEach((el) => {
      const v = dict[el.dataset.i18nAlt];
      if (v != null) el.alt = v;
    });
    const how = document.querySelector("[data-how]");
    if (how) how.src = `img/how-it-works-${lang}.png`;
    try { localStorage.setItem("atv.siteLang", lang); } catch {}
  }

  let lang = new URLSearchParams(location.search).get("lang");
  if (lang !== "es" && lang !== "en") lang = null;
  try { lang ||= localStorage.getItem("atv.siteLang"); } catch {}
  if (!lang) lang = (navigator.language || "es").toLowerCase().startsWith("es") ? "es" : "en";
  if (lang !== "es") setLang(lang);
  document.querySelector(".lang").addEventListener("click", () =>
    setLang(document.documentElement.lang === "es" ? "en" : "es"));

  document.querySelector("[data-year]").textContent = new Date().getFullYear();

  // Latest release (pre-releases included: /releases/latest skips them).
  const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;
  fetch("https://api.github.com/repos/eirikrrrr/ani-tv/releases?per_page=1")
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(([rel]) => {
      if (!rel) return;
      document.querySelectorAll("[data-version]").forEach((el) => (el.textContent = rel.tag_name));
      const find = (suffix) => rel.assets.find((a) => a.name.endsWith(suffix));
      document.querySelectorAll("[data-asset]").forEach((el) => {
        const a = find(el.dataset.asset);
        if (!a) return;
        el.href = a.browser_download_url;
        el.querySelector("[data-size]").textContent = `${mb(a.size)} · ${rel.tag_name}`;
      });
      const setup = find("setup.exe");
      if (setup) document.querySelector("[data-dl-main]").href = setup.browser_download_url;
      const sums = find("SHA256SUMS.txt");
      const sumsLink = document.querySelector("[data-sums]");
      if (sums) sumsLink.href = sums.browser_download_url;
      else sumsLink.href = rel.html_url;
    })
    .catch(() => {}); // links already point at the releases page

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Reveal sections as they scroll in.
  const targets = document.querySelectorAll(".feature, .steps li, .how-img, .download, .notice");
  if (!still && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    targets.forEach((el) => { el.classList.add("reveal"); io.observe(el); });
  }

  // Sakura petals: a few at a time, never piling up.
  if (still) return;
  const box = document.querySelector(".petals");
  function petal() {
    if (document.hidden || box.childElementCount > 14) return;
    const p = document.createElement("i");
    p.className = "petal";
    const s = 0.6 + Math.random() * 0.8;
    p.style.left = `${Math.random() * 100}vw`;
    p.style.scale = s;
    p.style.setProperty("--drift", `${(Math.random() - 0.3) * 30}vw`);
    p.style.setProperty("--spin", `${360 + Math.random() * 720}deg`);
    p.style.animationDuration = `${9 + Math.random() * 8}s`;
    p.addEventListener("animationend", () => p.remove());
    box.appendChild(p);
  }
  setInterval(petal, 1100);
})();
