import "@fontsource/permanent-marker/latin-400.css"
import "@fontsource/lilita-one/latin-400.css"
import "@fontsource/outfit/latin-400.css"
import "@fontsource/outfit/latin-600.css"
import "@fontsource/outfit/latin-800.css"
import "./style.css"

import { NOISE_URL, UI_ICONS, icon } from "./art"
import { allAssetUrls, asset, assetsMatching, preloadTracked, titleImage } from "./assets"
import { setLeviathanLoopPaused, startLoops, attachWheelLoops, logoReveal, titleHunt, ONE_SHOT_CLIPS, playAction, prepareActions } from "./loops"
import { heroAct, initCharacters, levAct, tensionLean } from "./characters"
import bgFar from "./assets/bg/bg_layer_far_fog.webp"
import bgMid from "./assets/bg/bg_layer_mid_stacks_ship.webp"
import bgFront from "./assets/bg/bg_layer_front_kelp.webp"
import bgPortrait from "./assets/bg/bg_portrait.webp"
import heroVictory from "./assets/chars/hero_victory.webp"
import { PANEL, SYMBOL_NAMES, symbolSvg, type Code } from "./symbols"
import { sfx } from "./audio"
import { isSocial, setSocial, t, translateTree } from "./text"
import {
  API, MODE_COST, ReplayNotFound, createProvider, fetchReplay, isReplay, money,
  type BookEvent, type PlayedRound, type Provider,
} from "./rgs"

// ================================================================ constants
const N = 6
const BOSS_HP = 200
const STEP = 25
const FREE_SPINS = 10
const WINCAP = 100_000
const TIER: Record<string, { name: string; start: number }> = {
  B: { name: "Riptide", start: 1 },
  S: { name: "Undertow", start: 2 },
  U: { name: "Maelstrom", start: 4 },
  H: { name: "Abyssal", start: 8 },
}
const POWER_NAMES: Record<string, string> = {
  symbolsToWild: "Tidal Turn",
  wildBlock: "Whirlpool Block",
  lowSymbolsToWild: "Shallows Surge",
  symbolBlock: "Shoal Block",
  dualSymbolsToWild: "Twin Currents",
  highSymbolBlock: "Treasure Block",
  dualLowSymbolsToWild: "Twin Shallows",
  bossSlain: "Leviathan Rises",
}
const LADDER = Object.keys(POWER_NAMES)
const BIG_WINS: [number, string][] = [
  [5000, "LEGENDARY CATCH"],
  [1000, "ABYSSAL WIN"],
  [200, "TIDAL WAVE"],
  [100, "MEGA WIN"],
  [20, "BIG WIN"],
]
const PAYTABLE: Record<string, number[]> = {
  H5: [1, 2.5, 5, 50], H4: [0.5, 1, 3.8, 35], H3: [0.3, 0.8, 3, 30], H2: [0.3, 0.6, 2.2, 20], H1: [0.2, 0.5, 1.5, 10],
  L5: [0.2, 0.4, 1.2, 7.5], L4: [0.2, 0.3, 1, 6], L3: [0.1, 0.3, 1, 6], L2: [0.1, 0.2, 0.8, 5], L1: [0.1, 0.2, 0.7, 5],
}
const MODES = [
  { id: "base", name: "Base game", buys: "One spin", vol: 0 },
  { id: "hunt", name: "Leviathan Hunt", buys: "Every bonus 10× as likely (ante, every spin)", vol: 55 },
  { id: "deep_hunt", name: "Trench Hunt", buys: "Maelstrom and Abyssal 150× as likely (ante, every spin)", vol: 78 },
  { id: "bonus", name: "Riptide", buys: "10 free spins, spots start at 1×", vol: 45 },
  { id: "super", name: "Undertow", buys: "10 free spins, spots start at 2×", vol: 62 },
  { id: "ultra", name: "Maelstrom", buys: "10 free spins, spots start at 4×; 6.66% upgrade to Abyssal (8×)", vol: 80 },
  { id: "mystery", name: "Mystery Depths", buys: "60% nothing / 25% Undertow / 10% Maelstrom / 5% Abyssal", vol: 70 },
  { id: "mystery_deep", name: "Abyssal Mystery", buys: "60% nothing / 30% Undertow / 10% Abyssal", vol: 85 },
]

// ================================================================ state
const params = new URLSearchParams(location.search)
const st = {
  provider: null as Provider | null,
  replay: isReplay(),
  balance: 0,
  currency: params.get("currency") ?? "USD",
  levels: [] as number[],
  betIdx: 0,
  ante: null as null | "hunt" | "deep_hunt",
  busy: false,
  autoLeft: 0,
  turbo: false,
  slam: false,
  jur: {} as Record<string, unknown>,
  board: [] as Code[][],
  spots: [] as number[][],
  mega: null as null | { r0: number; c0: number; n: number },
  damage: 0,
  tier: null as null | string,
  bet: API,
  shownWin: 0, // book units (x100 of bet) for the current round
  spinBase: 0,
  pendingLine: "",
  lastBursts: [] as { reel: number; row: number }[],
  modal: false,
}
const speed = () => (st.slam ? 0.15 : st.turbo ? 0.45 : 1)
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms * speed()))
/** Motion tokens (same values as --ease-out / --ease-in-out in style.css). */
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"
/** Animate an element out, then remove it (reduced motion: a plain fade). Never blocks gameplay. */
function exitAndRemove(el: HTMLElement, kf: Keyframe[], ms = 200): void {
  el.style.pointerEvents = "none"
  const frames = matchMedia("(prefers-reduced-motion: reduce)").matches ? [{ opacity: 1 }, { opacity: 0 }] : kf
  el.animate(frames, { duration: ms * speed(), easing: EASE_OUT, fill: "forwards" }).finished.then(() => el.remove(), () => el.remove())
}
/** Roll a readout from its shown value to `to` (ease-out), optionally with a small bump. */
const shownNum = new WeakMap<HTMLElement, number>()
const rollRaf = new WeakMap<HTMLElement, number>()
function rollNumber(el: HTMLElement, to: number, show: (n: number) => string, ms: number, bump = false): void {
  const from = shownNum.get(el) ?? to
  shownNum.set(el, to)
  cancelAnimationFrame(rollRaf.get(el) ?? 0)
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
  if (from === to || ms <= 0 || reduce) {
    fitReadout(el, show(to))
    return
  }
  const t0 = performance.now()
  const dur = ms * speed()
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / dur)
    fitReadout(el, show(k < 1 ? from + (to - from) * (1 - Math.pow(1 - k, 3)) : to))
    if (k < 1) rollRaf.set(el, requestAnimationFrame(step))
  }
  rollRaf.set(el, requestAnimationFrame(step))
  if (bump) el.animate([{ transform: "scale(1)" }, { transform: "scale(1.14)", offset: 0.3 }, { transform: "scale(1)" }], { duration: 280 * speed(), easing: EASE_OUT })
}
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T
const h = (html: string) => {
  const d = document.createElement("div")
  d.innerHTML = html.trim()
  return d.firstElementChild as HTMLElement
}
const fmt = (api: number) => money(api, st.currency)
const bookToApi = (units: number) => (st.bet * units) / 100

// ================================================================ DOM
/**
 * Background: the generated art layers, unchanged, stacked for parallax.
 * Free-spin tiers grade each layer separately (see "tier grading" in style.css):
 * far fog strongest, sea stacks/ship medium, foreground kelp subtle. Symbols, UI
 * and characters sit outside .background-scene and are never graded.
 */
function sceneHtml(): string {
  const bubbleArt = assetsMatching("fx/bubble_")
  const flakeArt = assetsMatching("fx/flake_")
  const bubbles = Array.from({ length: 10 }, (_, i) => {
    const left = 4 + ((i * 37) % 92)
    const size = 10 + (i % 4) * 7
    return `<img class="particle bubble" src="${bubbleArt[i % bubbleArt.length]}" alt="" style="left:${left}%;width:${size}px;animation-delay:-${(i * 1.2).toFixed(1)}s">`
  }).join("")
  const flakes = Array.from({ length: 7 }, (_, i) =>
    `<img class="particle flake" src="${flakeArt[i % flakeArt.length]}" alt="" style="left:${12 + i * 13}%;width:${20 + (i % 3) * 7}px;--rot:${180 + ((i * 47) % 181)}deg;--sway:${14 + (i % 3) * 8}px;animation-delay:-${(i * 1.3).toFixed(1)}s;animation-duration:${6 + (i % 4)}s">`,
  ).join("")
  return `
    <div class="background-scene" aria-hidden="true">
      <div class="bg-layer bg-far" style="background-image:url(${bgFar})"></div>
      <div class="bg-rays"><i></i><i></i><i></i><i></i></div>
      <div class="bg-layer bg-mid" style="background-image:url(${bgMid})"></div>
      <div class="environment-fog"></div>
      <div class="bg-layer bg-front kelp-l" style="background-image:url(${bgFront})"></div>
      <div class="bg-layer bg-front kelp-r" style="background-image:url(${bgFront})"></div>
      <div class="bg-layer bg-portrait" style="background-image:url(${bgPortrait})"></div>
      <div class="particles">${bubbles}${flakes}</div>
    </div>`
}

const TIER_CLASS: Record<string, string> = { B: "tier-riptide", S: "tier-undertow", U: "tier-maelstrom", H: "tier-abyssal" }

function buildDom() {
  document.documentElement.style.setProperty("--noise", NOISE_URL)
  const app = $("#app")
  app.innerHTML = `
    ${sceneHtml()}
    <div class="char hero"><div class="breathe">
      <div class="hero-pose idle rig hero-rig">
        <img class="rig-l" src="${asset("chars/hero_coat")}" alt="" draggable="false" data-part="coat">
        <img class="rig-l" src="${asset("chars/hero_body")}" alt="" draggable="false">
        <img class="rig-l" src="${asset("chars/hero_scarf")}" alt="" draggable="false" data-part="scarf">
        <img class="rig-l" src="${asset("chars/hero_eyes")}" alt="" draggable="false" data-part="eyes">
      </div>
      <img class="hero-pose victory" src="${heroVictory}" alt="" draggable="false">
    </div></div>
    <div class="char leviathan"><div class="breathe"><div class="rig lev-rig">
      <img class="rig-l" src="${asset("chars/lev_body")}" alt="" draggable="false">
      <img class="rig-l" src="${asset("chars/lev_head")}" alt="" draggable="false" data-part="head">
      <img class="rig-l" src="${asset("chars/lev_gills")}" alt="" draggable="false" data-part="gills">
      <i class="hit-flash" style="--m:url(${asset("chars/lev_body")}),url(${asset("chars/lev_head")})"></i>
      <i class="hurt-tint" style="--m:url(${asset("chars/lev_body")}),url(${asset("chars/lev_head")})"></i>
    </div></div></div>
    <div class="logo"><img class="logo-img" src="${asset("lettering/logo")}" alt="Abyssal Tide" draggable="false"><span class="logo-shine" style="--logo:url(${asset("lettering/logo")})"></span><span class="tag" hidden></span></div>
    <main class="stage">
      <section class="boss" aria-label="Leviathan health">
        <div class="boss-head"><span class="tier">BASE GAME</span><span class="tab">LEVIATHAN HP</span><span class="fs"></span></div>
        <div class="hp"><div class="hp-chan"><div class="hp-fill" style="background-image:url(${asset("ui/hp_fill")})"></div></div><div class="hp-ticks"></div><img class="hp-frame" src="${asset("ui/hp_frame")}" alt="" draggable="false"><div class="hp-text">${BOSS_HP} / ${BOSS_HP}</div></div>
        <div class="track"><span class="cap"></span>${LADDER.map(
          (k, i) => `<span class="node${i === 7 ? " final" : ""}" style="--at:${((i + 1) * STEP) / BOSS_HP}" title="${POWER_NAMES[k]} at ${(i + 1) * STEP}"><img src="${asset(`ui/pu/${i + 1}_${k}`)}" alt="" draggable="false"></span>`,
        ).join("")}</div>
      </section>
      <section class="grid" aria-label="Game board" style="--tile-mask:url(${asset("sym/tile")})">
        <div class="grid-bg"></div>
        <div class="layer spots"></div>
        <div class="layer symbols"></div>
        <div class="layer labels"></div>
        <img class="grid-frame" src="${asset("ui/grid_frame")}" alt="" draggable="false">
      </section>
      <div class="banner" aria-live="polite"></div>
      <div class="ante" hidden></div>
    </main>
    <nav class="bar" style="--bar-art:url(${asset("ui/control_bar")})">
      <button class="buy-badge" data-act="buy" style="background-image:url(${asset("ui/buy_badge")})"><span>${t("BUY FEATURE")}</span></button>
      <button class="menu-btn" data-act="info" aria-label="Game info">${icon(UI_ICONS.menu)}</button>
      <div class="read bal"><span class="k">${t("BALANCE")}</span><span class="v">–</span></div>
      <div class="read winr"><span class="k">${t("WIN")}</span><span class="v">–</span></div>
      <div class="read betr"><span class="k">${t("BET")}</span><span class="v">–</span><span class="x" hidden></span></div>
      <div class="pm"><button class="round" data-act="plus" aria-label="Increase bet">${icon(UI_ICONS.plus)}</button><button class="round" data-act="minus" aria-label="Decrease bet">${icon(UI_ICONS.minus)}</button></div>
      <button class="spin-btn" data-act="spin" aria-label="Spin"><img src="${asset("ui/spin")}" alt="" draggable="false"></button>
      <div class="stack"><button class="round" data-act="auto" aria-label="Autoplay">${icon(UI_ICONS.auto)}<span class="left" hidden></span></button><button class="round" data-act="turbo" aria-label="Turbo">${icon(UI_ICONS.turbo)}</button></div>
    </nav>`
  const spots = $(".spots")
  const labels = $(".labels")
  const tileUrl = asset("sym/tile")
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      spots.append(h(`<div class="spot" data-r="${r}" data-c="${c}" style="left:${(r * 100) / N}%;top:${(c * 100) / N}%"><i style="background-image:url(${tileUrl})"></i></div>`))
      labels.append(h(`<div class="lab" data-r="${r}" data-c="${c}" style="left:${(r * 100) / N}%;top:${(c * 100) / N}%"></div>`))
    }
}

