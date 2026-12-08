import { jsPDF } from 'jspdf'

/** A4 宽度（mm） */
const PAGE_WIDTH = 210
/** A4 高度（mm），作为页面高度下限 */
const PAGE_MIN_HEIGHT = 297
/** 页面左右留白（mm）：留少量边距保证可直接打印不被裁切 */
const PAGE_MARGIN = 5

/** 读取图片 dataURL，拿到原始宽高 */
function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = dataUrl
  })
}

/** 从 dataURL 推断图片格式（jsPDF 只认 PNG/JPEG/WEBP） */
function detectFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/png')) return 'PNG'
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP'
  return 'JPEG'
}

/**
 * 把多张图片竖向拼接成一个 PDF 并返回 Blob（由调用方决定预览或下载）：
 * 所有图片从上到下无缝相连，宽度统一铺满可用宽度，整份 PDF 只有一页
 * （页面高度随内容自适应，不换页），可直接打印。
 */
export async function imagesToPdf(images: string[]): Promise<Blob> {
  if (!images.length) throw new Error('没有可拼接的图片')
  const loaded = await Promise.all(images.map((dataUrl) => loadImage(dataUrl)))

  const contentWidth = PAGE_WIDTH - PAGE_MARGIN * 2
  // 每张图等比缩放到铺满可用宽度后的高度
  const drawHeights = loaded.map((img) => {
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    return (contentWidth * height) / width
  })
  const totalHeight = Math.max(
    PAGE_MIN_HEIGHT,
    PAGE_MARGIN * 2 + drawHeights.reduce((sum, h) => sum + h, 0),
  )

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [PAGE_WIDTH, totalHeight] })
  let y = PAGE_MARGIN
  loaded.forEach((_, i) => {
    doc.addImage(images[i], detectFormat(images[i]), PAGE_MARGIN, y, contentWidth, drawHeights[i])
    y += drawHeights[i]
  })
  return doc.output('blob')
}
