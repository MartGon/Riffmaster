import type * as alphaTab from '@coderline/alphatab'

/**
 * A place in the tab to keep still while it is drawn at another size: a bar,
 * a point inside it (as fractions of its width and height), and where in the
 * viewport that point was.
 */
export interface ZoomAnchor {
  bar: number
  fx: number
  fy: number
  ax: number
  ay: number
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * The bar under a point of the viewport, `ax` and `ay` from its top left.
 * Between two lines it is the first bar of the line below.
 */
export function anchorAt(
  api: alphaTab.AlphaTabApi,
  viewport: HTMLElement,
  score: HTMLElement,
  ax: number,
  ay: number,
): ZoomAnchor | null {
  const systems = api.boundsLookup?.staffSystems ?? []
  if (systems.length === 0) return null
  const view = viewport.getBoundingClientRect()
  const area = score.getBoundingClientRect()
  const x = view.left + ax - area.left
  const y = view.top + ay - area.top
  const system = systems.find((line) => y <= line.realBounds.y + line.realBounds.h) ?? systems[systems.length - 1]
  const bar = system.bars.find((one) => x <= one.realBounds.x + one.realBounds.w) ?? system.bars[system.bars.length - 1]
  if (!bar) return null
  const box = bar.realBounds
  return { bar: bar.index, fx: clamp01((x - box.x) / box.w), fy: clamp01((y - box.y) / box.h), ax, ay }
}

/** Scrolls so the anchor's point is back where it was in the viewport. */
export function scrollToAnchor(api: alphaTab.AlphaTabApi, viewport: HTMLElement, score: HTMLElement, anchor: ZoomAnchor): void {
  const box = api.boundsLookup?.findMasterBarByIndex(anchor.bar)?.realBounds
  if (!box) return
  const view = viewport.getBoundingClientRect()
  const area = score.getBoundingClientRect()
  const x = area.left + box.x + anchor.fx * box.w
  const y = area.top + box.y + anchor.fy * box.h
  viewport.scrollTo({
    left: Math.max(0, viewport.scrollLeft + x - view.left - anchor.ax),
    top: Math.max(0, viewport.scrollTop + y - view.top - anchor.ay),
  })
}