// ================================================================ board rendering
const cells: (HTMLElement | null)[][] = Array.from({ length: N }, () => Array(N).fill(null))
const topPct = (row: number) => `${(row * 100) / N}%`

function cellHtml(code: Code, r: number, c: number): string {
  if (code === "H6" && st.mega) {
    const { r0, c0, n } = st.mega
    return symbolSvg("H6", { col: r - r0, row: c - c0, n })
  }
  return symbolSvg(code)
}

function makeCell(code: Code, r: number, c: number, fromRow: number): HTMLElement {
  const el = h(`<div class="cell${code === "H6" ? " mega" : ""}${code === "S" || code === "S2" ? " is-scat" : ""}" style="left:${(r * 100) / N}%;top:${topPct(fromRow)}">${cellHtml(code, r, c)}</div>`)
  el.dataset.code = code
  $(".symbols").append(el)
  return el
}

function placeCell(r: number, c: number, code: Code) {
  cells[r]![c]?.remove()
  cells[r]![c] = makeCell(code, r, c, c)
}

function setSpots(grid: number[][], flash = true) {
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const v = grid[r]![c]!
      const prev = st.spots[r]?.[c]
      const el = $(`.spot[data-r="${r}"][data-c="${c}"]`)
      const lvl = Math.round(Math.log2(Math.max(1, v)))
      el.className = `spot${lvl ? ` l${Math.min(lvl, 6)}` : ""}`
      if (flash && prev !== undefined && prev !== v) {
        if (v > prev) sfx.mult()
        void el.offsetWidth
        el.classList.add("flash")
      }
      const lab = $(`.lab[data-r="${r}"][data-c="${c}"]`)
      lab.innerHTML = v > 1 ? `<span class="badge">×${v}</span>` : ""
      if (flash && v > 1 && prev !== v && !prefersReduced())
        lab.firstElementChild!.animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1.2)", opacity: 1, offset: 0.55 }, { transform: "scale(1)" }],
          { duration: 320 * speed(), easing: EASE_OUT })
    }
  st.spots = grid.map((x) => [...x])
}

function resetSpots(start = 1) {
  setSpots(Array.from({ length: N }, () => Array(N).fill(start)), false)
}

// ================================================================ effects
/** One-shot effect sprite centred on a grid cell; `scale` is in cells. Removes itself. */
function fx(key: string, cls: string, at: { reel: number; row: number }, scale: number) {
  const el = h(`<img class="fx ${cls}" src="${asset(key)}" alt="" style="left:${((at.reel + 0.5) * 100) / N}%;top:${((at.row + 0.5) * 100) / N}%;width:calc(var(--cell) * ${scale.toFixed(2)})">`)
  $(".grid").append(el)
  setTimeout(() => el.remove(), 900 * speed())
}

/** Air escaping a burst symbol: a few bubbles wobble up out of each popped cell (capped). */
const BUBBLES = assetsMatching("fx/bubble_")
function bubbleUp(cells: { reel: number; row: number }[]) {
  if (prefersReduced() || !BUBBLES.length) return
  const grid = $(".grid")
  const pick = cells.length > 12 ? cells.filter((_, i) => i % Math.ceil(cells.length / 12) === 0) : cells
  for (const p of pick) {
    for (let k = 0; k < 3; k++) {
      const size = 0.2 + Math.random() * 0.22
      const el = h(`<img class="fx-bubble" src="${BUBBLES[(p.reel * 3 + p.row + k) % BUBBLES.length]}" alt=""
        style="left:${((p.reel + 0.25 + Math.random() * 0.5) * 100) / N}%;top:${((p.row + 0.4 + Math.random() * 0.3) * 100) / N}%;width:calc(var(--cell) * ${size.toFixed(2)})">`)
      grid.append(el)
      const rise = 60 + Math.random() * 90
      const sway = (Math.random() - 0.5) * 30
      el.animate([
        { transform: "translate(-50%, -50%) scale(.4)", opacity: 0 },
        { transform: `translate(calc(-50% + ${sway * 0.4}px), calc(-50% - ${rise * 0.3}px)) scale(1)`, opacity: 0.9, offset: 0.2 },
        { transform: `translate(calc(-50% - ${sway * 0.5}px), calc(-50% - ${rise * 0.7}px)) scale(1)`, opacity: 0.7, offset: 0.65 },
        { transform: `translate(calc(-50% + ${sway}px), calc(-50% - ${rise}px)) scale(1.15)`, opacity: 0 },
      ], { duration: (700 + Math.random() * 500) * speed(), delay: k * 70 * speed(), easing: "cubic-bezier(.3,.6,.5,1)", fill: "backwards" })
        .finished.then(() => el.remove(), () => el.remove())
    }
  }
}

/** A ring of water spreading from a landed compass. */
function ripple(at: { reel: number; row: number }) {
  if (prefersReduced()) return
  const el = h(`<i class="fx-ripple" style="left:${((at.reel + 0.5) * 100) / N}%;top:${((at.row + 0.5) * 100) / N}%"></i>`)
  $(".grid").append(el)
  el.animate([{ transform: "translate(-50%, -50%) scale(.3)", opacity: 0.9 }, { transform: "translate(-50%, -50%) scale(2.4)", opacity: 0 }],
    { duration: 900 * speed(), easing: "cubic-bezier(.2,.7,.3,1)" }).finished.then(() => el.remove(), () => el.remove())
}

/**
 * Spear attack when the Leviathan takes damage: the harpooner lunges, a painted harpoon flies
 * from the hero's spear hand to the Leviathan's flank trailing a water streak, sticks with a
 * splash, then fades. Positions come from the characters' boxes, so it works at every size.
 * Composited only (transform/opacity); reduced motion keeps just the impact flash.
 */
const SPEAR_SVG = `<svg viewBox="0 0 400 40" class="spear-svg" aria-hidden="true">
  <path d="M8 20 L300 20" stroke="#171b1d" stroke-width="11" stroke-linecap="round"/>
  <path d="M10 20 L298 20" stroke="#6b5640" stroke-width="5" stroke-linecap="round"/>
  <path d="M60 14 Q70 20 60 26 M90 14 Q100 20 90 26" stroke="#c9b48a" stroke-width="3" fill="none"/>
  <path d="M296 20 L392 20 L360 9 L372 20 L360 31 Z" fill="#2a2f31" stroke="#171b1d" stroke-width="3" stroke-linejoin="round"/>
  <path d="M330 20 L312 6 M330 20 L312 34" stroke="#171b1d" stroke-width="5" stroke-linecap="round"/>
  <path d="M300 18 L388 19" stroke="#f3f5f2" stroke-width="1.5" opacity=".7"/></svg>`
let spearBusy = false
function slashLeviathan() {
  const lev = $(".leviathan")
  const hero = $(".hero")
  // impact splash at the Leviathan (the old water slash)
  const hit = () => {
    const el = h(`<img class="fx fx-slash" src="${asset("fx/water_slash")}" alt="">`)
    lev.append(el)
    setTimeout(() => el.remove(), 600 * speed())
  }
  if (prefersReduced() || spearBusy) return hit()
  spearBusy = true
  const hb = hero.getBoundingClientRect()
  const lb = lev.getBoundingClientRect()
  // thrown from the raised harpoon (top right of the hero) to the Leviathan's chest; the spear
  // arcs above the board top (one composited animation along sampled points of the arc)
  const x0 = hb.left + hb.width * 0.85, y0 = hb.top + hb.height * 0.12
  const x1 = lb.left + lb.width * 0.3, y1 = lb.top + lb.height * 0.36
  const boardTop = $(".grid").getBoundingClientRect().top
  const peak = Math.min(y0, y1, boardTop) - Math.max(30, (x1 - x0) * 0.08)
  const W = Math.min(300, Math.max(150, hb.width * 0.95))
  const pts: { x: number; y: number; a: number }[] = []
  const N = 14
  const at = (k: number) => {
    const u = 1 - k
    return { x: u * u * x0 + 2 * u * k * ((x0 + x1) / 2) + k * k * x1, y: u * u * y0 + 2 * u * k * peak + k * k * y1 }
  }
  for (let i = 0; i <= N; i++) {
    const k = i / N
    const p = at(k), q = at(Math.min(1, k + 0.02)), r = at(Math.max(0, k - 0.02))
    pts.push({ ...p, a: (Math.atan2(q.y - r.y, q.x - r.x) * 180) / Math.PI })
  }
  // the spear's tip leads: offset the box so the tip (right end) sits on the path point
  const tf = (p: { x: number; y: number; a: number }) => `translate(${p.x}px, ${p.y}px) rotate(${p.a}deg) translateX(${-W * 0.97}px)`
  const acted = playAction("hero_throw", 1 / speed()) // coil, release, cloth whip
  if (!acted) hero.animate([
    { transform: "translate(0, 0) rotate(0deg)" },
    { transform: "translate(-2%, 0) rotate(-2deg)", offset: 0.3 },
    { transform: "translate(6%, 0) rotate(3deg)", offset: 0.55 },
    { transform: "translate(0, 0) rotate(0deg)" },
  ], { duration: 520 * speed(), easing: "cubic-bezier(.3,.7,.3,1)", composite: "add" })
  const wrap = h(`<div class="spear" style="width:${W}px"><i class="spear-trail"></i>${SPEAR_SVG}</div>`)
  document.body.append(wrap)
  const done = () => { wrap.remove(); spearBusy = false }
  const failsafe = setTimeout(done, 2500 * speed()) // never leave a spear behind
  const last = pts[N]!
  wrap.animate(pts.map((p, i) => ({ transform: tf(p), opacity: i === 0 ? 0 : 1, offset: i / N })),
    { duration: 340 * speed(), delay: (acted ? 380 : 140) * speed(), easing: "cubic-bezier(.4,0,.85,.7)", fill: "both" })
    .finished.then(() => {
      hit()
      wrap.classList.add("stuck")
      return wrap.animate([
        { transform: tf(last), opacity: 1 },
        { transform: tf({ ...last, a: last.a + 4 }), opacity: 1, offset: 0.1 },
        { transform: tf({ ...last, a: last.a - 3 }), opacity: 1, offset: 0.2 },
        { transform: tf(last), opacity: 1, offset: 0.35 },
        { transform: tf(last), opacity: 0 },
      ], { duration: 650 * speed(), fill: "forwards" }).finished
    })
    .then(() => { clearTimeout(failsafe); done() }, () => { clearTimeout(failsafe); done() })
}

