// Horizontal deck: wheel / keys / the red side button move one slide sideways; touch swipes natively.
// On the last slide the side button turns into "back to start".
(() => {
  const deck = document.querySelector(".deck");
  const slides = [...deck.querySelectorAll(".slide")];
  const n = slides.length;
  const side = document.querySelector(".side-next");
  const navLinks = [...document.querySelectorAll(".nav nav a")];

  let cur = -1;
  const width = () => deck.clientWidth;

  function go(k, smooth = true) {
    k = Math.max(0, Math.min(n - 1, k));
    deck.scrollTo({ left: k * width(), behavior: smooth ? "smooth" : "auto" });
  }

  function mark(k) {
    if (k === cur) return;
    cur = k;
    slides.forEach((s, j) => s.classList.toggle("active", j === k));
    const last = k === n - 1;
    side.classList.toggle("home", last);
    document.querySelector(".side-prev").disabled = k === 0;
    side.setAttribute("aria-label", last ? "Volver al inicio" : "Siguiente");
    // nav: Inicio 0, Empezar 1-4, La app 5-9, Descargar 10
    const sect = k === 0 ? 0 : k <= 4 ? 1 : k <= 9 ? 2 : 3;
    navLinks.forEach((a, j) => a.classList.toggle("on", j === sect));
    history.replaceState(null, "", "#" + slides[k].id);
    if (slides[k].id === "step-2") typeDemo();
  }

  deck.addEventListener("scroll", () => mark(Math.round(deck.scrollLeft / width())), { passive: true });

  side.addEventListener("click", () => go(cur === n - 1 ? 0 : cur + 1));
  const back = document.querySelector(".side-prev");
  back.addEventListener("click", () => go(cur - 1));

  // vertical wheel → one slide per gesture
  let lock = 0;
  deck.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // trackpad sideways: native
    e.preventDefault();
    const now = Date.now();
    if (now < lock || Math.abs(e.deltaY) < 4) return;
    lock = now + 700;
    go(cur + (e.deltaY > 0 ? 1 : -1));
  }, { passive: false });

  addEventListener("keydown", (e) => {
    const map = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };
    if (e.key === "Home") return go(0);
    if (e.key === "End") return go(n - 1);
    if (map[e.key]) { e.preventDefault(); go(cur + map[e.key]); }
  });

  document.querySelectorAll("[data-go]").forEach((a) =>
    a.addEventListener("click", (e) => { e.preventDefault(); go(Number(a.dataset.go)); }));

  addEventListener("resize", () => go(cur, false));

  const start = Math.max(0, slides.findIndex((s) => "#" + s.id === location.hash));
  go(start, false);
  mark(start);
  deck.focus({ preventScroll: true });

  // download buttons → assets of the latest release (pre-releases included; /releases/latest skips them)
  fetch("https://api.github.com/repos/eirikrrrr/ani-tv/releases?per_page=1")
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(([rel]) => {
      if (!rel) return;
      document.querySelectorAll("[data-version]").forEach((el) => (el.textContent = rel.tag_name));
      document.querySelectorAll("[data-asset]").forEach((el) => {
        const a = rel.assets.find((x) => x.name.endsWith(el.dataset.asset));
        if (a) { el.href = a.browser_download_url; el.title = `${a.name} · ${(a.size / 1048576).toFixed(0)} MB`; }
      });
    })
    .catch(() => {}); // the links already point at the Releases page

  // step 2: retype the example URL, then show "Conectado"
  let typed = false;
  function typeDemo() {
    if (typed) return;
    typed = true;
    const el = document.querySelector("[data-type]");
    const ok = document.querySelector(".mock-foot .ok");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { ok.classList.add("show"); return; }
    const text = el.dataset.type;
    el.classList.add("typing");
    el.textContent = "";
    let i = 0;
    const t = setInterval(() => {
      el.textContent = text.slice(0, ++i);
      if (i >= text.length) {
        clearInterval(t);
        el.classList.remove("typing");
        setTimeout(() => ok.classList.add("show"), 500);
      }
    }, 45);
  }
})();
