import type { CoverCrop, CoverRatio } from './model'

export const RATIO_LABEL: Record<CoverRatio, string> = { free: 'Свободно', '3:4': '3:4', '4:3': '4:3', '1:1': '1:1' }
export const RATIO_ORDER: CoverRatio[] = ['free', '3:4', '4:3', '1:1']
export const RATIO_VALUE: Record<Exclude<CoverRatio, 'free'>, number> = { '3:4': 3 / 4, '4:3': 4 / 3, '1:1': 1 }
export const MIN_CROP = 0.05
const EPS = 1e-6

export function normalizeCrop(c: CoverCrop): CoverCrop {
  const nums = [c.x, c.y, c.w, c.h]
  if (!nums.every(Number.isFinite)) throw new Error('Область обрезки задана неверно')
  if (c.x < -EPS || c.y < -EPS || c.w < MIN_CROP - EPS || c.h < MIN_CROP - EPS || c.x + c.w > 1 + EPS || c.y + c.h > 1 + EPS)
    throw new Error('Область обрезки выходит за пределы изображения')
  const x = Math.max(0, c.x), y = Math.max(0, c.y)
  return { ratio: c.ratio, x, y, w: Math.min(c.w, 1 - x), h: Math.min(c.h, 1 - y) }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function heightForWidth(ratio: CoverRatio, w: number, imgW: number, imgH: number): number {
  if (ratio === 'free') return NaN
  return (w * (imgW / imgH)) / RATIO_VALUE[ratio]
}

export function fitCrop(ratio: CoverRatio, imgW: number, imgH: number, center = { cx: 0.5, cy: 0.5 }): CoverCrop {
  if (ratio === 'free') return { ratio, x: 0, y: 0, w: 1, h: 1 }
  const aspect = imgW / imgH, r = RATIO_VALUE[ratio]
  const w = r >= aspect ? 1 : (r * 1) / aspect
  const h = r >= aspect ? aspect / r : 1
  return { ratio, x: clamp(center.cx - w / 2, 0, 1 - w), y: clamp(center.cy - h / 2, 0, 1 - h), w, h }
}

export function resizeCrop(c: CoverCrop, rightEdge: number, bottomEdge: number, imgW: number, imgH: number): CoverCrop {
  let w = clamp(rightEdge - c.x, MIN_CROP, 1 - c.x)
  let h = clamp(bottomEdge - c.y, MIN_CROP, 1 - c.y)
  if (c.ratio !== 'free') {
    h = heightForWidth(c.ratio, w, imgW, imgH)
    if (c.y + h > 1) { h = 1 - c.y; w = (h * RATIO_VALUE[c.ratio]) / (imgW / imgH) }
    if (h < MIN_CROP) { h = MIN_CROP; w = (h * RATIO_VALUE[c.ratio]) / (imgW / imgH) }
    if (c.x + w > 1) { w = 1 - c.x; h = heightForWidth(c.ratio, w, imgW, imgH) }
  }
  return { ...c, w, h }
}

export function moveCrop(c: CoverCrop, x: number, y: number): CoverCrop {
  return { ...c, x: clamp(x, 0, 1 - c.w), y: clamp(y, 0, 1 - c.h) }
}

export interface Placement { width: number; height: number; left: number; top: number }

export function coverPlacement(crop: CoverCrop, imgW: number, imgH: number, containerAspect: number): Placement {
  const cropAspect = (crop.w * imgW) / (crop.h * imgH)
  const xc = crop.x + crop.w / 2, yc = crop.y + crop.h / 2
  if (cropAspect <= containerAspect) {
    const width = 100 / crop.w
    const height = width * (imgH / imgW) * containerAspect
    return { width, height, left: -(crop.x / crop.w) * 100, top: 50 - yc * height }
  }
  const height = 100 / crop.h
  const width = height * (imgW / imgH) / containerAspect
  return { width, height, left: 50 - xc * width, top: -(crop.y / crop.h) * 100 }
}