// ================================================================ HUD helpers
let bannerText = ""
function banner(text: string) {
  if (text === bannerText) return
  bannerText = text
  const b = $(".banner")
  b.innerHTML = text ? `<span>${t(text)}</span>` : ""
  translateTree(b)
  const span = b.firstElementChild as HTMLElement | null
  if (span && !prefersReduced()) span.animate([{ transform: "translateY(35%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220 * speed(), easing: EASE_OUT })
}
function fitReadout(el: HTMLElement, text: string) {
  el.textContent = text
  el.classList.toggle("long", text.length > 11)
}
function setWinReadout(units: number) {
  units = Math.min(units, WINCAP * 100) // a round never shows more than the cap
  const el = $(".winr .v")
  const up = units > st.shownWin
  st.shownWin = units
  if (units <= 0) {
    shownNum.set(el, 0)
    cancelAnimationFrame(rollRaf.get(el) ?? 0)
    fitReadout(el, "–")
    return
  }
  // a win counts up (longer for bigger jumps, never over 450 ms) and bumps
  const ms = up ? Math.min(450, 220 + 60 * Math.log10(1 + units / 100)) : 0
  rollNumber(el, units, (n) => fmt(bookToApi(Math.round(n))), ms, up)
}
function setBalance(api: number) {
  const el = $(".bal .v")
  const delta = api - st.balance
  st.balance = api
  rollNumber(el, api, (n) => fmt(Math.round(n)), delta === 0 ? 0 : delta > 0 ? 400 : 200, delta > 0)
}
function updateBetReadout() {
  st.bet = st.levels[st.betIdx] ?? API
  $(".betr .v").textContent = fmt(st.bet)
  const x = $(".betr .x")
  const cost = st.ante ? MODE_COST[st.ante]! : 1
  x.hidden = cost <= 1
  x.textContent = `${fmt(st.bet * cost)} / ${t("SPIN")}`
  const ante = $(".ante")
  ante.hidden = !st.ante
  ante.textContent = st.ante === "hunt" ? t("LEVIATHAN HUNT ON · 5× BET") : st.ante === "deep_hunt" ? t("TRENCH HUNT ON · 50× BET") : ""
  $(".buy-badge").classList.toggle("hunting", !!st.ante)
}
function setDamage(d: number, hit = false) {
  st.damage = d
  const left = Math.max(0, BOSS_HP - d)
  // The fill art always spans the frame's channel; damage clips it away from the left,
  // so the bar's edge reaches node i exactly at (i + 1) * STEP damage.
  $(".hp-fill").style.setProperty("--dmg", `${(Math.min(d, BOSS_HP) / BOSS_HP) * 100}%`)
  $(".hp-text").textContent = left === 0 ? "SLAIN" : `${left} / ${BOSS_HP}`
  document.querySelectorAll<HTMLElement>(".node").forEach((n, i) => {
    const lit = d >= (i + 1) * STEP
    if (lit && !n.classList.contains("lit")) n.classList.add("lit")
    if (!lit) n.classList.remove("lit")
  })
  if (hit && !prefersReduced()) {
    // keyframed on separate elements: no forced layout, no clash with the idle breathing
    $(".hp").animate([{ transform: "none" }, { transform: "translateX(-5px)", offset: 0.2 }, { transform: "translateX(5px)", offset: 0.4 },
      { transform: "translateX(-3px)", offset: 0.6 }, { transform: "translateX(2px)", offset: 0.8 }, { transform: "none" }], { duration: 300 * speed() })
    if (left > 0) slashLeviathan()
    const levActed = playAction("lev_hit", 1 / speed()) // the clip carries its own flash
    if (!levActed) $(".lev-rig").animate([
      { transform: "translate(0, 0) rotate(0deg)", easing: "cubic-bezier(.2,.8,.3,1)" },
      { transform: "translate(2.2%, 0) rotate(1.2deg)", offset: 0.3, easing: "cubic-bezier(.4,0,.2,1)" },
      { transform: "translate(0, 0) rotate(0deg)" },
    ], { duration: 380 * speed(), composite: "add" })
    if (!levActed) $(".lev-rig .hit-flash").animate([{ opacity: 0 }, { opacity: 0.75, offset: 0.2 }, { opacity: 0 }], { duration: 380 * speed(), easing: "ease-out" })
  } else if (hit && left > 0) {
    slashLeviathan()
  }
  levAct.hurt(d)
  if (left === 0 && !$(".leviathan").classList.contains("slain")) levAct.death()
  $(".leviathan").classList.toggle("slain", left === 0)
  setLeviathanLoopPaused(left === 0)
}
function setTierUi(tier: string | null, fs = 0) {
  st.tier = tier
  if (tier) document.body.dataset.tier = tier
  else delete document.body.dataset.tier
  document.body.classList.remove(...Object.values(TIER_CLASS))
  if (tier) document.body.classList.add(TIER_CLASS[tier]!)
  $(".boss-head .tier").textContent = tier ? TIER[tier]!.name.toUpperCase() : st.ante === "hunt" ? "LEVIATHAN HUNT" : st.ante === "deep_hunt" ? "TRENCH HUNT" : "BASE GAME"
  const fsEl = $(".boss-head .fs")
  const fsText = tier ? `${t("FREE SPINS")} ${fs} / ${FREE_SPINS}` : ""
  if (fsEl.textContent !== fsText) {
    fsEl.textContent = fsText
    if (fsText && !prefersReduced()) fsEl.animate([{ transform: "scale(1.25)", opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 260 * speed(), easing: EASE_OUT })
  }
}
function toast(msg: string, err = false) {
  document.querySelector(".toast")?.remove()
  const el = h(`<div class="toast${err ? " err" : ""}" role="status">${t(msg)}</div>`)
  document.body.append(el)
  if (!prefersReduced()) el.animate([{ translate: "0 -10px", opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: 200, easing: EASE_OUT })
  setTimeout(() => exitAndRemove(el, [{ opacity: 1 }, { opacity: 0, translate: "0 -6px" }], 180), 2600)
}
function syncButtons() {
  const busy = st.busy
  const j = st.jur
  document.querySelectorAll<HTMLButtonElement>('[data-act="plus"],[data-act="minus"],[data-act="buy"]').forEach((b) => (b.disabled = busy || st.autoLeft > 0))
  if (j.disabledBuyFeature) $(".buy-badge").hidden = true
  const auto = $<HTMLButtonElement>('[data-act="auto"]')
  auto.hidden = !!j.disabledAutoplay
  auto.classList.toggle("on", st.autoLeft > 0)
  const left = $(".left", auto)
  left.hidden = st.autoLeft <= 0
  left.textContent = String(st.autoLeft)
  const turbo = $<HTMLButtonElement>('[data-act="turbo"]')
  turbo.hidden = !!j.disabledTurbo
  turbo.classList.toggle("on", st.turbo)
  const spin = $<HTMLButtonElement>('[data-act="spin"]')
  spin.classList.toggle("busy", busy)
  spin.disabled = busy && (!!j.disabledSlamstop || st.slam) && st.autoLeft <= 0
  $<HTMLButtonElement>('[data-act="plus"]').disabled ||= st.betIdx >= st.levels.length - 1
  $<HTMLButtonElement>('[data-act="minus"]').disabled ||= st.betIdx <= 0
  document.documentElement.style.setProperty("--spd", String(speed()))
}

// ================================================================ overlays
function overlay(html: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const el = h(`<div class="overlay" role="dialog"><img class="ov-backdrop" src="${asset("fx/overlay_backdrop")}" alt=""><div class="card">${html}<div class="hint">${t("Tap to continue")}</div></div></div>`)
    translateTree(el)
    document.body.append(el)
    let done = false
    const finish = () => {
      if (done) return
      done = true
      el.querySelector<HTMLElement>(".card")?.animate([{ transform: "none" }, { transform: "scale(.96)" }], { duration: 220 * speed(), easing: EASE_OUT, fill: "forwards" })
      exitAndRemove(el, [{ opacity: 1 }, { opacity: 0 }], 220)
      resolve()
    }
    el.addEventListener("pointerdown", finish)
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault()
        finish()
        removeEventListener("keydown", onKey, true)
      }
    }
    addEventListener("keydown", onKey, true)
    setTimeout(finish, ms * speed())
  })
}

/**
 * Overlay heading: the painted title when one exists. Social-casino sessions use the
 * translated text instead, because several titles contain restricted words ("WIN").
 */
function heading(text: string): string {
  const img = isSocial() ? null : titleImage(text)
  return img ? `<h1 class="title-img"><img src="${img}" alt="${text}" draggable="false"></h1>` : `<h1>${t(text)}</h1>`
}

// ================================================================ depth wheel (mystery buys)
/**
 * Slices of the Depth Wheel, clockwise from the pointer. Sizes are the real odds of
 * each outcome in that mode's published weights (60% no bonus, the rest by tier), so
 * the wheel shows exactly what the book decided. "" is the no-bonus outcome.
 */
const WHEEL: Record<string, [string, number][]> = {
  mystery: [["", 20], ["S", 25], ["", 20], ["U", 10], ["", 20], ["H", 5]],
  mystery_deep: [["", 30], ["S", 30], ["", 30], ["H", 10]],
}
const WHEEL_FILL: Record<string, string> = { "": "#262e31", S: "#e9ad2c", U: "#2bb3a3", H: "#8a47d6" }
const WHEEL_SPIN_MS = 4600

const WHEEL_ART: Record<string, string> = { "": "still", S: "undertow", U: "maelstrom", H: "abyssal" }
/** Wheel geometry in SVG units (viewBox -100..100), fitted to the painted rim. */
const WHEEL_R = 78 // slices tuck under the rim, whose inner edge is at r 74.7
const RIM_SCALE = 0.1623 // rim art: 1254 px, centre (625, 622), inner edge 460 px, knots 610 px

function wheelSvg(slices: [string, number][]): string {
  const xy = (a: number, r: number) => [r * Math.sin((a * Math.PI) / 180), -r * Math.cos((a * Math.PI) / 180)] as const
  const pt = (a: number, r: number) => xy(a, r).map((v) => v.toFixed(2)).join(",")
  const chord = (deg: number, r: number) => 2 * r * Math.sin((Math.min(deg, 120) * Math.PI) / 360)
  const keys = [...new Set(slices.map(([k]) => k))]
  const R = WHEEL_R
  const defs = keys.map((k) => `<pattern id="wash-${WHEEL_ART[k]}" patternUnits="userSpaceOnUse" x="${-R}" y="${-R}" width="${2 * R}" height="${2 * R}"><image href="${asset(`ui/wheel/wash_${WHEEL_ART[k]}`)}" width="${2 * R}" height="${2 * R}" preserveAspectRatio="xMidYMid slice"/></pattern>`).join("")
  let a = 0
  let fills = ""
  let marks = ""
  slices.forEach(([k, w], i) => {
    const a0 = a
    const a1 = a + w * 3.6
    a = a1
    const span = a1 - a0
    const mid = (a0 + a1) / 2
    const large = span > 180 ? 1 : 0
    fills += `<path class="slice" data-i="${i}" d="M0,0 L${pt(a0, R)} A${R},${R} 0 ${large} 1 ${pt(a1, R)} Z" fill="url(#wash-${WHEEL_ART[k]})"/>`
    fills += `<line x1="0" y1="0" x2="${xy(a0, R)[0].toFixed(2)}" y2="${xy(a0, R)[1].toFixed(2)}" class="sep"/>`
    const name = k ? TIER[k]!.name.toUpperCase() : t("STILL WATER")
    const em = Math.min(25, chord(span, 45) * 0.8)
    const fs = Math.min(7.5, (chord(span, 63) * 0.86) / (name.length * 0.62))
    marks += `<g class="mark" data-i="${i}" transform="rotate(${mid.toFixed(2)})">
      <image href="${asset(`ui/wheel/emblem_${WHEEL_ART[k]}`)}" x="${(-em / 2).toFixed(2)}" y="${(-45 - em / 2).toFixed(2)}" width="${em.toFixed(2)}" height="${em.toFixed(2)}"/>
      <text class="wl" x="0" y="-63.5" font-size="${fs.toFixed(2)}" text-anchor="middle" dominant-baseline="central">${name}</text></g>`
  })
  const rim = RIM_SCALE
  return `<svg class="wheel-svg" viewBox="-100 -100 200 200" aria-hidden="true">
    <defs>${defs}<radialGradient id="wheel-shade"><stop offset="55%" stop-color="#171b1d" stop-opacity="0"/><stop offset="100%" stop-color="#171b1d" stop-opacity=".5"/></radialGradient></defs>
    <g class="wheel-rot">${fills}<circle r="${R}" fill="url(#wheel-shade)" pointer-events="none"/>${marks}</g>
    <image class="wheel-rim" href="${asset("ui/wheel/rim")}" x="${(-625 * rim).toFixed(2)}" y="${(-622 * rim).toFixed(2)}" width="${(1254 * rim).toFixed(2)}" height="${(1254 * rim).toFixed(2)}"/>
    <image class="wheel-hub" href="${asset("ui/wheel/hub")}" x="-25" y="-25" width="50" height="50"/></svg>`
}

/** Flash sprite is painted teal; these filters recolour it per outcome. */
const WHEEL_TINT: Record<string, string> = {
  "": "grayscale(1) brightness(1.3)",
  S: "hue-rotate(-128deg) saturate(1.6) brightness(1.1)",
  U: "none",
  H: "hue-rotate(95deg) saturate(1.3)",
}

/** Painted lettering where it exists (not in social-casino sessions), else text. */
function paintedTitle(text: string, cls: string, color = ""): string {
  const img = isSocial() ? null : titleImage(text)
  return img
    ? `<h2 class="${cls} painted"><img src="${img}" alt="${text}" draggable="false"></h2>`
    : `<h2 class="${cls}"${color ? ` style="color:${color}"` : ""}>${t(text)}</h2>`
}

/** Total odds per outcome, shown under the wheel. */
function wheelOdds(slices: [string, number][]): string {
  const total = new Map<string, number>()
  for (const [k, w] of slices) total.set(k, (total.get(k) ?? 0) + w)
  return [...total].map(([k, w]) => `<span><img src="${asset(`ui/wheel/emblem_${WHEEL_ART[k]}`)}" alt="">${k ? TIER[k]!.name : t("Still water")} ${w}%</span>`).join("")
}

/**
 * Mystery buys spin the Depth Wheel first and land it on the outcome already in the
 * book (its selectedMode event, or no bonus). Slam-stop and Space skip to the stop,
 * and players with reduced motion get the result without the spin.
 */
/**
 * The wheel waits for the player: the SPIN button, a tap on the hub, or Space / Enter.
 * The key press is stopped here so the game's own Space handler does not read it as a
 * slam-stop of the round that is about to play.
 */
function waitForWheelSpin(el: HTMLElement): Promise<void> {
  const btn = el.querySelector<HTMLButtonElement>(".wheel-spin")!
  el.classList.add("armed")
  btn.focus({ preventScroll: true })
  return new Promise((resolve) => {
    const go = () => {
      removeEventListener("keydown", onKey, true)
      el.classList.remove("armed")
      btn.disabled = true
      btn.classList.add("gone")
      resolve()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.code !== "Enter" && e.code !== "NumpadEnter") return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) go()
    }
    addEventListener("keydown", onKey, true)
    btn.addEventListener("click", go, { once: true })
    el.querySelector(".wheel")!.addEventListener("click", (e) => {
      if ((e.target as Element).closest(".wheel-hub-video, .wheel-hub")) go()
    })
  })
}

