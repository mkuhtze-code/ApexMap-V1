/**
 * Turns an uploaded logo into a small PNG data URL for documents and PDFs.
 * No dependency is added: the browser canvas does the resize and compression.
 */
export const MAX_LOGO_DATA_URL_LENGTH = 180000;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read the logo image.'));
    image.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the logo file.'));
    reader.readAsDataURL(file);
  });
}

function renderOnCanvas(
  image: HTMLImageElement,
  maxWidth: number,
  maxHeight: number,
  mime: 'image/png' | 'image/jpeg'
): string {
  const scale = Math.min(1, maxWidth / Math.max(1, image.naturalWidth || image.width), maxHeight / Math.max(1, image.naturalHeight || image.height));
  const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
  const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the logo image.');
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL(mime, 0.9);
}

export function validateLogoFile(file: File): string | null {
  if (!file.type.startsWith('image/')) {
    return 'Choose a PNG, JPG, SVG or WebP image.';
  }
  if (file.size > 5 * 1024 * 1024) {
    return 'Logo file must be under 5 MB.';
  }
  return null;
}

export async function fileToLogoDataUrl(file: File): Promise<string> {
  const fileError = validateLogoFile(file);
  if (fileError) throw new Error(fileError);

  const source = await readFileAsDataUrl(file);
  const image = await loadImage(source);

  for (const [width, height] of [
    [600, 240],
    [480, 192],
    [360, 144]
  ] as const) {
    const png = renderOnCanvas(image, width, height, 'image/png');
    if (png.length <= MAX_LOGO_DATA_URL_LENGTH) return png;
  }
  for (const [width, height] of [
    [600, 240],
    [480, 192],
    [360, 144]
  ] as const) {
    const jpg = renderOnCanvas(image, width, height, 'image/jpeg');
    if (jpg.length <= MAX_LOGO_DATA_URL_LENGTH) return jpg;
  }
  throw new Error('Logo is too large. Use an image under 150 KB.');
}
