import React from "react"
import { Composition } from "remotion"
import { BackgroundLoop, HeroIdle, LeviathanIdle, LogoIdle, LogoReveal, LogoShimmer, TitleHunt, WheelGlowLoop, WheelHubIdle } from "./loops"
import { theme } from "./theme"
import { SymbolAnim } from "./symbols"
import { HeroMotion, LevMotion } from "./chars"

const { fps, seconds } = theme.loop
const N = fps * seconds
const NG = fps * theme.wheel.glowSeconds

// Transparent loops (WebM VP9 alpha for the game) and *Preview variants over a dark
// backdrop (MP4 for sharing). Sizes are the source canvas, rounded up to even numbers.
export const Root: React.FC = () => (
  <>
    <Composition id="HeroIdle" component={HeroIdle} durationInFrames={N} fps={fps} width={1024} height={1536} defaultProps={{ preview: false }} />
    <Composition id="HeroIdlePreview" component={HeroIdle} durationInFrames={N} fps={fps} width={1024} height={1536} defaultProps={{ preview: true }} />
    <Composition id="LeviathanIdle" component={LeviathanIdle} durationInFrames={N} fps={fps} width={972} height={1620} defaultProps={{ preview: false }} />
    <Composition id="LeviathanIdlePreview" component={LeviathanIdle} durationInFrames={N} fps={fps} width={972} height={1620} defaultProps={{ preview: true }} />
    <Composition id="BackgroundLoop" component={BackgroundLoop} durationInFrames={N} fps={fps} width={1920} height={1080} />
    <Composition id="LogoShimmer" component={LogoShimmer} durationInFrames={N} fps={fps} width={1280} height={640} defaultProps={{ preview: false }} />
    <Composition id="LogoShimmerPreview" component={LogoShimmer} durationInFrames={N} fps={fps} width={1280} height={640} defaultProps={{ preview: true }} />
    <Composition id="WheelHubIdle" component={WheelHubIdle} durationInFrames={N} fps={fps} width={640} height={640} defaultProps={{ preview: false }} />
    <Composition id="WheelHubIdlePreview" component={WheelHubIdle} durationInFrames={N} fps={fps} width={640} height={640} defaultProps={{ preview: true }} />
    <Composition id="WheelGlowLoop" component={WheelGlowLoop} durationInFrames={NG} fps={fps} width={1024} height={1024} defaultProps={{ preview: false }} />
    <Composition id="WheelGlowLoopPreview" component={WheelGlowLoop} durationInFrames={NG} fps={fps} width={1024} height={1024} defaultProps={{ preview: true }} />
    <Composition id="LogoReveal" component={LogoReveal} durationInFrames={Math.round(fps * 2.6)} fps={fps} width={1280} height={640} defaultProps={{ preview: false }} />
    <Composition id="LogoRevealPreview" component={LogoReveal} durationInFrames={Math.round(fps * 2.6)} fps={fps} width={1280} height={640} defaultProps={{ preview: true }} />
    <Composition id="LogoIdle" component={LogoIdle} durationInFrames={N} fps={fps} width={1280} height={640} defaultProps={{ preview: false }} />
    <Composition id="LogoIdlePreview" component={LogoIdle} durationInFrames={N} fps={fps} width={1280} height={640} defaultProps={{ preview: true }} />
    <Composition id="TitleHunt" component={TitleHunt} durationInFrames={Math.round(fps * 1.9)} fps={fps} width={1600} height={560} defaultProps={{ preview: false }} />
    <Composition id="TitleHuntPreview" component={TitleHunt} durationInFrames={Math.round(fps * 1.9)} fps={fps} width={1600} height={560} defaultProps={{ preview: true }} />
    <Composition id="LevIdle2" component={LevMotion} durationInFrames={N} fps={fps} width={972} height={1620} defaultProps={{ preview: false, act: "idle" as const }} />
    <Composition id="LevRoar" component={LevMotion} durationInFrames={Math.round(fps * 1.2)} fps={fps} width={972} height={1620} defaultProps={{ preview: false, act: "roar" as const }} />
    <Composition id="LevHit" component={LevMotion} durationInFrames={Math.round(fps * 0.8)} fps={fps} width={972} height={1620} defaultProps={{ preview: false, act: "hit" as const }} />
    <Composition id="HeroIdle2" component={HeroMotion} durationInFrames={N} fps={fps} width={1024} height={1536} defaultProps={{ preview: false, act: "idle" as const }} />
    <Composition id="HeroThrow" component={HeroMotion} durationInFrames={Math.round(fps * 0.9)} fps={fps} width={1024} height={1536} defaultProps={{ preview: false, act: "throw" as const }} />
    <Composition id="SymbolAnim" component={SymbolAnim as React.FC<Record<string, unknown>>} durationInFrames={30} fps={30} width={320} height={320} defaultProps={{ code: "H4" }} />
  </>
)