async function depthWheel(mode: string, tier: string | null): Promise<void> {
  const slices = WHEEL[mode]
  if (!slices) return
  const key = tier ?? ""
  const hits = slices.map((s, i) => [s, i] as const).filter(([s]) => s[0] === key)
  if (!hits.length) return
  // Pick one matching slice (weighted by size) and a point well inside it.
  let r = Math.random() * hits.reduce((n, [s]) => n + s[1], 0)
  let pick = hits[0]!
  for (const hEntry of hits) {
    r -= hEntry[0][1]
    if (r <= 0) { pick = hEntry; break }
  }
  const start = slices.slice(0, pick[1]).reduce((n, s) => n + s[1], 0) * 3.6
  const width = pick[0][1] * 3.6
  const target = start + width * (0.2 + Math.random() * 0.6)
  const turns = 5
  const finalDeg = turns * 360 - target
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
  const name = MODES.find((m) => m.id === mode)?.name ?? ""

  const el = h(`<div class="overlay wheel-ov" role="dialog" aria-label="${t("Depth Wheel")}"><img class="ov-backdrop" src="${asset("fx/overlay_backdrop")}" alt="">
    <div class="wheel-card">${paintedTitle("THE DEPTH WHEEL", "wheel-title")}<p class="wheel-sub">${name}</p>
      <div class="wheel"><img class="wheel-glow" src="${asset("ui/wheel/glow")}" alt="">${wheelSvg(slices)}<div class="wheel-flash" style="--tint:${WHEEL_TINT[tier ?? ""]}"></div><img class="wheel-pointer" src="${asset("ui/wheel/pointer")}" alt="" draggable="false"></div>
      <div class="wheel-odds">${wheelOdds(slices)}</div>
      <div class="wheel-result" aria-live="polite"></div>
      <button class="wheel-spin" type="button" aria-label="${t("Spin the wheel")}"><img src="${asset("ui/spin")}" alt="" draggable="false"><span>${t("SPIN")}</span></button></div></div>`)
  translateTree(el)
  document.body.append(el)
  attachWheelLoops(el.querySelector<HTMLElement>(".wheel")!)
  const rot = el.querySelector<SVGGElement>(".wheel-rot")!
  await waitForWheelSpin(el)
  const ms = reduce ? 0 : WHEEL_SPIN_MS * speed()
  let skip: () => void = () => {}
  const skipped = new Promise<void>((res) => (skip = res))
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Space") { e.preventDefault(); e.stopImmediatePropagation(); skip() }
  }
  addEventListener("keydown", onKey, true)
  el.addEventListener("pointerdown", () => skip())
  const slamWatch = setInterval(() => { if (st.slam) skip() }, 80)

  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)))
  if (ms > 0) {
    sfx.spin()
    const anim = rot.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${finalDeg}deg)` }],
      { duration: ms, easing: "cubic-bezier(.12,.62,.08,1)", fill: "forwards" })
    // a tick each time a slice edge passes the pointer (pitch rises with speed)
    const edges = slices.reduce<number[]>((a, s0) => [...a, (a.at(-1) ?? 0) + s0[1] * 3.6], [])
    let lastEdges = 0
    let lastT = performance.now()
    let ticking = true
    const tickLoop = () => {
      if (!ticking) return
      const m = new DOMMatrix(getComputedStyle(rot).transform)
      const deg = (-Math.atan2(m.b, m.a) * 180) / Math.PI
      const progress = anim.effect?.getComputedTiming().progress ?? 1
      const total = progress * Math.abs(finalDeg)
      const passed = Math.floor(total / 360) * edges.length + edges.filter((e) => e <= (total % 360)).length
      const now = performance.now()
      if (passed > lastEdges && now - lastT > 28) {
        sfx.wheelTick(Math.min(1.25, 0.8 + 6 / Math.max(6, now - lastT)))
        lastT = now
      }
      lastEdges = passed
      void deg
      requestAnimationFrame(tickLoop)
    }
    requestAnimationFrame(tickLoop)
    await Promise.race([anim.finished.catch(() => {}), skipped])
    ticking = false
    anim.finish()
  } else {
    rot.style.transform = `rotate(${finalDeg}deg)`
  }
  clearInterval(slamWatch)
  rot.querySelectorAll(`[data-i="${pick[1]}"]`).forEach((n) => n.classList.add("hit"))
  el.classList.add(tier ? "landed" : "landed-calm")
  const res = el.querySelector(".wheel-result")!
  sfx.wheelLand(!!tier)
  if (tier) {
    res.innerHTML = `${paintedTitle(TIER[tier]!.name.toUpperCase(), "wheel-res-title", WHEEL_FILL[tier])}<span>${t("10 free spins unlocked")}</span>`
  } else {
    res.innerHTML = `${paintedTitle("STILL WATER", "wheel-res-title")}<span>${t("No bonus this time — the spin plays on")}</span>`
  }
  if (!reduce) el.querySelector(".wheel-flash")!.classList.add("go")
  // Give the result a moment, then let a tap or Space continue early.
  const hold = new Promise<void>((r2) => setTimeout(r2, 1500 * speed()))
  let cont: () => void = () => {}
  const tapped = new Promise<void>((r2) => (cont = r2))
  setTimeout(() => {
    el.addEventListener("pointerdown", () => cont())
    removeEventListener("keydown", onKey, true)
    addEventListener("keydown", function k(e) { if (e.code === "Space") { e.preventDefault(); cont(); removeEventListener("keydown", k, true) } }, true)
  }, 250)
  await Promise.race([hold, tapped])
  removeEventListener("keydown", onKey, true)
  exitAndRemove(el, [{ opacity: 1 }, { opacity: 0 }], 240)
}

/** Hero switches to the victory pose for big-win and feature-end celebrations. */
function setHeroCelebrating(on: boolean) {
  document.querySelector(".hero")?.classList.toggle("celebrating", on)
}

/** Camera shake on the play area for the heaviest hits (composited transform; skipped for reduced motion). */
function shake(strength = 1) {
  if (prefersReduced()) return
  const k = 7 * strength
  document.querySelector<HTMLElement>(".stage")?.animate([
    { transform: "none" }, { transform: `translate(${-k}px, ${k * 0.6}px)` }, { transform: `translate(${k * 0.8}px, ${-k * 0.5}px)` },
    { transform: `translate(${-k * 0.5}px, ${k * 0.3}px)` }, { transform: `translate(${k * 0.25}px, 0)` }, { transform: "none" },
  ], { duration: 420 * speed(), easing: "ease-out" })
}

async function countUpOverlay(title: string, units: number, ms: number) {
  setHeroCelebrating(true)
  try {
    await countUpOverlayInner(title, units, ms)
  } finally {
    setHeroCelebrating(false)
  }
}

async function countUpOverlayInner(title: string, units: number, ms: number) {
  const amountId = `amt-${Math.random().toString(36).slice(2)}`
  const p = overlay(`${heading(title)}<div class="amount" id="${amountId}">${fmt(0)}</div>`, ms)
  // big wins count up over a shimmer and land on a stinger; a small feature total gets a quiet chime
  const quiet = title === "FEATURE COMPLETE"
  if (quiet) sfx.featureEnd()
  else sfx.bigWinStart()
  let landed = quiet
  const land = () => {
    if (landed) return
    landed = true
    sfx.bigWinEnd()
    shake(1)
  }
  const start = performance.now()
  const dur = ms * 0.6 * speed()
  const tick = () => {
    const el = document.getElementById(amountId)
    if (!el) return land()
    const k = Math.min(1, (performance.now() - start) / dur)
    el.textContent = fmt(bookToApi(units * (1 - Math.pow(1 - k, 3))))
    if (k < 1) requestAnimationFrame(tick)
    else land()
  }
  requestAnimationFrame(tick)
  await p
  land()
}

const bigWinLabel = (x: number) => BIG_WINS.find(([min]) => x >= min)?.[1] ?? null

// ================================================================ event playback
type Pos = { reel: number; row: number }

// ---------------------------------------------------------------- reel motion
const prefersReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const isScatter = (c: Code) => c === "S" || c === "S2"
/** Symbols shown on the blurred spinning strips (never the mega or the scatters). */
const STRIP_POOL: Code[] = ["L1", "L2", "L3", "L4", "L5", "H1", "H2", "H3", "H4", "H5", "W"]
/** Reel timing in ms at normal speed (scaled by speed(): turbo 0.45, slam 0.15). */
const REEL = {
  outStagger: 35, out: 240, spinLead: 360, gap: 120, stop: 300, rowStagger: 22,
  tease: 1200, teaseNext: 950, // extra spin time per teased reel
}

/** Like sleep(), but finishes within a frame or two once the player slam-stops. */
function waitSlam(ms: number): Promise<void> {
  const end = performance.now() + ms * speed()
  return new Promise((res) => {
    const tick = () => {
      const left = end - performance.now()
      if (left <= 0 || st.slam) return res()
      setTimeout(tick, Math.min(left, 30))
    }
    tick()
  })
}

/**
 * Drop curve as a CSS linear() easing: the symbol arrives already moving (v0), accelerates
 * like it is falling, hits at `impact`, rebounds by `bounce` (fraction of the drop) and settles.
 * Sampled finely so the motion stays smooth; falls back to a cubic-bezier where linear()
 * is not supported (older Safari).
 */
const LINEAR_OK = typeof CSS !== "undefined" && CSS.supports?.("animation-timing-function", "linear(0, 1)")
const easingCache = new Map<string, string>()
function dropEasing(bounce: number, v0 = 0.35, impact = 0.68): string {
  if (!LINEAR_OK) return "cubic-bezier(.45,.05,.55,1.15)"
  const key = `${bounce.toFixed(3)}|${v0}|${impact}`
  const hit = easingCache.get(key)
  if (hit) return hit
  const pts: string[] = []
  const n = 48
  for (let i = 0; i <= n; i++) {
    const t = i / n
    let x: number
    if (t <= impact) {
      const u = t / impact
      x = v0 * u + (1 - v0) * u * u
    } else {
      const tau = (t - impact) / (1 - impact)
      x = 1 - bounce * Math.sin(Math.PI * tau) * Math.pow(1 - tau, 0.6)
    }
    pts.push(`${x.toFixed(4)} ${(t * 100).toFixed(2)}%`)
  }
  const v = `linear(${pts.join(", ")})`
  easingCache.set(key, v)
  return v
}

/** Small squash on the symbol art at the moment of impact (separate element: no transform clash). */
function squashAt(cell: HTMLElement, at: number, strength = 1) {
  const art = cell.querySelector<HTMLElement>(".art")
  if (!art || prefersReduced()) return
  const k = 0.07 * strength
  art.animate([
    { transform: "none" },
    { transform: `scale(${1 + k * 0.6}, ${1 - k})`, offset: 0.35 },
    { transform: "none" },
  ], { duration: 190 * speed(), delay: at, easing: "ease-out" })
}

/** A blurred column of random symbols scrolling down, shown while a reel spins. */
function spinStrip(r: number): { el: HTMLElement; anim: Animation } {
  const pick = () => STRIP_POOL[Math.floor(Math.random() * STRIP_POOL.length)]!
  const items = Array.from({ length: N * 2 }, () => `<div class="strip-cell">${symbolSvg(pick())}</div>`).join("")
  const el = h(`<div class="reel-strip" style="left:${(r * 100) / N}%"><div class="strip-inner">${items}</div></div>`)
  $(".symbols").append(el)
  const anim = el.firstElementChild!.animate([{ transform: "translateY(-50%)" }, { transform: "translateY(0)" }],
    { duration: 300, iterations: Infinity, easing: "linear" })
  // fade in just behind the old symbols leaving this reel
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 * speed(), delay: (r * REEL.outStagger + REEL.out * 0.55) * speed(), fill: "backwards" })
  return { el, anim }
}

/** Drop a column of cells into place with a landing bounce (bottom row first). */
function landColumn(els: HTMLElement[], fromRows: number, heavy: boolean): Animation[] {
  const reduce = prefersReduced()
  const dur = (heavy ? REEL.stop * 1.3 : REEL.stop) * speed()
  const easing = dropEasing(heavy ? 0.075 : 0.05, 0.45)
  return els.map((el, c) => {
    const delay = (N - 1 - c) * REEL.rowStagger * speed()
    if (reduce) return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 * speed(), delay, fill: "backwards" })
    squashAt(el, delay + dur * 0.68, heavy ? 1.4 : 1)
    return el.animate([{ transform: `translateY(${-fromRows * 100}%)` }, { transform: "translateY(0)" }],
      { duration: dur, delay, easing, fill: "backwards" })
  })
}

/** One dimming layer over the board while reels tease (scatters sit above it). */
function setTeaseDim(on: boolean) {
  let dim = document.querySelector<HTMLElement>(".symbols .tease-dim")
  if (!dim) {
    dim = h(`<div class="tease-dim"></div>`)
    $(".symbols").append(dim)
  }
  dim.classList.toggle("on", on)
}

/** Tease frame over a reel that is about to stop with a bonus in reach. */
function teaseColumn(r: number, level: number): HTMLElement {
  const el = h(`<div class="tease-col lv${Math.min(level, 4)}" style="left:${(r * 100) / N}%"><i></i><b class="sonar"></b><b class="sonar s2"></b></div>`)
  $(".grid").append(el)
  return el
}

async function evReveal(e: BookEvent) {
  const board = (e.board as { name: Code }[][]).map((reel) => reel.map((s) => s.name))
  if ((e.gameType as string) === "basegame") {
    resetSpots(1)
    st.mega = null
  }
  const reduce = prefersReduced()
  // 1. the old board drops out, reel by reel
  const old = [...document.querySelectorAll<HTMLElement>(".symbols .cell")]
  old.forEach((el) => {
    const r = Math.round((parseFloat(el.style.left) * N) / 100)
    const a = reduce
      ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 * speed(), fill: "forwards" })
      : el.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(130%)", opacity: 0 }],
          { duration: REEL.out * speed(), delay: r * REEL.outStagger * speed(), easing: "cubic-bezier(.55,0,1,.45)", fill: "forwards" })
    a.finished.then(() => el.remove(), () => el.remove())
  })
  // 2. every reel spins as a blurred strip until its stop
  const strips = reduce ? [] : Array.from({ length: N }, (_, r) => spinStrip(r))
  st.board = board
  await waitSlam(reduce ? 140 : REEL.spinLead)
  // 3. reels stop left to right; with two scatters down, the rest slow down and tease
  let scatters = 0
  let teased = 0
  for (let r = 0; r < N; r++) {
    let tease: HTMLElement | null = null
    if (scatters >= 2 && !st.slam && !reduce) {
      tease = teaseColumn(r, scatters)
      setTeaseDim(true)
      const strip = strips[r]!
      strip.el.classList.add("teased") // stays bright above the dimming layer
      const total = (teased ? REEL.teaseNext : REEL.tease) * speed()
      const t0 = performance.now()
      sfx.teaseStart(scatters)
      tensionLean(true)
      // the reel visibly loses speed while it teases (eased every frame, no steps)
      let raf = 0
      const slow = () => {
        const k = Math.min(1, (performance.now() - t0) / total)
        strip.anim.playbackRate = 1 - 0.8 * (1 - Math.pow(1 - k, 2.2))
        if (k < 1) raf = requestAnimationFrame(slow)
      }
      raf = requestAnimationFrame(slow)
      await waitSlam(teased ? REEL.teaseNext : REEL.tease)
      cancelAnimationFrame(raf)
      teased++
    } else if (r > 0) {
      await waitSlam(REEL.gap)
    }
    // stop reel r
    const els: HTMLElement[] = []
    for (let c = 0; c < N; c++) {
      const el = makeCell(board[r]![c]!, r, c, c)
      cells[r]![c] = el
      els.push(el)
    }
    const strip = strips[r]
    if (strip) {
      strip.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 * speed(), easing: "ease-out", fill: "forwards" }).finished.then(() => strip.el.remove())
    }
    const anims = landColumn(els, 1.25, !!tease)
    sfx.land(r)
    const here = board[r]!.filter(isScatter).length
    if (here) {
      void Promise.all(anims.map((a) => a.finished)).then(() => {
        for (let c = 0; c < N; c++) if (isScatter(board[r]![c]!)) {
          playSymbol(cells[r]![c], 0, 900)
          cells[r]![c]?.classList.add("scat-land")
          fx("fx/glow_ring", "fx-glow", { reel: r, row: c }, 1.6)
          ripple({ reel: r, row: c })
        }
      })
    }
    void Promise.all(anims.map((a) => a.finished)).then(() => {
      for (let c = 0; c < N; c++) if (board[r]![c] === "W") landAccent(cells[r]![c], { reel: r, row: c })
    }, () => {})
    scatters += here
    if (here) {
      sfx.scatterLand(scatters)
      levAct.flinch()
    }
    if (tease) {
      const t = tease
      t.classList.add("done")
      setTimeout(() => t.remove(), 260 * speed())
    }
  }
  setTeaseDim(false)
  sfx.teaseStop()
  tensionLean(false)
  await sleep(REEL.stop + (N - 1) * REEL.rowStagger + 40)
  document.querySelectorAll(".cell.scat-land").forEach((el) => el.classList.remove("scat-land"))
}

/**
 * Symbol animation strips (video/ SymbolAnim, 24 frames played over 1 s): each symbol moves by its
 * own parts -- tentacles, arms, lure, needle, swirl, ink and wash -- instead of the whole image.
 * The strip is shown over the static art at the same place and size and stepped frame by frame
 * (a transform on a clipped strip: composited). Not for the mega Leviathan, which is sliced.
 */
const ANIM_FRAMES = 24
const ANIMATED = new Set<Code>(["L1", "L2", "L3", "L4", "L5", "H1", "H2", "H3", "H4", "H5", "W", "S", "S2"])
function playSymbol(cell: HTMLElement | null | undefined, delayMs = 0, ms = 1000) {
  const code = cell?.dataset.code as Code | undefined
  if (!cell || !code || !ANIMATED.has(code) || cell.querySelector(".sym-anim") || prefersReduced()) return
  const box = h(`<div class="sym-anim${PANEL.has(code) ? " panel" : ""}"><img src="${asset(`sym/anim/${code}`)}" alt="" draggable="false"></div>`)
  cell.append(box)
  const strip = box.firstElementChild as HTMLElement
  const run = strip.animate([{ transform: "translateX(0)" }, { transform: `translateX(${(-100 * (ANIM_FRAMES - 1)) / ANIM_FRAMES}%)` }],
    { duration: ms * speed(), delay: delayMs * speed(), easing: `steps(${ANIM_FRAMES}, jump-none)`, fill: "both" })
  // swap from the static art only once the strip is on screen (no blank frame while it decodes)
  const art = cell.querySelector<HTMLElement>(".art")
  const show = () => { box.classList.add("on"); if (art) art.style.visibility = "hidden" }
  const done = () => { if (art) art.style.visibility = ""; box.remove() }
  setTimeout(show, delayMs * speed())
  run.finished.then(done, done)
}

/** A wild or compass landing comes alive at once (and the water rings out from a wild). */
function landAccent(cell: HTMLElement | null | undefined, at: Pos) {
  if (!cell || prefersReduced()) return
  playSymbol(cell, 0, 900)
  if (cell.dataset.code === "W") ripple(at)
}

/** Between rounds a wild or compass on the board stirs every few seconds. */
function symbolIdle() {
  setTimeout(() => {
    if (!st.busy && !st.modal && !document.hidden && !document.querySelector(".overlay, .intro, .vs, .wheel-ov")) {
      const specials = [...document.querySelectorAll<HTMLElement>('.symbols .cell[data-code="W"], .symbols .cell[data-code="S"], .symbols .cell[data-code="S2"]')]
      const pick = specials[Math.floor(Math.random() * specials.length)]
      if (pick) playSymbol(pick, 0, 1300)
    }
    symbolIdle()
  }, 3500 + Math.random() * 3500)
}

async function evWinInfo(e: BookEvent) {
  heroAct.nod()
  const wins = e.wins as { symbol: Code; clusterSize: number; win: number; positions: Pos[]; meta: { clusterMult: number; overlay: Pos } }[]
  for (const w of wins) {
    const o0 = w.meta.overlay
    for (const p of w.positions) {
      const cell = cells[p.reel]![p.row]
      cell?.classList.add("win")
      playSymbol(cell, Math.hypot(p.reel - o0.reel, p.row - o0.row) * 40)
    }
    const o = w.meta.overlay
    const pop = h(`<div class="win-pop" style="left:${((o.reel + 0.5) * 100) / N}%;top:${((o.row + 0.5) * 100) / N}%">${fmt(bookToApi(w.win))}</div>`)
    $(".grid").append(pop)
    setTimeout(() => pop.remove(), 950 * speed())
    fx("fx/glow_ring", "fx-glow", o, Math.min(4, 1.2 + w.positions.length / 6))
    st.lastBursts.push(o)
  }
  const top = [...wins].sort((a, b) => b.win - a.win)[0]!
  const mult = top.meta.clusterMult > 1 ? ` ×${top.meta.clusterMult}` : ""
  const rank = /^L[1-5]$/.test(top.symbol) // card ranks read "8 × Q"; creatures "8 KRAKEN"
  st.pendingLine = `${top.clusterSize}${rank ? " ×" : ""} ${SYMBOL_NAMES[top.symbol].toUpperCase()}${mult}${wins.length > 1 ? ` +${wins.length - 1}` : ""}`
  sfx.win(Math.min(4, Math.ceil(Math.log10(1 + (e.totalWin as number) / 100) * 2)))
}

async function evTumbleWin(e: BookEvent) {
  const amt = e.amount as number
  setWinReadout(st.spinBase + amt)
  banner(`${st.pendingLine} · TUMBLE ${fmt(bookToApi(amt))}`)
  await sleep(700)
}

async function evGrid(e: BookEvent) {
  setSpots(e.gridMultipliers as number[][])
}

/**
 * Power-up callout over the board: the medallion from the boss track bursts out of a teal
 * glow ring with a water slash behind it (the Depth Wheel's art), then the name slams in,
 * lettered like the game's titles. Plays alongside the board effect; slam-stop shortens it.
 */
function announcePowerUp(feature: string, damage: number): Promise<void> {
  const n = LADDER.indexOf(feature) + 1
  if (n < 1) return Promise.resolve()
  const final = feature === "bossSlain"
  const el = h(`<div class="pu-call${final ? " final" : ""}" aria-live="polite">
    <img class="pu-ring" src="${asset("ui/wheel/glow")}" alt="">
    <img class="pu-slash" src="${asset("fx/water_slash")}" alt="">
    <img class="pu-medal" src="${asset(`ui/pu/${n}_${feature}`)}" alt="">
    <div class="pu-text"><span class="pu-k">${t("POWER-UP")} ${n} · ${Math.min(damage, BOSS_HP)} ${t("DAMAGE")}</span>
      <b class="pu-name">${t(POWER_NAMES[feature]!.toUpperCase())}</b></div>
  </div>`)
  if (prefersReduced()) el.classList.add("still")
  $(".grid").append(el)
  const ms = 1250 * speed()
  el.style.setProperty("--dur", `${ms}ms`)
  return new Promise((res) => setTimeout(() => { el.remove(); res() }, ms))
}

/**
 * Damage number: "-N" pops out of the winning cluster(s), floats up, then flies along an arc to the
 * HP bar's current edge, shrinking as it goes; the bar drops when it lands (the caller awaits this).
 * One composited animation per number; reduced motion skips the flight.
 */
async function flyDamage(amount: number, before: number): Promise<void> {
  if (amount <= 0 || prefersReduced()) return
  const g = $(".grid").getBoundingClientRect()
  const chan = $(".hp-chan").getBoundingClientRect()
  const from = st.lastBursts.length ? st.lastBursts : [{ reel: 2.5, row: 2.5 }]
  // start at the middle of the winning clusters
  const ox = g.left + ((from.reduce((n, p) => n + p.reel, 0) / from.length + 0.5) * g.width) / N
  const oy = g.top + ((from.reduce((n, p) => n + p.row, 0) / from.length + 0.5) * g.height) / N
  // land on the edge of the remaining HP (the fill drains from the left)
  const tx = chan.left + chan.width * Math.min(1, before / BOSS_HP)
  const ty = chan.top + chan.height / 2
  const el = h(`<div class="dmg-fly">-${amount}</div>`)
  document.body.append(el)
  const lift = oy - Math.max(28, g.height * 0.07)
  const peak = Math.min(lift, ty) - g.height * 0.12
  const frames: Keyframe[] = [
    { transform: `translate(${ox}px, ${oy}px) translate(-50%, -50%) scale(.4)`, opacity: 0, offset: 0 },
    { transform: `translate(${ox}px, ${lift + 6}px) translate(-50%, -50%) scale(1.25)`, opacity: 1, offset: 0.22, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    { transform: `translate(${ox}px, ${lift}px) translate(-50%, -50%) scale(1)`, opacity: 1, offset: 0.38, easing: "cubic-bezier(0.55, 0, 0.9, 0.5)" },
  ]
  // the flight: points on a quadratic arc from the float position to the bar edge
  for (let i = 1; i <= 8; i++) {
    const k = i / 8, u = 1 - k
    const x = u * u * ox + 2 * u * k * ((ox + tx) / 2) + k * k * tx
    const y = u * u * lift + 2 * u * k * peak + k * k * ty
    frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${(1 - 0.45 * k).toFixed(3)})`, opacity: 1, offset: 0.38 + 0.62 * k })
  }
  await el.animate(frames, { duration: 760 * speed(), fill: "forwards" }).finished.catch(() => {})
  // a burst where it hits the bar, then gone
  el.animate([{ transform: `translate(${tx}px, ${ty}px) translate(-50%, -50%) scale(.55)`, opacity: 1 }, { transform: `translate(${tx}px, ${ty}px) translate(-50%, -50%) scale(1.1)`, opacity: 0 }],
    { duration: 220 * speed(), easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" }).finished.then(() => el.remove(), () => el.remove())
}

async function evFeature(e: BookEvent) {
  const info = (e.info as Record<string, unknown>[])[0]!
  if (e.featureType === "damage") {
    const total = info.damage as number
    await flyDamage((info.added as number | undefined) ?? Math.max(0, total - st.damage), st.damage)
    setDamage(total, true)
    sfx.hit()
    return
  }
  const feature = info.feature as string
  const positions = info.positions as Pos[]
  banner(`POWER-UP · ${POWER_NAMES[feature] ?? feature}`)
  sfx.power()
  heroAct.thrust()
  levAct.roar()
  const shout = announcePowerUp(feature, info.damage as number)
  if (feature === "bossSlain") {
    const r0 = Math.min(...positions.map((p) => p.reel))
    const c0 = Math.min(...positions.map((p) => p.row))
    st.mega = { r0, c0, n: info.size as number }
    setDamage(BOSS_HP)
    sfx.roar()
    shake(1.4)
    await overlay(`${heading("THE LEVIATHAN RISES")}<p>A ${info.size}×${info.size} Leviathan surfaces</p>`, 1800)
  }
  for (const p of positions) cells[p.reel]![p.row]?.classList.add("affect")
  await Promise.all([sleep(700), shout])
  for (const p of positions) cells[p.reel]![p.row]?.classList.remove("affect")
}

async function evUpdateBoard(e: BookEvent) {
  const board = (e.board as { name: Code }[][]).map((reel) => reel.map((s) => s.name))
  const changed: Pos[] = []
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++)
      if (board[r]![c] !== st.board[r]![c] || board[r]![c] === "H6") changed.push({ reel: r, row: c })
  st.board = board
  if (!changed.length) return
  const reduce = prefersReduced()
  const mega = changed.some((p) => board[p.reel]![p.row] === "H6")
  // ripple outward from the centre of the change (the mega symbol assembles slice by slice)
  const cx = changed.reduce((n, p) => n + p.reel, 0) / changed.length
  const cy = changed.reduce((n, p) => n + p.row, 0) / changed.length
  const step = (mega ? 55 : 40) * speed()
  const delay = (p: Pos) => Math.hypot(p.reel - cx, p.row - cy) * step
  const half = 130 * speed()
  // the old symbol turns edge-on ...
  if (!reduce)
    for (const p of changed)
      cells[p.reel]![p.row]?.animate([{ transform: "perspective(600px) rotateY(0deg)" }, { transform: "perspective(600px) rotateY(90deg) scale(.96)" }],
        { duration: half, delay: delay(p), easing: "cubic-bezier(0.55, 0, 1, 0.45)", fill: "forwards" })
  const longest = Math.max(...changed.map(delay))
  await new Promise((res) => setTimeout(res, reduce ? 0 : longest + half))
  // ... and the new one turns face-on with a flash
  for (const p of changed) {
    placeCell(p.reel, p.row, board[p.reel]![p.row]!)
    const cell = cells[p.reel]![p.row]!
    cell.classList.add("morph")
    if (!reduce)
      cell.animate([{ transform: "perspective(600px) rotateY(-90deg) scale(.96)" }, { transform: "perspective(600px) rotateY(8deg) scale(1.04)", offset: 0.7 }, { transform: "perspective(600px) rotateY(0deg) scale(1)" }],
        { duration: 300 * speed(), delay: delay(p), easing: EASE_OUT, fill: "backwards" })
  }
  await sleep(mega ? 700 : 520)
}

