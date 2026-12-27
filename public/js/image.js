// Browser-only photo preparation for the product editor.
export function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Choose a readable image.'))
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(file)
  })
}

/** Shrink a chosen photo on this device and return a WebP or JPEG data URL. */
export async function resizePhoto(file) {
  if (file.size > 12000000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw Error('Choose a JPG, PNG or WebP up to 12 MB, resized on this device.')
  }
  const original = await fileData(file)
  const img = new Image()
  img.src = original
  await img.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  let data = canvas.toDataURL('image/webp', 0.84)
  if (!data.startsWith('data:image/webp;') || data.length > 1390000) {
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    data = canvas.toDataURL('image/jpeg', 0.76)
  }
  if (data.length > 1390000) throw Error('Choose a smaller photo.')
  return data
}
