import React from "react"
import { AbsoluteFill, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion"
import { useSvgImage } from "./components"
import { theme } from "./theme"

/**
 * SymbolAnim: a 1 s win / landing animation for one symbol, rendered as a frame sequence and
 * stitched into a sprite strip for the game (scripts/render-symbols.mjs).
 *
 * Each symbol moves by its own parts (tools/symbol_parts.py), not as a whole image:
 *   ranks      the watercolour wash blooms and ripples behind the ink, the ink stays wet and flicks spatter
 *   H1         the jellyfish bell contracts twice and its tentacles stream
 *   H2         the nautilus jets back while its tentacles flow and the shell rocks
 *   H3         the angler lunges and snaps, its lure flares and bobs, fins flutter
 *   H4         the kraken's arms writhe, the mantle swells, the eyes burn
 *   H5         the sea churns behind the trident, the trident rises and a glint runs up it
 *   W          the whirlpool turns, its water twisting toward the centre
 *   S / S2     the compass needle spins and settles back on north with a wobble
 * Frame 0 and the last frame are the untouched painting, so the strip starts and ends at rest.
 */
const A = 1254 // source canvas
const META = {
  // tools/symbol_parts.py -> art/generated/symbols/parts/meta.json
  S: { pivot: [0.5439, 0.4195] },
  S2: { pivot: [0.5470, 0.4155] },
  H3: { lure: [0.8949, 0.2898] },
}

type Code = "L1" | "L2" | "L3" | "L4" | "L5" | "H1" | "H2" | "H3" | "H4" | "H5" | "W" | "S" | "S2"

const ease = theme.ease

/** Feathered region mask (white = moves). */
const Grad: React.FC<{ id: string; kind: "below" | "ellipse"; y0?: number; y1?: number; cx?: number; cy?: number; rx?: number; ry?: number; core?: string }> = (p) =>
  p.kind === "below" ? (
    <mask id={p.id} maskUnits="userSpaceOnUse" x={0} y={0} width={A} height={A}>
      <linearGradient id={`${p.id}g`} x1="0" x2="0" y1="0" y2="1">
        <stop offset={p.y0} stopColor="#000" /><stop offset={p.y1} stopColor="#fff" />
      </linearGradient>
      <rect width={A} height={A} fill={`url(#${p.id}g)`} />
    </mask>
  ) : (
    <mask id={p.id} maskUnits="userSpaceOnUse" x={0} y={0} width={A} height={A}>
      <radialGradient id={`${p.id}g`}><stop offset={p.core ?? "45%"} stopColor="#fff" /><stop offset="100%" stopColor="#000" /></radialGradient>
      <ellipse cx={(p.cx ?? 0.5) * A} cy={(p.cy ?? 0.5) * A} rx={(p.rx ?? 0.3) * A} ry={(p.ry ?? 0.3) * A} fill={`url(#${p.id}g)`} />
    </mask>
  )

/** Water-like warp: turbulence whose sampling point travels, so the deformation flows. */
const Warp: React.FC<{ id: string; freq: number; scale: number; dx: number; dy: number; seed?: number }> = ({ id, freq, scale, dx, dy, seed = 2 }) => (
  <filter id={id} x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={2} seed={seed} result="n" />
    <feOffset in="n" dx={dx} dy={dy} result="o" />
    <feDisplacementMap in="SourceGraphic" in2="o" scale={scale} xChannelSelector="R" yChannelSelector="G" />
  </filter>
)

export const SymbolAnim: React.FC<{ code: Code }> = ({ code }) => {
  const f = useCurrentFrame()
  const { durationInFrames: N } = useVideoConfig()
  const t = f / (N - 1)
  const e = Math.sin(Math.PI * t) // 0 -> 1 -> 0 envelope: rest at both ends
  const src = useSvgImage(staticFile(`sym/${code}.png`))
  const img = (href: string, extra: React.SVGProps<SVGImageElement> = {}) => <image href={href} width={A} height={A} {...extra} />
  let body: React.ReactNode = null

  if (code.startsWith("L")) {
    const ink = useSvgImage(staticFile(`sym/${code}_ink.png`))
    const wash = useSvgImage(staticFile(`sym/${code}_wash.png`))
    const bloom = 1 + 0.1 * e
    const flick = interpolate(t, [0.12, 0.3], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease.out })
    const drops = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2 + 0.4
      const k = interpolate(t, [0.14 + i * 0.012, 0.75], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      if (k <= 0 || k >= 1) return null
      const d = 330 + (i % 3) * 60
      return <circle key={i} cx={A / 2 + Math.cos(a) * d * ease.out(k)} cy={A / 2 + Math.sin(a) * d * ease.out(k) + 120 * k * k} r={(10 + (i % 4) * 5) * (1 - k * 0.6)} fill="#171b1d" opacity={1 - k} />
    })
    body = (
      <>
        <defs><Warp id="ww" freq={0.009} scale={46 * e} dx={160 * t} dy={-90 * t} /><Warp id="wi" freq={0.02} scale={9 * e} dx={-60 * t} dy={40 * t} seed={5} /></defs>
        <g transform={`translate(${A / 2} ${A / 2}) scale(${bloom}) translate(${-A / 2} ${-A / 2})`} filter="url(#ww)" opacity={1}>{img(wash)}</g>
        <g transform={`translate(${A / 2} ${A / 2}) rotate(${-4 * Math.sin(Math.PI * flick) * (1 - t)}) scale(${1 + 0.05 * Math.sin(Math.PI * flick)}) translate(${-A / 2} ${-A / 2})`} filter="url(#wi)">{img(ink)}</g>
        {drops}
      </>
    )
  } else if (code === "H1") {
    // bell contracts twice (propulsion), tentacles stream behind
    const pulse = Math.max(0, Math.sin(2 * Math.PI * t * 2 - Math.PI / 2) * 0.5 + 0.5) * e
    body = (
      <>
        <defs><Warp id="wt" freq={0.012} scale={70 * e} dx={0} dy={-260 * t} /><Grad id="mt" kind="below" y0={0.38} y1={0.6} /></defs>
        <g transform={`translate(${A / 2} ${A * 0.22}) translate(0 ${-50 * pulse}) scale(${1 + 0.06 * pulse} ${1 - 0.09 * pulse}) translate(${-A / 2} ${-A * 0.22})`}>
          {img(src)}
          <g mask="url(#mt)">{img(src, { filter: "url(#wt)" })}</g>
        </g>
      </>
    )
  } else if (code === "H2") {
    const jet = Math.sin(Math.PI * Math.min(1, t * 1.6)) * (t < 0.62 ? 1 : 0)
    body = (
      <>
        <defs><Warp id="wn" freq={0.014} scale={60 * e} dx={-200 * t} dy={30 * t} /><Grad id="mn" kind="ellipse" cx={0.27} cy={0.66} rx={0.32} ry={0.3} /></defs>
        <g transform={`translate(${70 * jet} 0) rotate(${4 * Math.sin(2 * Math.PI * t) * e} ${A * 0.6} ${A * 0.45})`}>
          {img(src)}
          <g mask="url(#mn)">{img(src, { filter: "url(#wn)" })}</g>
        </g>
      </>
    )
  } else if (code === "H3") {
    const [lx, ly] = META.H3.lure
    const snap = interpolate(t, [0, 0.22, 0.34, 0.6, 1], [0, 1, 0.2, 0.5, 0], { easing: ease.inOut })
    const flare = 0.4 + 0.6 * Math.abs(Math.sin(Math.PI * t * 3)) * e
    body = (
      <>
        <defs>
          <Warp id="wf" freq={0.018} scale={45 * e} dx={120 * t} dy={-60 * t} />
          <Warp id="wl" freq={0.01} scale={40 * e} dx={0} dy={-140 * t} seed={7} />
          <Grad id="mf" kind="ellipse" cx={0.16} cy={0.5} rx={0.22} ry={0.38} />
          <Grad id="ml" kind="ellipse" cx={lx - 0.06} cy={ly - 0.06} rx={0.16} ry={0.2} />
          <radialGradient id="lg"><stop offset="0%" stopColor="#fff6c8" stopOpacity={1} /><stop offset="35%" stopColor="#ffd36b" stopOpacity={0.7} /><stop offset="100%" stopColor="#ffd36b" stopOpacity={0} /></radialGradient>
        </defs>
        <g transform={`translate(${-60 * snap} ${10 * snap}) rotate(${-5 * snap} ${A * 0.55} ${A * 0.55})`}>
          {img(src)}
          <g mask="url(#mf)">{img(src, { filter: "url(#wf)" })}</g>
          <g mask="url(#ml)">{img(src, { filter: "url(#wl)" })}</g>
          <circle cx={lx * A} cy={ly * A} r={A * (0.05 + 0.07 * flare)} fill="url(#lg)" opacity={flare} style={{ mixBlendMode: "screen" }} />
        </g>
      </>
    )
  } else if (code === "H4") {
    const ang = 2 * Math.PI * t * 2
    body = (
      <>
        <defs>
          <Warp id="wa" freq={0.011} scale={85 * e} dx={Math.cos(ang) * 140} dy={Math.sin(ang) * 140} />
          <Grad id="ma" kind="below" y0={0.4} y1={0.62} />
          <radialGradient id="eg"><stop offset="0%" stopColor="#fff2a8" /><stop offset="40%" stopColor="#ffb22e" stopOpacity={0.8} /><stop offset="100%" stopColor="#ff7a00" stopOpacity={0} /></radialGradient>
        </defs>
        <g transform={`translate(${A / 2} ${A * 0.5}) scale(${1 + 0.05 * e} ${1 + 0.035 * e}) translate(${-A / 2} ${-A * 0.5})`}>
          {img(src)}
          <g mask="url(#ma)">{img(src, { filter: "url(#wa)" })}</g>
          {[0.41, 0.59].map((x, i) => <circle key={i} cx={x * A} cy={0.37 * A} r={A * 0.045} fill="url(#eg)" opacity={e} style={{ mixBlendMode: "screen" }} />)}
        </g>
      </>
    )
  } else if (code === "H5") {
    const mask = useSvgImage(staticFile("sym/H5_mask.png"))
    const rise = Math.sin(Math.PI * t)
    const glint = interpolate(t, [0.25, 0.75], [-0.2, 1.2], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease.inOut })
    body = (
      <>
        <defs>
          <Warp id="wv" freq={0.008} scale={55 * e} dx={240 * t} dy={-80 * t} />
          <mask id="mtr" maskUnits="userSpaceOnUse" x={0} y={0} width={A} height={A}><image href={mask} width={A} height={A} /></mask>
          <linearGradient id="gl" x1="0" x2="1" y1="1" y2="0">
            <stop offset={Math.max(0, glint - 0.08)} stopColor="#fff" stopOpacity={0} /><stop offset={Math.min(1, Math.max(0, glint))} stopColor="#fffbe0" stopOpacity={0.95} /><stop offset={Math.min(1, glint + 0.08)} stopColor="#fff" stopOpacity={0} />
          </linearGradient>
        </defs>
        {img(src, { filter: "url(#wv)" })}
        <g transform={`translate(0 ${-30 * rise}) translate(${A / 2} ${A / 2}) scale(${1 + 0.05 * rise}) translate(${-A / 2} ${-A / 2})`}>
          <g mask="url(#mtr)">{img(src)}<rect width={A} height={A} fill="url(#gl)" style={{ mixBlendMode: "screen" }} /></g>
        </g>
      </>
    )
  } else if (code === "W") {
    // the swirl turns 90 deg with an eased start/stop (a quarter-turn-periodic painting reads as continuous)
    const turn = 75 * ease.inOut(t)
    const cx = A * 0.5, cy = A * 0.42
    body = (
      <>
        <defs>
          <Warp id="wsw" freq={0.01} scale={40 * e} dx={120 * t} dy={120 * t} />
          <Grad id="msw" kind="ellipse" cx={0.5} cy={0.42} rx={0.46} ry={0.38} core="82%" />
        </defs>
        {img(src)}
        <g mask="url(#msw)"><g transform={`rotate(${turn} ${cx} ${cy})`}>{img(src, { filter: "url(#wsw)" })}</g></g>
      </>
    )
  } else {
    // compass: the needle spins two turns and settles back on its heading with a damped wobble
    const base = useSvgImage(staticFile(`sym/${code}_base.png`))
    const needle = useSvgImage(staticFile(`sym/${code}_needle.png`))
    const [px, py] = META[code as "S" | "S2"].pivot
    const spin = 720 * ease.out(Math.min(1, t / 0.62))
    const wob = t > 0.55 ? 14 * Math.exp(-(t - 0.55) * 9) * Math.sin((t - 0.55) * 46) : 0
    const glow = e
    body = (
      <>
        <defs>
          <radialGradient id="dg"><stop offset="0%" stopColor={code === "S" ? "#ffe9a8" : "#b8fff3"} stopOpacity={0.9} /><stop offset="100%" stopColor={code === "S" ? "#ffd36b" : "#5fe3d2"} stopOpacity={0} /></radialGradient>
        </defs>
        {img(base)}
        <circle cx={px * A} cy={py * A} r={A * 0.26} fill="url(#dg)" opacity={0.55 * glow} style={{ mixBlendMode: "screen" }} />
        <g transform={`rotate(${spin + wob} ${px * A} ${py * A})`}>{img(needle)}</g>
      </>
    )
  }

  return (
    <AbsoluteFill>
      <svg viewBox={`0 0 ${A} ${A}`} style={{ width: "100%", height: "100%", overflow: "visible" }}>{body}</svg>
    </AbsoluteFill>
  )
}
