import React from "react"
import { AbsoluteFill, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion"
import { PreviewBg, useSvgImage } from "./components"
import { theme } from "./theme"

/**
 * Character motion with real deformation (mesh-like, not whole-sprite moves).
 *
 * The body is bent by a displacement wave that travels along it, scaled by a ramp so the anchored
 * end stays put. The wave and the ramp are combined inside one filter (feComposite arithmetic:
 * 0.5 + (wave - 0.5) * ramp), so the whole layer deforms in place: no overlaid copy, no ghosting.
 *
 *   Leviathan: the body undulates (wave travelling up toward the head, none at the waterline);
 *              the head rides the neck and lags; roar and hit are acted on top of that.
 *   Harpooner: coat and scarf ripple outward in the current; the throw coils the body back and
 *              whips it forward with the cloth trailing.
 */
type P = { preview?: boolean; act?: "idle" | "roar" | "hit" | "throw" }
const LEV = { w: 971, h: 1619, neck: [0.33, 0.3] as const }
const HERO = { w: 1024, h: 1536 }

/** A 1-D wave map as a data URL: channel `ch` = 0.5 + 0.5 sin(2 pi * periods * u), the other 0.5. */
function waveMap(axis: "x" | "y", periods: number): string {
  const n = 512
  const c = document.createElement("canvas")
  c.width = axis === "x" ? n : 2
  c.height = axis === "y" ? n : 2
  const g = c.getContext("2d")!
  const img = g.createImageData(c.width, c.height)
  for (let i = 0; i < n; i++) {
    const v = Math.round(255 * (0.5 + 0.5 * Math.sin((2 * Math.PI * periods * i) / n)))
    for (let j = 0; j < 2; j++) {
      const k = 4 * (axis === "y" ? i * 2 + j : j * n + i)
      img.data[k] = axis === "y" ? v : 128 // R: horizontal shift
      img.data[k + 1] = axis === "x" ? v : 128 // G: vertical shift
      img.data[k + 2] = 128
      img.data[k + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL()
}
/** A grey ramp (0 -> 1) as a data URL, along x or y, between u0 and u1 (fractions). */
function rampMap(axis: "x" | "y", u0: number, u1: number, invert = false): string {
  const c = document.createElement("canvas")
  c.width = axis === "x" ? 256 : 2
  c.height = axis === "y" ? 256 : 2
  const g = c.getContext("2d")!
  const grad = axis === "x" ? g.createLinearGradient(0, 0, 256, 0) : g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(u0, invert ? "#fff" : "#000")
  grad.addColorStop(u1, invert ? "#000" : "#fff")
  g.fillStyle = grad
  g.fillRect(0, 0, c.width, c.height)
  return c.toDataURL()
}

/** Filter: displacement = wave(scrolled by `offset` along its axis) x ramp. */
const Bend: React.FC<{ id: string; w: number; h: number; wave: string; ramp: string; axis: "x" | "y"; offset: number; scale: number }> = ({ id, w, h, wave, ramp, axis, offset, scale }) => (
  <filter id={id} x="-15%" y="-5%" width="130%" height="110%" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
    {/* the wave map is two copies long, scrolled by `offset` (0..1 of the body) for a travelling wave */}
    <feImage href={wave} x={axis === "x" ? -offset * w : 0} y={axis === "y" ? -offset * h : 0} width={axis === "x" ? 2 * w : w} height={axis === "y" ? 2 * h : h} preserveAspectRatio="none" result="wv" />
    <feImage href={ramp} x={0} y={0} width={w} height={h} preserveAspectRatio="none" result="rp" />
    <feComposite in="wv" in2="rp" operator="arithmetic" k1={1} k2={0} k3={-0.5} k4={0.5} result="d" />
    <feDisplacementMap in="SourceGraphic" in2="d" scale={scale} xChannelSelector="R" yChannelSelector="G" />
  </filter>
)

const T = theme.ease
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const

// ------------------------------------------------------------------ Leviathan
export const LevMotion: React.FC<P> = ({ preview, act = "idle" }) => {
  const f = useCurrentFrame()
  const { durationInFrames: N } = useVideoConfig()
  const t = f / N
  const body = useSvgImage(staticFile("lev_body.webp"))
  const head = useSvgImage(staticFile("lev_head.webp"))
  const gills = useSvgImage(staticFile("lev_gills.webp"))
  const [wave] = React.useState(() => waveMap("y", 2))
  const [ramp] = React.useState(() => rampMap("y", 0.22, 0.88, true)) // strong at the neck, none at the waterline
  const { w: W, h: H } = LEV
  // idle: one full wave cycle per loop (seamless). Actions add amplitude and acting on the head.
  let phase = t
  let amp = 26
  let rot = 0, dx = 0, dy = 0, lift = 0
  if (act === "roar") {
    phase = 2 * t
    amp = 26 + 50 * Math.sin(Math.PI * Math.min(1, t * 1.2))
    rot = interpolate(t, [0, 0.28, 0.46, 0.56, 0.66, 0.76, 1], [0, 9, -13, -10.5, -13, -11.5, 0], { ...clamp, easing: T.inOut })
    dx = interpolate(t, [0, 0.28, 0.46, 1], [0, 2.5, -6, 0], { ...clamp, easing: T.inOut })
    dy = interpolate(t, [0, 0.28, 0.46, 1], [0, -2.5, 1.2, 0], { ...clamp, easing: T.inOut })
    lift = interpolate(t, [0, 0.3, 0.5, 1], [0, 1, 0.6, 0], { ...clamp, easing: T.inOut })
  } else if (act === "hit") {
    phase = 1.6 * t
    amp = 26 + 70 * Math.exp(-t * 5) * Math.min(1, t * 12)
    rot = 11 * Math.exp(-t * 5.5) * Math.sin(Math.min(Math.PI, t * 20)) + 3 * Math.exp(-t * 4) * Math.sin(t * 28)
    dx = 3.2 * Math.exp(-t * 6) * Math.min(1, t * 14)
  }
  // The head, gills and body take the same bend (one filter on the group), so the head-body cut
  // never opens. Acting swings the upper body from the base of the neck: the swung copy is blended
  // into the still lower body over a band centred on the pivot, where the swing moves almost nothing.
  const [px, py] = [W * 0.42, H * 0.52]
  const idleNod = 1.2 * Math.sin(2 * Math.PI * t) * (act === "idle" ? 1 : 0.3)
  // rotation only, about the band's centre: nothing slides across the blend band (no double image)
  void dx; void dy; void lift
  const swing = `rotate(${(rot * 0.75 + idleNod + 0.001).toFixed(3)} ${px} ${py})`
  const gillGlow = 0.75 + 0.25 * Math.sin(2 * Math.PI * t * 2)
  const flash = act === "hit" ? interpolate(t, [0, 0.05, 0.4], [0, 0.72, 0], { ...clamp, easing: T.out }) : 0
  const all = (
    <g filter="url(#lb)">
      <image href={body} width={W} height={H} />
      <image href={head} width={W} height={H} />
      <image href={gills} width={W} height={H} opacity={gillGlow} style={{ mixBlendMode: "screen" }} />
    </g>
  )
  return (
    <AbsoluteFill>
      {preview ? <PreviewBg /> : null}
      <AbsoluteFill><svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "100%", overflow: "visible" }}>
        <defs>
          <Bend id="lb" w={W} h={H} wave={wave} ramp={ramp} axis="y" offset={phase % 1} scale={amp * 2} />
          <filter id="wh"><feColorMatrix type="matrix" values="0 0 0 0 0.94  0 0 0 0 1  0 0 0 0 0.98  0 0 0 1 0" /></filter>
          <linearGradient id="upG" x1="0" x2="0" y1="0" y2="1"><stop offset="0.47" stopColor="#fff" /><stop offset="0.57" stopColor="#000" /></linearGradient>
          <linearGradient id="loG" x1="0" x2="0" y1="0" y2="1"><stop offset="0.47" stopColor="#000" /><stop offset="0.57" stopColor="#fff" /></linearGradient>
          <mask id="up" maskUnits="userSpaceOnUse" x={-W} y={-H} width={3 * W} height={3 * H}><rect x={-W} y={0} width={3 * W} height={H} fill="url(#upG)" /><rect x={-W} y={-H} width={3 * W} height={H} fill="#fff" /></mask>
          <mask id="lo" maskUnits="userSpaceOnUse" x={-W} y={-H} width={3 * W} height={3 * H}><rect x={-W} y={0} width={3 * W} height={H} fill="url(#loG)" /><rect x={-W} y={H} width={3 * W} height={H} fill="#fff" /></mask>
        </defs>
        <g mask="url(#lo)">{all}</g>
        <g mask="url(#up)"><g transform={swing}>{all}</g></g>
        {/* hit: a white flash of the bent silhouette, part of the clip so it always matches */}
        {flash > 0.01 ? (
          <g opacity={flash} filter="url(#wh)">
            <g mask="url(#lo)">{all}</g>
            <g mask="url(#up)"><g transform={swing}>{all}</g></g>
          </g>
        ) : null}
      </svg></AbsoluteFill>
    </AbsoluteFill>
  )
}

// ------------------------------------------------------------------ Harpooner
export const HeroMotion: React.FC<P> = ({ preview, act = "idle" }) => {
  const f = useCurrentFrame()
  const { durationInFrames: N } = useVideoConfig()
  const t = f / N
  const bodyI = useSvgImage(staticFile("hero_body.webp"))
  const coat = useSvgImage(staticFile("hero_coat.webp"))
  const scarf = useSvgImage(staticFile("hero_scarf.webp"))
  const eyes = useSvgImage(staticFile("hero_eyes.webp"))
  const [wave] = React.useState(() => waveMap("x", 2))
  const [ramp] = React.useState(() => rampMap("x", 0.05, 0.3, true)) // cloth ends (left) move, the attached side holds
  const { w: W, h: H } = HERO
  let phase = t, amp = 16, lean = 0, push = 0, crouch = 0
  if (act === "throw") {
    phase = 3 * t
    // wind-up (coil back), release (whip forward), follow-through, recover
    lean = interpolate(t, [0, 0.32, 0.48, 0.66, 1], [0, 5, -7, -4, 0], { ...clamp, easing: T.inOut })
    push = interpolate(t, [0, 0.32, 0.48, 0.7, 1], [0, -2, 4.5, 3, 0], { ...clamp, easing: T.inOut })
    crouch = interpolate(t, [0, 0.3, 0.46, 1], [0, 1, 0, 0], { ...clamp, easing: T.inOut })
    amp = 16 + 55 * Math.sin(Math.PI * interpolate(t, [0.3, 0.95], [0, 1], clamp))
  }
  const breathe = Math.sin(2 * Math.PI * t) * (act === "idle" ? 1 : 0.2)
  // pivot at the feet; the rock below stays planted (blend band just above it, where the swing is ~0)
  const [fx, fy] = [W * 0.5, H * 0.9]
  void push
  const root = `rotate(${(lean - breathe * 0.4 + 0.001).toFixed(3)} ${fx} ${fy}) translate(${fx} ${fy}) scale(1 ${(1 - 0.03 * crouch + 0.006 * breathe).toFixed(4)}) translate(${-fx} ${-fy})`
  const eyeGlow = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t * 2))
  const figure = (
    <>
      <image href={coat} width={W} height={H} filter="url(#hc)" />
      <image href={bodyI} width={W} height={H} />
      <image href={scarf} width={W} height={H} filter="url(#hs)" />
      <image href={eyes} width={W} height={H} opacity={eyeGlow} style={{ mixBlendMode: "screen" }} />
    </>
  )
  return (
    <AbsoluteFill>
      {preview ? <PreviewBg /> : null}
      <AbsoluteFill><svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "100%", overflow: "visible" }}>
        <defs>
          <Bend id="hc" w={W} h={H} wave={wave} ramp={ramp} axis="x" offset={phase % 1} scale={amp * 2} />
          <Bend id="hs" w={W} h={H} wave={wave} ramp={ramp} axis="x" offset={(phase + 0.25) % 1} scale={amp * 2.4} />
          <linearGradient id="hUp" x1="0" x2="0" y1="0" y2="1"><stop offset="0.87" stopColor="#fff" /><stop offset="0.92" stopColor="#000" /></linearGradient>
          <linearGradient id="hLo" x1="0" x2="0" y1="0" y2="1"><stop offset="0.87" stopColor="#000" /><stop offset="0.92" stopColor="#fff" /></linearGradient>
          <mask id="hu" maskUnits="userSpaceOnUse" x={-W} y={-H} width={3 * W} height={3 * H}><rect x={-W} y={0} width={3 * W} height={H} fill="url(#hUp)" /><rect x={-W} y={-H} width={3 * W} height={H} fill="#fff" /></mask>
          <mask id="hl" maskUnits="userSpaceOnUse" x={-W} y={-H} width={3 * W} height={3 * H}><rect x={-W} y={0} width={3 * W} height={H} fill="url(#hLo)" /><rect x={-W} y={H} width={3 * W} height={H} fill="#fff" /></mask>
        </defs>
        <g mask="url(#hl)">{figure}</g>
        <g mask="url(#hu)"><g transform={root}>{figure}</g></g>
      </svg></AbsoluteFill>
    </AbsoluteFill>
  )
}