async function evTumble(e: BookEvent) {
  const exploding = e.explodingSymbols as Pos[]
  const newSyms = (e.newSymbols as { name: Code }[][]).map((reel) => reel.map((s) => s.name))
  const reduce = prefersReduced()
  // 1. winning symbols burst, rippling out from the middle of the win
  const cx = exploding.reduce((n, p) => n + p.reel, 0) / exploding.length
  const cy = exploding.reduce((n, p) => n + p.row, 0) / exploding.length
  let popEnd = 0
  for (const p of exploding) {
    const el = cells[p.reel]![p.row]
    if (!el) continue
    el.classList.remove("win")
    el.style.transformOrigin = "50% 50%"
    const delay = Math.hypot(p.reel - cx, p.row - cy) * 28 * speed()
    popEnd = Math.max(popEnd, delay)
    el.classList.add("bursting")
    el.animate(reduce ? [{ opacity: 1 }, { opacity: 0 }] : [
      { transform: "scale(1)", opacity: 1, easing: "cubic-bezier(.2,.8,.3,1)" },
      { transform: "scale(1.16)", opacity: 1, offset: 0.32, easing: "cubic-bezier(.6,0,.9,.4)" },
      { transform: "scale(.82)", opacity: 0 },
    ], { duration: 360 * speed(), delay, fill: "forwards" })
  }
  sfx.pop()
  for (const o of st.lastBursts.splice(0)) fx("fx/ink_splash", "fx-ink", o, 2.2)
  bubbleUp(exploding)
  await sleep(340 + popEnd / speed())
  // 2. survivors fall under gravity, new symbols drop in from above (bottom first)
  const gone = new Set(exploding.map((p) => `${p.reel},${p.row}`))
  let longest = 0
  for (let r = 0; r < N; r++) {
    const survivors: { code: Code; el: HTMLElement; from: number }[] = []
    for (let c = 0; c < N; c++) {
      const el = cells[r]![c]!
      if (gone.has(`${r},${c}`)) el.remove()
      else survivors.push({ code: st.board[r]![c]!, el, from: c })
    }
    const fresh = newSyms[r] ?? []
    if (!fresh.length) continue
    st.board[r] = [...fresh, ...survivors.map((s) => s.code)]
    const moves: { el: HTMLElement; rows: number; row: number }[] = []
    survivors.forEach((s, i) => {
      const row = fresh.length + i
      cells[r]![row] = s.el
      if (row !== s.from) {
        s.el.style.top = topPct(row)
        moves.push({ el: s.el, rows: row - s.from, row })
      }
    })
    fresh.forEach((code, i) => {
      const el = makeCell(code, r, i, i)
      cells[r]![i] = el
      moves.push({ el, rows: fresh.length + 0.35, row: i })
    })
    for (const m of moves) {
      // longer falls take longer (gravity, ~sqrt of the distance) and bounce a touch more
      const dur = (210 + 120 * Math.sqrt(m.rows)) * speed()
      const delay = (r * 26 + (N - 1 - m.row) * 18) * speed()
      longest = Math.max(longest, dur + delay)
      if (reduce) {
        m.el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: dur, delay, fill: "backwards" })
        continue
      }
      m.el.animate([{ transform: `translateY(${-m.rows * 100}%)` }, { transform: "translateY(0)" }],
        { duration: dur, delay, easing: dropEasing(Math.min(0.07, 0.11 / m.rows), 0.08, 0.72), fill: "backwards" })
      squashAt(m.el, delay + dur * 0.72, Math.min(1.3, 0.6 + m.rows * 0.2))
    }
    setTimeout(() => sfx.fall(r), (r * 26 + 220) * speed())
  }
  await sleep(longest / speed() + 30)
}

