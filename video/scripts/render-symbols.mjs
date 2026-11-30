// Render SymbolAnim for every symbol as a frame sequence, then stitch each into a sprite strip
// (frontend/src/assets/sym/anim/<code>.webp, 24 frames x 224 px, played over 1 s) with tools/stitch_strip.py.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync } from "node:fs"

const shell = "/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell"
const browser = process.env.REMOTION_BROWSER ?? (existsSync(shell) ? shell : undefined)
const codes = (process.argv[2] ?? "L1,L2,L3,L4,L5,H1,H2,H3,H4,H5,W,S,S2").split(",")
const py = process.env.AUDIO_PY || "python3"
for (const code of codes) {
  const dir = `out/symseq/${code}`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  execFileSync("npx", ["remotion", "render", "src/index.ts", "SymbolAnim", dir, "--sequence", "--image-format=png", `--props=${JSON.stringify({ code })}`,
    "--log=error", "--overwrite", ...(browser ? [`--browser-executable=${browser}`] : [])], { stdio: "inherit" })
  execFileSync(py, ["../tools/stitch_strip.py", dir, `../frontend/src/assets/sym/anim/${code}.webp`, "224", "24"], { stdio: "inherit" })
}
