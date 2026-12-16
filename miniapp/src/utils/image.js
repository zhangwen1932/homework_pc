/**
 * 选图并压缩为 base64 data URL，供多模态模型识别作业图片。
 * 与 Web 版 compressImage 同一口径：最长边 1600px、JPEG 0.85。
 * 小程序端走 uni.compressImage + FileSystemManager；H5 端走 canvas（与 Web 版一致）。
 */
const MAX_SIDE = 1600

/** 弹出「拍照 / 从手机相册选择」来源选择，取消时返回 null */
function chooseSource() {
  return new Promise((resolve) => {
    uni.showActionSheet({
      itemList: ['拍照', '从手机相册选择'],
      success: (res) => resolve(res.tapIndex === 0 ? ['camera'] : ['album']),
      fail: () => resolve(null), // 用户取消不算错误
    })
  })
}

function chooseImages(count, sourceType) {
  return new Promise((resolve, reject) => {
    uni.chooseImage({
      count,
      sizeType: ['compressed'],
      ...(sourceType ? { sourceType } : {}),
      success: (res) => resolve(res),
      fail: () => resolve(null), // 用户取消不算错误
    })
  }).then((res) => (res ? res.tempFilePaths || [] : []))
}

function getImageInfo(src) {
  return new Promise((resolve, reject) => {
    uni.getImageInfo({
      src,
      success: resolve,
      fail: () => reject(new Error('图片解析失败，请换一张试试')),
    })
  })
}

/** 超宽图等比压缩；失败时退回原图继续 */
function compressOne(src, targetWidth) {
  return new Promise((resolve) => {
    uni.compressImage({
      src,
      quality: 85,
      ...(targetWidth ? { compressedWidth: targetWidth } : {}),
      success: (res) => resolve(res.tempFilePath),
      fail: () => resolve(src),
    })
  })
}

function readBase64(filePath) {
  return new Promise((resolve, reject) => {
    const fs = uni.getFileSystemManager()
    fs.readFile({
      filePath,
      encoding: 'base64',
      success: (res) => resolve(res.data),
      fail: () => reject(new Error('读取图片失败')),
    })
  })
}

// #ifdef MP-WEIXIN
async function pickImagesWeixin(count) {
  const sourceType = await chooseSource()
  if (!sourceType) return []
  const paths = await chooseImages(count, sourceType)
  const results = []
  for (const path of paths) {
    const info = await getImageInfo(path)
    const scale = Math.min(1, MAX_SIDE / Math.max(info.width, info.height))
    const targetWidth = scale < 1 ? Math.max(1, Math.round(info.width * scale)) : undefined
    const compressed = await compressOne(path, targetWidth)
    const base64 = await readBase64(compressed)
    results.push(`data:image/jpeg;base64,${base64}`)
  }
  return results
}
// #endif

// #ifdef H5
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

async function pickImagesH5(count) {
  const sourceType = await chooseSource()
  if (!sourceType) return []
  const chosen = await new Promise((resolve) => {
    uni.chooseImage({
      count,
      sizeType: ['compressed'],
      sourceType,
      success: (res) => resolve(res),
      fail: () => resolve(null),
    })
  })
  if (!chosen) return []
  const files = chosen.tempFiles || []
  const results = []
  for (const file of files) {
    const dataUrl = await fileToDataUrl(file)
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('图片解析失败，请换一张试试'))
      el.src = dataUrl
    })
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      results.push(dataUrl)
      continue
    }
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    results.push(canvas.toDataURL('image/jpeg', 0.85))
  }
  return results
}
// #endif

/** 拍照/选图并压缩，返回 data URL 数组（取消时返回空数组） */
export async function pickImages(count = 1) {
  // #ifdef MP-WEIXIN
  return pickImagesWeixin(count)
  // #endif
  // #ifdef H5
  return pickImagesH5(count)
  // #endif
}