async function playEvents(events: BookEvent[], opts: { mode: string }) {
  st.spinBase = 0
  setWinReadout(0)
  banner("")
  setDamage(0)
  setTierUi(null)
  let feature = false
  let finalUnits = 0
  if (WHEEL[opts.mode]) {
    const sel = events.find((e) => e.type === "selectedMode")
    await depthWheel(opts.mode, sel ? (sel.mode as string) : null)
  }
  for (const e of events) {
    switch (e.type) {
      case "reveal":
        if (e.gameType === "basegame") setDamage(0)
        await evReveal(e)
        break
      case "winInfo": await evWinInfo(e); break
      case "updateTumbleWin": await evTumbleWin(e); break
      case "updateGrid": await evGrid(e); break
      case "featureEvent": await evFeature(e); break
      case "updateBoard": await evUpdateBoard(e); break
      case "tumbleBoard": await evTumble(e); break
      case "setWin": break
      case "setTotalWin":
        st.spinBase = e.amount as number
        setWinReadout(st.spinBase)
        break
      case "freeSpinTrigger":
        heroAct.leap()
        levAct.roar()
        for (const p of e.positions as Pos[]) cells[p.reel]![p.row]?.classList.add("scat")
        sfx.scatter(5)
        shake(1.1)
        banner("THE COMPASS POINTS DOWN")
        await sleep(900)
        break
      case "selectedMode": {
        const tier = e.mode as string
        feature = true
        setTierUi(tier, 0)
        setDamage(0)
        sfx.featureIntro()
        sfx.music("bonus")
        await overlay(
          `${heading(TIER[tier]!.name.toUpperCase())}<p>${FREE_SPINS} FREE SPINS · every spot starts at ${TIER[tier]!.start}×</p>`,
          3000,
        )
        break
      }
      case "updateFreeSpin":
        setTierUi(st.tier, e.amount as number)
        banner("")
        break
      case "freeSpinEnd": {
        const units = e.amount as number
        const label = bigWinLabel(units / 100)
        await countUpOverlay(label ?? "FEATURE COMPLETE", units, 3200)
        break
      }
      case "wincap":
        sfx.bigWinEnd()
        setHeroCelebrating(true)
        await overlay(`${heading("MAX WIN")}<div class="amount">${fmt(bookToApi(WINCAP * 100))}</div><p>${WINCAP.toLocaleString("en-US")}× reached!</p>`, 4000)
        setHeroCelebrating(false)
        break
      case "finalWin":
        finalUnits = e.amount as number
        setWinReadout(finalUnits)
        break
    }
  }
  if (!feature && (opts.mode === "mystery" || opts.mode === "mystery_deep")) banner("STILL WATER · NO BONUS")
  else banner(finalUnits > 0 ? `WIN ${fmt(bookToApi(finalUnits))}` : "")
  if (!feature) {
    const label = bigWinLabel(finalUnits / 100)
    if (label) await countUpOverlay(label, finalUnits, 3200)
  }
  if (feature) sfx.music("base")
  setTierUi(null)
  setDamage(0)
  return finalUnits
}

// ================================================================ rounds
async function playRound(mode: string) {
  const provider = st.provider!
  const cost = MODE_COST[mode] ?? 1
  if (st.balance < st.bet * cost) {
    toast("Balance too low for this bet.", true)
    st.autoLeft = 0
    syncButtons()
    return false
  }
  sfx.unlock()
  sfx.spin()
  heroAct.brace()
  st.busy = true
  st.slam = false
  syncButtons()
  const started = performance.now()
  try {
    const res = await provider.play(st.bet, mode)
    setBalance(res.balance.amount)
    await playEvents(res.round.events, { mode })
    if (res.round.active) setBalance((await provider.endRound()).balance.amount)
    const minMs = Number(st.jur.minimumRoundDuration ?? 0)
    const elapsed = performance.now() - started
    if (minMs > elapsed) await new Promise((r) => setTimeout(r, minMs - elapsed))
    return true
  } catch (err) {
    console.warn(err)
    toast(String(err).includes("ERR_IPB") ? "Balance too low for this bet." : "Connection problem. Reload the game to finish any round in progress.", true)
    st.autoLeft = 0
    return false
  } finally {
    st.busy = false
    st.slam = false
    syncButtons()
  }
}

async function onSpin() {
  if (st.modal) return
  if (st.busy) {
    if (st.autoLeft > 0) {
      st.autoLeft = 0
      syncButtons()
      toast("Autoplay stopped")
    }
    if (!st.jur.disabledSlamstop) {
      st.slam = true
      syncButtons()
    }
    return
  }
  await playRound(st.ante ?? "base")
}

async function runAutoplay(count: number) {
  st.autoLeft = count
  syncButtons()
  while (st.autoLeft > 0) {
    const ok = await playRound(st.ante ?? "base")
    if (!ok) break
    st.autoLeft = Math.max(0, st.autoLeft - 1)
    syncButtons()
    const cost = MODE_COST[st.ante ?? "base"]!
    if (st.balance < st.bet * cost) {
      st.autoLeft = 0
      toast("Autoplay stopped: balance too low.")
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  st.autoLeft = 0
  syncButtons()
}

// ================================================================ modals
function modal(html: string, cls = ""): HTMLElement {
  st.modal = true
  const wrap = h(`<div class="modal-wrap"><div class="sheet ${cls}" role="dialog" aria-modal="true"><button class="x-close" aria-label="Close">${icon(UI_ICONS.close)}</button>${html}</div></div>`)
  const close = () => {
    wrap.classList.add("closing")
    st.modal = !!document.querySelector(".modal-wrap:not(.closing)")
    wrap.querySelector<HTMLElement>(".sheet")?.animate([{ transform: "none" }, { transform: "translateY(8px) scale(.98)" }], { duration: 180, easing: EASE_OUT, fill: "forwards" })
    exitAndRemove(wrap, [{ opacity: 1 }, { opacity: 0 }], 180)
  }
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap || (e.target as HTMLElement).closest(".x-close")) close()
  })
  ;(wrap as HTMLElement & { close: () => void }).close = close
  translateTree(wrap)
  document.body.append(wrap)
  return wrap
}
const closeModal = (el: HTMLElement) => (el as HTMLElement & { close: () => void }).close()

function confirmDialog(title: string, body: string, okLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    const m = modal(`<h2>${t(title)}</h2><p>${t(body)}</p><div class="row"><button class="btn ghost" data-no>${t("Cancel")}</button><button class="btn green" data-yes>${t(okLabel)}</button></div>`, "small")
    $("[data-yes]", m).onclick = () => { closeModal(m); resolve(true) }
    $("[data-no]", m).onclick = () => { closeModal(m); resolve(false) }
    $(".x-close", m).addEventListener("click", () => resolve(false))
  })
}

