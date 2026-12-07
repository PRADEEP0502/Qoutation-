/**
 * Shrinks phone photos in the browser before upload: saves storage and mobile data.
 * 2400 px on the long edge at JPEG quality 0.85 keeps handwriting readable (the AI reads pages at about 1600 px).
 * Browsers apply the photo's EXIF rotation when decoding, so the stored image is upright.
 * PDFs and small images are sent unchanged; if compressing would not make the file smaller, the original is sent.
 */
export const PHOTO_MAX_EDGE = 2400
export const PHOTO_QUALITY = 0.85
const SMALL_ENOUGH = 900 * 1024

export async function compressPhoto(file: File, maxEdge = PHOTO_MAX_EDGE, quality = PHOTO_QUALITY): Promise<File> {
  if (!/^image\/(jpeg|png)$/i.test(file.type)) return file
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file // unreadable here: let the server decide
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height))
    if (scale === 1 && file.size <= SMALL_ENOUGH) return file
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#fff' // transparent PNG areas become white, not black
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, w, h)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob || blob.size >= file.size) return file
    const name = file.name.replace(/\.(png|jpe?g)$/i, '') + '.jpg'
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified })
  } finally {
    bmp.close()
  }
}