function openAutoplay() {
  if (st.busy) return
  let pick = 10
  const m = modal(
    `<h2>${t("Autoplay")}</h2><p>${t("Choose how many spins to play. Autoplay stops when your balance runs out; press SPIN at any time to stop it.")}</p>
     <div class="row choices">${[10, 25, 50, 100].map((n) => `<button data-n="${n}" class="${n === 10 ? "on" : ""}">${n}</button>`).join("")}</div>
     <div class="row"><button class="btn ghost" data-no>${t("Cancel")}</button><button class="btn green" data-yes>${t("Start autoplay")}</button></div>`,
    "small",
  )
  m.querySelectorAll<HTMLButtonElement>("[data-n]").forEach((b) => (b.onclick = () => {
    pick = Number(b.dataset.n)
    m.querySelectorAll("[data-n]").forEach((x) => x.classList.toggle("on", x === b))
  }))
  $("[data-no]", m).onclick = () => closeModal(m)
  $("[data-yes]", m).onclick = () => { closeModal(m); void runAutoplay(pick) }
}

const VOL: Record<string, number> = Object.fromEntries(MODES.map((x) => [x.id, x.vol]))
const ABYSS = new Set(["hunt", "deep_hunt", "mystery", "mystery_deep", "ultra"])

function buyCard(id: string, title: string, desc: string, illus: string, row2 = false): string {
  const isHunt = id === "hunt" || id === "deep_hunt"
  const active = st.ante === id
  const cost = MODE_COST[id]!
  // a hunt can always be switched off; anything else needs the balance for one round at this bet
  const short = st.balance < st.bet * cost && !(isHunt && active)
  return `<article style="background-image:url(${asset("ui/card")})" class="bcard${row2 ? " r2" : ""}${ABYSS.has(id) ? " has-abyss" : ""}${short ? " short" : ""}" data-mode="${id}">
    ${ABYSS.has(id) ? `<div class="abyss-badge"><span>${t("CHANCE OF")}<br>${t("ABYSSAL")}<br>${t("BONUS")}</span></div>` : ""}
    <h4>${t(title)}</h4>
    <div class="illus">${illus}</div>
    <div class="desc">${t(desc)}</div>
    <div class="vol"><b style="left:${VOL[id]}%"></b></div><div class="vol-l"><span>LOW</span><span>VOLATILITY</span><span>HIGH</span></div>
    <div class="price">${fmt(st.bet * cost)}</div>
    ${isHunt
      ? `<button class="btn ${active ? "gold" : "blue"}" data-hunt="${id}"${short ? " disabled" : ""}>${active ? "ACTIVE ✓" : "ACTIVATE"}</button>`
      : `<button class="btn green" data-buy="${id}"${short ? " disabled" : ""}>${t("BUY")}</button>`}
    ${short ? `<div class="short-note">${t("Balance too low")}</div>` : ""}
  </article>`
}

function openBuy() {
  if (st.busy || st.jur.disabledBuyFeature) return
  const art = (key: string, extra = "") => `<img class="illus-img" src="${asset(`ui/${key}`)}" alt="" draggable="false">${extra}`
  const fsArt = (n: number) => art("illus_freespins", `<span class="illus-mult">${n}×</span>`)
  const render = () => `
    <h2>${t("Buy Feature")}</h2>
    <div class="buy-grid">
      ${buyCard("hunt", "Leviathan Hunt", "Every bonus 10× as likely, every spin", art("illus_hunt"))}
      ${buyCard("deep_hunt", "Trench Hunt", "Maelstrom & Abyssal 150× as likely", art("illus_trench"))}
      ${buyCard("mystery", "Mystery Depths", "A hidden bonus — or nothing at all", art("illus_mystery", `<span class="pct">40%</span>`))}
      ${buyCard("mystery_deep", "Abyssal Mystery", "Undertow or Abyssal — or nothing", art("illus_mystery", `<span class="pct">40%</span>`))}
      ${buyCard("bonus", "Riptide", "10 free spins, spots start at 1×", fsArt(1), true)}
      ${buyCard("super", "Undertow", "10 free spins, spots start at 2×", fsArt(2))}
      ${buyCard("ultra", "Maelstrom", "10 free spins, spots start at 4×", fsArt(4))}
    </div>
    <div class="bet-panel"><span>${t("BET")}</span><button class="sq" data-bm>${icon(UI_ICONS.minus)}</button><span class="amt">${fmt(st.bet)}</span><button class="sq" data-bp>${icon(UI_ICONS.plus)}</button><span>${t("BALANCE")}: ${fmt(st.balance)}</span></div>`
  const m = modal(render())
  const sheet = $(".sheet", m)
  const wire = () => {
    sheet.querySelectorAll<HTMLButtonElement>("[data-hunt]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.hunt as "hunt" | "deep_hunt"
      if (b.disabled) return
      st.ante = st.ante === id ? null : id
      toast(st.ante ? `${id === "hunt" ? "Leviathan Hunt" : "Trench Hunt"} active — ${MODE_COST[id]}× bet every spin` : "Hunt deactivated")
      updateBetReadout()
      setTierUi(null)
      refresh()
    }))
    sheet.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => (b.onclick = async () => {
      const id = b.dataset.buy!
      if (b.disabled || st.balance < st.bet * MODE_COST[id]!) return
      const name = MODES.find((x) => x.id === id)!.name
      const ok = await confirmDialog(`Buy ${name}?`, `${MODES.find((x) => x.id === id)!.buys}. Price: ${fmt(st.bet * MODE_COST[id]!)}`, "Buy")
      if (!ok) return
      sfx.buy()
      closeModal(m)
      void playRound(id)
    }))
    $<HTMLButtonElement>("[data-bm]", sheet).onclick = () => { changeBet(-1); refresh() }
    $<HTMLButtonElement>("[data-bp]", sheet).onclick = () => { changeBet(1); refresh() }
  }
  const refresh = () => {
    const close = $(".x-close", sheet)
    sheet.innerHTML = ""
    sheet.append(close)
    sheet.insertAdjacentHTML("beforeend", render())
    translateTree(sheet)
    wire()
  }
  wire()
}

function payRow(code: Code) {
  const p = PAYTABLE[code]!
  const tiers = ["5–7", "8–10", "11–13", "14+"]
  return `<div class="pay"><span class="sv">${symbolSvg(code, undefined, true)}</span><div><div class="nm">${SYMBOL_NAMES[code]}</div><table>${tiers
    .map((k, i) => `<tr><td>${k}</td><td>${p[i]}×</td></tr>`).join("")}</table></div></div>`
}

function openInfo() {
  const rtpPct = "96.70%"
  const m = modal(`
    <h2>${t("Game Info")}</h2>
    <div class="toggle-row"><button class="btn ${sfx.muted ? "ghost" : "green"}" data-mute>${sfx.muted ? "SOUND OFF" : "SOUND ON"}</button><span>Sound effects</span></div>
    <div class="toggle-row"><button class="btn ${sfx.musicOn ? "green" : "ghost"}" data-music>${sfx.musicOn ? "MUSIC ON" : "MUSIC OFF"}</button><span>Music and ambience</span></div>

    <h3>How to play</h3>
    <p>${t("Abyssal Tide is played on a 6×6 grid. Clusters of 5 or more matching symbols joined horizontally or vertically win. Winning symbols are removed and new symbols fall in from above (a tumble); tumbles continue until no win remains. Wins are multiplied by the bet.")}</p>

    <h3>Paytable (× bet, by cluster size)</h3>
    <div class="pay-grid">${(["H5", "H4", "H3", "H2", "H1", "L5", "L4", "L3", "L2", "L1"] as Code[]).map(payRow).join("")}</div>

    <h3>Whirlpool Wild</h3>
    <div class="pay"><span class="sv">${symbolSvg("W", undefined, true)}</span><p>${t("Substitutes for every paying symbol. After a winning cluster that contains a Wild has paid, every multiplier spot under that cluster doubles, up to 64×.")}</p></div>

    <h3>Multiplier spots</h3>
    <p>${t("Every cell has a spot. In the base game all spots start at 1× and reset every spin. A cluster's multiplier is the sum of the spots above 1× that it covers; if every covered spot is 1×, the multiplier is 1×. In free spins, spots start at the feature's level and carry over between spins.")}</p>

    <h3>The Leviathan</h3>
    <p>${t("Every tumble deals damage equal to the number of winning symbols. Every 25 damage fires the next power-up, in order:")}</p>
    <ul>
      <li><b>25 Tidal Turn</b> — one paying symbol type becomes Wild</li>
      <li><b>50 Whirlpool Block</b> — a 2×2 block of Wilds</li>
      <li><b>75 Shallows Surge</b> — one low symbol type becomes Wild</li>
      <li><b>100 Shoal Block</b> — a 3×3 block of one symbol</li>
      <li><b>125 Twin Currents</b> — two paying symbol types become Wild</li>
      <li><b>150 Treasure Block</b> — a 3×3 block of a high symbol</li>
      <li><b>175 Twin Shallows</b> — two low symbol types become Wild</li>
      <li><b>200 Leviathan Rises</b> — the Leviathan is slain and a Leviathan block from 3×3 to 6×6 lands</li>
    </ul>
    <p>${t("Damage resets every base spin. In free spins it carries across all 10 spins.")}</p>
    <div class="pay"><span class="sv">${symbolSvg("H6", undefined, true)}</span><p>${t("Leviathan mega symbol pays by the cells it covers: 5–15 → 100×, 16–24 → 1,000×, 25–35 → 10,000×, 36 → 100,000×. A 3×3 pays 100×, 4×4 1,000×, 5×5 10,000×, 6×6 100,000×. Spot multipliers do not apply to it.")}</p></div>

    <h3>Sunken Compass &amp; free spins</h3>
    <div class="pay"><span class="sv">${symbolSvg("S", undefined, true)}</span><p>${t("Scatter. 3 Compasses award Riptide, 4 award Undertow, 5 award Maelstrom. Every feature is 10 free spins with no retriggers.")}</p></div>
    <div class="pay"><span class="sv">${symbolSvg("S2", undefined, true)}</span><p>${t("Abyssal Compass: on a 5-Compass trigger one Compass can upgrade to the Abyssal Compass (4 + Abyssal), awarding the Abyssal feature.")}</p></div>
    <table class="modes"><tr><th>Trigger</th><th>Feature</th><th>Spots start at</th></tr>
      <tr><td>3 Compasses</td><td>Riptide</td><td>1×</td></tr><tr><td>4 Compasses</td><td>Undertow</td><td>2×</td></tr>
      <tr><td>5 Compasses</td><td>Maelstrom</td><td>4×</td></tr><tr><td>4 + Abyssal Compass</td><td>Abyssal</td><td>8×</td></tr></table>

    <h3>Bet modes</h3>
    <table class="modes"><tr><th>Mode</th><th>Cost</th><th>What it buys</th><th>RTP</th><th>Max win</th></tr>
      ${MODES.map((x) => `<tr><td>${t(x.name)}</td><td>${MODE_COST[x.id]}× bet</td><td>${t(x.buys)}</td><td>${rtpPct}</td><td>100,000×</td></tr>`).join("")}
    </table>
    <p>${t("The maximum win is 100,000× the base bet in every mode; a round ends as soon as it is reached. Hunts are ante modes: while active, every spin costs the shown multiple of the bet. Mystery buys reveal their outcome after the purchase.")}</p>

    <h3>Buttons</h3>
    <div class="guide">
      <b>SPIN</b><span>${t("Places a bet at the current bet size (Space also spins). Press during a round to speed it up.")}</span>
      <b>+ / −</b><span>${t("Change the bet size through the levels offered for your session.")}</span>
      <b>BUY FEATURE</b><span>${t("Opens the feature menu: activate a hunt or buy a bonus.")}</span>
      <b>≡</b><span>${t("Opens this game information, including the sound toggle.")}</span>
      <b>AUTOPLAY</b><span>${t("Plays a confirmed number of spins in a row.")}</span>
      <b>TURBO</b><span>${t("Faster animations.")}</span>
      <b>BALANCE / WIN / BET</b><span>${t("Your balance, the win of the current round and the current bet.")}</span>
    </div>

    <h3>Disclaimer</h3>
    <p>${t("Malfunction voids all wins and plays. A consistent internet connection is required. In the event of a disconnection, reload the game to finish any uncompleted rounds. The expected return is calculated over many plays. The game display is not representative of any physical device and is for illustrative purposes only. Winnings are settled according to the amount received from the Remote Game Server and not from events within the web browser.")}</p>
    <p class="muted">Abyssal Tide © 2026. All rights reserved.</p>`)
  const mute = $<HTMLButtonElement>("[data-mute]", m)
  mute.onclick = () => {
    sfx.unlock()
    sfx.setMuted(!sfx.muted)
    mute.textContent = sfx.muted ? "SOUND OFF" : "SOUND ON"
    mute.className = `btn ${sfx.muted ? "ghost" : "green"}`
  }
  const music = $<HTMLButtonElement>("[data-music]", m)
  music.onclick = () => {
    sfx.unlock()
    sfx.setMusic(!sfx.musicOn)
    music.textContent = sfx.musicOn ? "MUSIC ON" : "MUSIC OFF"
    music.className = `btn ${sfx.musicOn ? "green" : "ghost"}`
  }
}

// ================================================================ bet
function changeBet(d: number) {
  if (st.busy) return
  st.betIdx = Math.max(0, Math.min(st.levels.length - 1, st.betIdx + d))
  sfx.click()
  updateBetReadout()
  syncButtons()
}

// ================================================================ boot
/** (Re)apply translatable labels — social mode can switch on after authenticate. */
function relabel() {
  $(".buy-badge span").textContent = t("BUY FEATURE")
  $(".bal .k").textContent = t("BALANCE")
  $(".winr .k").textContent = t("WIN")
  $(".betr .k").textContent = t("BET")
  const tag = $(".logo .tag")
  if (st.jur.displayRTP && !st.replay) {
    let rtp = document.querySelector<HTMLElement>(".rtp-tag")
    if (!rtp) {
      rtp = h(`<span class="tag rtp-tag"></span>`)
      tag.after(rtp)
    }
    rtp.textContent = "RTP 96.70%"
  }
  updateBetReadout()
}

function wire() {
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")
    if (!b || (b as HTMLButtonElement).disabled) return
    sfx.unlock()
    switch (b.dataset.act) {
      case "spin": void onSpin(); break
      case "plus": changeBet(1); break
      case "minus": changeBet(-1); break
      case "buy": openBuy(); break
      case "info": openInfo(); break
      case "auto":
        if (st.autoLeft > 0) { st.autoLeft = 0; syncButtons() } else openAutoplay()
        break
      case "turbo": st.turbo = !st.turbo; syncButtons(); break
    }
  })
  addEventListener("keydown", (e) => {
    if (e.code !== "Space" || st.jur.disabledSpacebar || st.replay) return
    if (st.modal || document.querySelector(".overlay")) return
    e.preventDefault()
    if (e.repeat) return
    sfx.unlock()
    void onSpin()
  })
}

function initialBoard() {
  const pool: Code[] = ["L1", "L2", "L3", "L4", "L5", "H1", "H2", "H3", "H4", "H5"]
  st.board = Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => pool[(r * 7 + c * 3 + ((r * c) % 5)) % pool.length]!))
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) placeCell(r, c, st.board[r]![c]!)
  resetSpots(1)
}

async function bootReplay() {
  document.body.classList.add("replay")
  $(".bar").hidden = true // no bet controls or balance in replay mode
  const tag = $(".logo .tag")
  tag.hidden = false
  tag.textContent = "REPLAY"
  const bar = h(`<div class="replay-bar"><span class="msg">${t("LOADING REPLAY…")}</span></div>`)
  document.body.append(bar)
  try {
    const round = await fetchReplay()
    st.bet = round.amount
    st.currency = round.currency
    const play = async () => {
      bar.innerHTML = `<span class="msg">${t("REPLAY")}</span>`
      sfx.unlock()
      sfx.music("base")
      const units = await playEvents(round.events, { mode: round.mode })
      bar.innerHTML = `<span class="msg">${t("TOTAL WIN")} ${fmt(bookToApi(units))}</span><button class="btn gold" data-again>${t("PLAY AGAIN")}</button>`
      $<HTMLButtonElement>("[data-again]", bar).onclick = play
    }
    bar.innerHTML = `<button class="btn green" data-play>${t("PLAY")}</button>`
    $<HTMLButtonElement>("[data-play]", bar).onclick = play
  } catch (err) {
    bar.innerHTML = `<span class="msg">${err instanceof ReplayNotFound ? "This round could not be found" : "This replay could not be loaded"}</span>`
  }
}

// ================================================================ studio splash + intro
const LOADER_MIN_MS = 2600 // the logo reveal and shine finish before the splash leaves
const LOADER_MAX_MS = 12000 // never hold the player on the splash longer than this

/** Drive the inline splash (index.html): real progress over `work`, then fade out. */
async function runLoader(work: Promise<unknown>[]): Promise<void> {
  const el = document.getElementById("loader")
  if (!el) return
  const fill = el.querySelector<HTMLElement>(".ld-fill")
  let done = 0
  const step = () => {
    done++
    const k = done / work.length
    if (fill) fill.style.transform = `scaleX(${Math.max(0.02, k)})`
    el.setAttribute("aria-valuenow", String(Math.round(k * 100)))
  }
  work.forEach((p) => p.then(step, step))
  await Promise.race([Promise.allSettled(work), new Promise((r) => setTimeout(r, LOADER_MAX_MS))])
  if (fill) fill.style.transform = "scaleX(1)"
  const wait = LOADER_MIN_MS - performance.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  el.classList.add("done")
  await new Promise((r) => setTimeout(r, 650))
  el.remove()
}

const SKIP_INTRO_KEY = "abyssal-tide:skip-intro"
function introSkipped(): boolean {
  try {
    return localStorage.getItem(SKIP_INTRO_KEY) === "1"
  } catch {
    return false
  }
}

/** Game intro: logo, three feature cards, "press to continue". Resolves when dismissed. */
function showIntro(): Promise<void> {
  const cards: [string, string, string, string][] = [
    ["teal", t("TUMBLE INTO THE DEEP"),
      t("Land 5 or more matching symbols in a cluster on the 6×6 grid. Winning symbols vanish and new ones tumble in from above."),
      `<img src="${asset("ui/illus_freespins")}" alt="" draggable="false">`],
    ["gold", t("HUNT THE LEVIATHAN"),
      t("Every winning symbol wounds the Leviathan. Every 25 damage unleashes a power-up, and at 200 it surfaces as a giant mega symbol."),
      `<span class="pu-row">${[1, 4, 8].map((n) => `<img src="${assetsMatching(`ui/pu/${n}_`)[0]}" alt="" draggable="false">`).join("")}</span>`],
    ["violet", t("100,000× MAX WIN"),
      t("Wild clusters double the multiplier spots beneath them, up to 64×. Chain them through the free spins for wins up to 100,000× the bet."),
      `<span class="wild-art"><img src="${asset("sym/W")}" alt="" draggable="false"><b>×64</b></span>`],
  ]
  const el = h(`<div class="intro" role="dialog" aria-modal="true" aria-label="${t("Game introduction")}">
    <div class="intro-fog"></div>
    <div class="intro-logo-wrap await-video"><img class="intro-logo" src="${asset("lettering/logo")}" alt="Abyssal Tide" draggable="false"></div>
    <div class="intro-cards">${cards.map(([c, title, body, art], i) => `
      <article class="intro-card glow-${c}" style="--i:${i};background-image:url(${asset("ui/card")})">
        <h3>${title}</h3><div class="intro-art">${art}</div><p>${body}</p>
      </article>`).join("")}</div>
    <button class="intro-go" type="button">${t("PRESS TO CONTINUE")}</button>
    <label class="intro-skip"><input type="checkbox"> ${t("Don't show this again")}</label>
  </div>`)
  translateTree(el)
  st.modal = true
  document.body.append(el)
  // the ink-brush reveal (60 fps clip); if it cannot start quickly the CSS drop-in plays instead
  const wrap = el.querySelector<HTMLElement>(".intro-logo-wrap")!
  void logoReveal(wrap).play(700).then(() => wrap.classList.remove("await-video"))
  const box = el.querySelector<HTMLInputElement>(".intro-skip input")!
  return new Promise((resolve) => {
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      removeEventListener("keydown", onKey, true)
      try {
        if (box.checked) localStorage.setItem(SKIP_INTRO_KEY, "1")
      } catch {
        /* storage blocked: the intro simply shows again next time */
      }
      sfx.click()
      el.classList.add("leaving")
      setTimeout(() => {
        el.remove()
        st.modal = !!document.querySelector(".modal-wrap:not(.closing)")
        resolve()
      }, prefersReduced() ? 0 : 420)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.code !== "Enter" && e.code !== "NumpadEnter") return
      e.preventDefault()
      e.stopImmediatePropagation() // never reaches the spin control
      if (!e.repeat) close()
    }
    addEventListener("keydown", onKey, true)
    el.addEventListener("click", (e) => {
      if ((e.target as Element).closest(".intro-skip")) return // ticking the box does not continue
      close()
    })
  })
}

/**
 * Showdown splash between the intro and the slot: a diagonal panel wipe, the harpooner and
 * the Leviathan slide in face to face, "THE HUNT BEGINS" slams in, then the screen fades
 * through black into the game. Tap / Space / Enter skips to the fade.
 */
function showShowdown(): Promise<void> {
  const reduce = prefersReduced()
  const el = h(`<div class="vs${reduce ? " still" : ""}" role="dialog" aria-label="${t("The hunt begins")}">
    <div class="vs-bg"><i class="vs-ray"></i><i class="vs-ray r2"></i></div>
    <img class="vs-slash s1" src="${asset("fx/water_slash")}" alt="">
    <img class="vs-slash s2" src="${asset("fx/water_slash")}" alt="">
    <img class="vs-ink k1" src="${asset("fx/ink_splash")}" alt=""><img class="vs-ink k2" src="${asset("fx/ink_splash")}" alt="">
    <div class="vs-char vs-hero"><div class="rig hero-rig">
      <img class="rig-l" src="${asset("chars/hero_coat")}" alt="" data-part="coat"><img class="rig-l" src="${asset("chars/hero_body")}" alt="">
      <img class="rig-l" src="${asset("chars/hero_scarf")}" alt="" data-part="scarf"><img class="rig-l" src="${asset("chars/hero_eyes")}" alt="" data-part="eyes">
    </div></div>
    <div class="vs-char vs-lev"><div class="rig lev-rig">
      <img class="rig-l" src="${asset("chars/lev_body")}" alt=""><img class="rig-l" src="${asset("chars/lev_head")}" alt="" data-part="head">
      <img class="rig-l" src="${asset("chars/lev_gills")}" alt="" data-part="gills">
    </div></div>
    <div class="vs-title"><img class="vs-title-slash" src="${asset("fx/water_slash")}" alt=""><h1>${t("THE HUNT BEGINS")}</h1></div>
    <div class="vs-title-clip"></div>
    <div class="vs-black"></div>
  </div>`)
  st.modal = true
  document.body.append(el)
  // timings in ms (scaled down for reduced motion)
  const T = reduce ? { slam: 150, hold: 1100 } : { slam: 820, hold: 1700 }
  const titleClip = titleHunt(el.querySelector<HTMLElement>(".vs-title-clip")!)
  return new Promise((resolve) => {
    let leaving = false
    const timers: number[] = []
    const leave = () => {
      if (leaving) return
      leaving = true
      timers.forEach(clearTimeout)
      removeEventListener("keydown", onKey, true)
      el.classList.add("out")
      setTimeout(() => {
        el.classList.add("reveal")
        st.modal = !!document.querySelector(".modal-wrap:not(.closing)")
        setTimeout(() => {
          el.remove()
          resolve()
        }, 480)
      }, reduce ? 150 : 380)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.code !== "Enter" && e.code !== "NumpadEnter") return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) leave()
    }
    addEventListener("keydown", onKey, true)
    el.addEventListener("click", leave)
    if (!reduce) timers.push(window.setTimeout(() => sfx.spin(), 120))
    timers.push(window.setTimeout(() => {
      // the title clip has its own slam (HUNT lands at +0.46 s, with the slam sound's impact)
      void titleClip.play(250).then((ok) => { if (ok) el.classList.add("clip-title") })
      el.classList.add("slammed")
      sfx.slam()
    }, T.slam))
    timers.push(window.setTimeout(leave, T.slam + T.hold))
  })
}

async function boot() {
  // Start audio on the first touch / key, so creating the AudioContext (tens of ms, once)
  // never lands in the same frame as the first spin animation.
  const warm = () => sfx.unlock()
  addEventListener("pointerdown", warm, { once: true, capture: true })
  addEventListener("keydown", warm, { once: true, capture: true })
  // Everything the game draws is decoded behind the splash, so nothing pops in later.
  const work: Promise<unknown>[] = [...preloadTracked(allAssetUrls()), document.fonts?.ready ?? Promise.resolve(),
    ...ONE_SHOT_CLIPS.map((u) => fetch(u).then((r) => r.blob()).catch(() => undefined))]
  if (params.get("social") === "true") setSocial(true)
  buildDom()
  startLoops()
  prepareActions()
  initCharacters(speed, () => !st.busy && !st.modal && !document.querySelector(".overlay, .intro, .vs, .wheel-ov"))
  symbolIdle()
  initialBoard()
  setDamage(0)
  setTierUi(null)
  wire()
  if (st.replay) {
    document.body.classList.add("replay")
    $(".bar").hidden = true // no bet controls in replay, not even behind the splash
    await runLoader(work)
    await bootReplay()
    return
  }
  st.provider = createProvider()
  if (st.provider.kind === "demo") {
    ;(window as unknown as { __sfx?: typeof sfx }).__sfx = sfx // QA hook (demo only)
    const tag = $(".logo .tag")
    tag.hidden = false
    tag.textContent = "DEMO"
  }
  const authP = st.provider.authenticate()
  work.push(authP)
  const ready = runLoader(work)
    .then(() => (introSkipped() ? undefined : showIntro()))
    .then(() => showShowdown())
    .then(() => sfx.music("base"))
  try {
    const auth = await authP
    st.jur = auth.jurisdiction as Record<string, unknown>
    if (st.jur.socialCasino) setSocial(true)
    st.currency = auth.balance.currency
    st.levels = auth.betLevels
    st.betIdx = Math.max(0, st.levels.indexOf(auth.defaultBet))
    setBalance(auth.balance.amount)
    relabel()
    syncButtons()
    await ready
    if (auth.activeRound) await resume(auth.activeRound)
  } catch (err) {
    console.warn(err)
    await ready
    toast("Could not connect to the game server. Please reload.", true)
  }
}

async function resume(round: PlayedRound) {
  toast("Resuming your unfinished round…")
  st.busy = true
  syncButtons()
  try {
    await playEvents(round.events, { mode: round.mode })
    setBalance((await st.provider!.endRound()).balance.amount)
  } finally {
    st.busy = false
    syncButtons()
  }
}

void boot()
